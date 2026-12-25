import fs from "node:fs/promises";
import mysql from "mysql2/promise";
import { connectionOptions } from "../db.js";

const ROOT = new URL("../../", import.meta.url);

/** Splits our .sql files into plain statements and trigger bodies (the mysql client's DELIMITER isn't real SQL). */
function parseSql(text) {
  const triggers = [];
  const plain = text
    .replace(/DELIMITER ;;\s*([\s\S]*?);;\s*DELIMITER ;/g, (_m, body) => {
      triggers.push(body);
      return "";
    })
    .replace(/^DROP TRIGGER .*$/gm, "");
  return { plain, triggers };
}

/**
 * First start on an empty database: creates it and loads schema.sql + data.sql.
 * It never touches a database that already has users or movies in it.
 */
export async function initDatabase() {
  const { database, ...server } = connectionOptions;
  const conn = await mysql.createConnection({ ...server, multipleStatements: true });
  try {
    const [[db]] = await conn.query("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?", [database]);
    if (!db) await conn.query("CREATE DATABASE IF NOT EXISTS ??", [database]);
    await conn.query("USE ??", [database]);

    for (const table of ["USER", "MOVIE"]) {
      const [[found]] = await conn.query("SELECT 1 AS ok FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?", [database, table]);
      if (!found) continue;
      const [rows] = await conn.query("SELECT 1 FROM ?? LIMIT 1", [table]);
      if (rows.length) return false;
    }

    console.log(`[db] "${database}" is empty, loading schema and demo data...`);
    const schema = parseSql(await fs.readFile(new URL("schema.sql", ROOT), "utf8"));
    const data = parseSql(await fs.readFile(new URL("data.sql", ROOT), "utf8"));
    await conn.query(schema.plain);
    await conn.query(data.plain);

    // Triggers are only a second line of defence: the API sets every status itself.
    // TiDB has no triggers, and some hosts don't let normal users create them.
    const [[{ version }]] = await conn.query("SELECT VERSION() AS version");
    if (!/tidb/i.test(version)) {
      try {
        for (const t of schema.triggers) await conn.query(t);
      } catch (e) {
        console.warn("[db] triggers skipped:", e.message);
      }
    }
    console.log("[db] ready");
    return true;
  } finally {
    await conn.end();
  }
}
