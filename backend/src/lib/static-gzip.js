"use strict";

// Ngjesh (gzip) skedarët tekst të faqes, pa varësi shtesë: në rrjet celular
// faqja shkarkohet rreth katër herë më shpejt. Rezultati mbahet në memorie
// derisa skedari të ndryshojë. Çdo gjë tjetër vazhdon te express.static.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".json": "application/json; charset=utf-8",
};

function compressedStatic(roots) {
  const cache = new Map(); // skedari → { sig, body }
  return (req, res, next) => {
    if (!["GET", "HEAD"].includes(req.method) || !/\bgzip\b/.test(req.headers["accept-encoding"] || "")) return next();
    let name;
    try { name = decodeURIComponent(req.path); } catch { return next(); }
    if (name.includes("\0") || name.startsWith("/api/")) return next();
    if (name.endsWith("/")) name += "index.html";
    const type = TYPES[path.extname(name)];
    if (!type || name.split("/").some((part) => part.startsWith("."))) return next();
    for (const root of roots) {
      const file = path.join(root, name);
      if (!file.startsWith(root + path.sep)) return next();       // asgjë jashtë dosjes së faqes
      let stat;
      try { stat = fs.statSync(file); } catch { continue; }
      if (!stat.isFile()) continue;
      const sig = `"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}-gz"`;
      let hit = cache.get(file);
      if (!hit || hit.sig !== sig) cache.set(file, (hit = { sig, body: zlib.gzipSync(fs.readFileSync(file), { level: 7 }) }));
      res.set({ "Content-Type": type, ETag: sig, Vary: "Accept-Encoding", "Cache-Control": /[\\/]vendor[\\/]/.test(file) ? "public, max-age=86400" : "no-cache" });
      if (req.headers["if-none-match"] === sig) return res.status(304).end();
      res.set({ "Content-Encoding": "gzip", "Content-Length": hit.body.length });
      return req.method === "HEAD" ? res.end() : res.end(hit.body);
    }
    next();
  };
}

module.exports = { compressedStatic };
