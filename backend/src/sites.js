"use strict";

// Dy faqet e projektit dhe si shërbehen:
//
//   frontend/public  → faqja e shoferëve        (serveri publik, PORT)
//   frontend/admin   → paneli i adminit         (server MË VETE, ADMIN_PORT)
//   frontend/shared  → stile dhe kod i përbashkët (të dy serverët)
//
// Asnjë skedar i panelit të adminit nuk shërbehet nga serveri publik.

const path = require("path");
const http = require("http");
const https = require("https");
const express = require("express");
const { compressedStatic } = require("./lib/static-gzip");

const FRONTEND_DIR = path.join(__dirname, "..", "..", "frontend");
const SHARED_DIR = path.join(FRONTEND_DIR, "shared");

// Shërben një faqe statike: skedarët e saj + ata të përbashkët.
function mountSite(app, name) {
  const dir = path.join(FRONTEND_DIR, name);
  // Modelet, shkronjat dhe bibliotekat ndryshojnë rrallë: një ditë në memorien e shfletuesit
  const setHeaders = (res, file) => { if (/\.(glb|woff2|jpg|png)$|[\\/]vendor[\\/]/.test(file)) res.set("Cache-Control", "public, max-age=86400"); };
  app.use(compressedStatic([dir, SHARED_DIR]));
  app.use(express.static(dir, { setHeaders }));
  app.use(express.static(SHARED_DIR, { setHeaders }));
  app.get("/", (req, res) => res.sendFile(path.join(dir, "index.html")));
}

// Paneli i adminit s'duhet të indeksohet nga motorët e kërkimit, as të
// futet në <iframe> të një faqeje tjetër.
function adminHeaders(req, res, next) {
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.set("X-Frame-Options", "DENY");
  next();
}

// Pjesa statike e panelit të adminit. "publicUrl" (tekst ose funksion i
// kërkesës) = adresa e faqes së shoferëve: për lidhjen "Hap faqen publike"
// dhe si bazë e kodeve QR kur serveri s'ka PUBLIC_BASE_URL.
function mountAdminSite(app, { publicUrl, mode }) {
  app.use(adminHeaders);
  app.get("/admin-site.json", (req, res) =>
    res.json({ mode, public_url: (typeof publicUrl === "function" ? publicUrl(req) : publicUrl) || null })
  );
  mountSite(app, "admin");
}

// Admin gateway: paneli i adminit si server krejt më vete, që çdo thirrje
// /api/* ia përcjell serverit kryesor (API_URL, p.sh. ai në cloud). Përdoret
// kur serveri kryesor ka vetëm një portë publike (Render) — paneli hapet në
// kompjuterin e operatorit ose si shërbim i dytë.
function createAdminGateway({ apiUrl }) {
  const target = new URL(apiUrl);
  const lib = target.protocol === "https:" ? https : http;
  const app = express();
  app.disable("x-powered-by");
  mountAdminSite(app, { publicUrl: target.origin, mode: "gateway" });

  app.use("/api", (req, res) => {
    const headers = { ...req.headers, host: target.host };
    const upstream = lib.request(
      new URL(req.originalUrl, target.origin),
      { method: req.method, headers },
      (up) => {
        res.writeHead(up.statusCode || 502, up.headers);
        up.pipe(res); // edhe rrjedha SSE (/api/realtime) kalon e pandryshuar
      }
    );
    upstream.on("error", () => {
      if (res.headersSent) return res.end();
      res.status(502).json({ error: "Serveri kryesor nuk u arrit — kontrollo API_URL dhe lidhjen me internet" });
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });

  app.use((req, res) => res.status(404).json({ error: "Rruga nuk u gjet" }));
  return app;
}

module.exports = { mountSite, mountAdminSite, createAdminGateway };
