"use strict";

// Mbrojtja bazë e çdo përgjigjeje dhe kufizimi i kërkesave që shkruajnë.

// Skriptet dhe stilet inline janë pjesë e faqeve (importmap, onclick), prandaj
// lejohen; por asgjë nuk ngarkohet nga origjina të tjera dhe faqja s'futet në iframe.
const CSP = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self'", "connect-src 'self' blob: data:",
  "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

function securityHeaders(req, res, next) {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "same-origin");
  res.set("X-Frame-Options", "DENY");
  res.set("Permissions-Policy", "camera=(self), serial=(self), microphone=(), geolocation=()");
  // Dokumentimi i API-së (vetëm admini) merr Swagger UI nga unpkg
  if (!req.path.startsWith("/api/docs")) res.set("Content-Security-Policy", CSP);
  next();
}

// Dritare rrëshqitëse për IP në memorie: sa kërkesa POST/PUT/DELETE në minutë.
// Ura e Arduino-s (x-api-key) dërgon shpesh dhe ka çelësin e vet — nuk numërohet.
function writeLimiter({ max = 90, windowMs = 60_000 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.get("x-api-key") || !req.path.startsWith("/api")) return next();
    const now = Date.now(), ip = req.ip || "?";
    let e = hits.get(ip);
    if (!e || now - e.first > windowMs) hits.set(ip, (e = { first: now, n: 0 }));
    if (hits.size > 5000) hits.clear();
    if (++e.n <= max) return next();
    res.set("Retry-After", String(Math.ceil((e.first + windowMs - now) / 1000)));
    res.status(429).json({ error: "Shumë kërkesa njëherësh — prit një minutë dhe provo përsëri" });
  };
}

module.exports = { securityHeaders, writeLimiter };
