import "dotenv/config";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { pool } from "./db.js";
import { initDatabase } from "./lib/init-db.js";
import { optionalAuth } from "./lib/auth.js";
import { startScheduler } from "./lib/scheduler.js";
import { catalog } from "./routes/catalog.js";
import { auth } from "./routes/auth.js";
import { bookings } from "./routes/bookings.js";
import { chat } from "./routes/chat.js";

const app = express();
app.set("trust proxy", 1); // behind Render/Railway proxies: correct client IPs for rate limiting

const allowedOrigins = [
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:5173",
  ...(process.env.FRONTEND_URL || "").split(",").map((s) => s.trim().replace(/\/$/, "")),
].filter(Boolean);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "blob:", "https://image.tmdb.org"],
        "worker-src": ["'self'", "blob:"], // confetti animation
        "upgrade-insecure-requests": null,
      },
    },
  })
);
app.use(compression());
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      cb(null, false);
    },
  })
);
app.use(express.json({ limit: "20kb" }));
app.use(optionalAuth);

const api = express.Router();

api.get("/", (_req, res) => {
  res.json({
    name: "CineVerse API",
    ok: true,
    endpoints: [
      "GET  /health", "GET  /config", "GET  /movies", "GET  /movies/:id", "GET  /shows?movie_id=&date=", "GET  /shows/:id", "GET  /seats/:show_id",
      "POST /auth/register", "POST /auth/login", "GET  /auth/me",
      "POST /book", "POST /quote", "POST /payment", "GET  /bookings", "GET  /bookings/:id", "DELETE /bookings/:id",
      "POST /chat",
    ],
  });
});

api.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: "Database connection failed", details: { code: err?.code } });
  }
});

api.use(catalog);
api.use(auth);
api.use(bookings);
api.use(chat);
api.use((_req, res) => res.status(404).json({ error: "Not found" }));

app.use("/api", api);

// If the React app has been built, serve it from here too: one service, one link.
const webDir = fileURLToPath(new URL("../frontend/build", import.meta.url));
if (fs.existsSync(`${webDir}/index.html`)) {
  app.use("/static", express.static(`${webDir}/static`, { immutable: true, maxAge: "1y", fallthrough: false }));
  app.use(express.static(webDir));
  app.get("/{*path}", (_req, res) => res.sendFile("index.html", { root: webDir }));
} else {
  app.use(api); // API-only deployment: routes also work without the /api prefix
}

app.use((_req, res) => res.status(404).json({ error: "Not found" }));
// Express 5 forwards rejected async handlers here
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong on our side. Please try again." });
});

const port = Number(process.env.PORT || 3000);
await initDatabase();
app.listen(port, () => {
  console.log(`CineVerse API listening on http://localhost:${port}`);
  startScheduler();
});
