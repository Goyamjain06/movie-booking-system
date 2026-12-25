// One place to rename the product.
export const BRAND = { name: "CineVerse", bot: "Cinebot", city: "Delhi NCR", tagline: "Your seat. Your story." };
// In production the API serves this app, so it lives on the same domain under /api.
const DEFAULT_API = process.env.NODE_ENV === "production" ? "/api" : "http://localhost:3000/api";
export const API_BASE = (process.env.REACT_APP_API_URL || DEFAULT_API).replace(/\/$/, "");
