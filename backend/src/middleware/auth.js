"use strict";

const { hashToken } = require("../lib/tokens");

function bearerToken(req) {
  const h = req.headers.authorization || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

// Vërteton token-in e adminit (sesion i ruajtur si hash në databazë).
function requireAdmin(db) {
  return (req, res, next) => {
    const token = bearerToken(req);
    if (!token) return res.status(401).json({ error: "Kërkohet autentikim (Bearer token)" });
    const session = db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at, u.id, u.username, u.role,
                u.must_change_password
         FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_user_id
         WHERE s.token_hash = ?`
      )
      .get(hashToken(token));
    if (!session) return res.status(401).json({ error: "Token i pavlefshëm" });
    if (new Date(session.expires_at).getTime() < Date.now()) {
      db.prepare("DELETE FROM admin_sessions WHERE id = ?").run(session.session_id);
      return res.status(401).json({ error: "Sesioni ka skaduar" });
    }
    // Fjalëkalimi fillestar duhet ndryshuar para çdo veprimi tjetër —
    // lejohen vetëm ndryshimi i fjalëkalimit, dalja dhe identiteti i vet.
    if (session.must_change_password) {
      const allowed =
        (req.method === "POST" && (req.path === "/admin/password" || req.path === "/admin/logout")) ||
        (req.method === "GET" && req.path === "/admin/me");
      if (!allowed) {
        return res.status(403).json({
          error: "Duhet të ndryshoni fjalëkalimin fillestar para se të vazhdoni",
          must_change_password: true,
        });
      }
    }
    req.admin = {
      id: session.id,
      username: session.username,
      role: session.role,
      must_change_password: !!session.must_change_password,
    };
    req.adminSessionId = session.session_id;
    next();
  };
}

// A vjen kërkesa nga një admin/operator i kyçur? (nuk e refuzon kërkesën)
function staffCheck(db) {
  const find = db.prepare(
    `SELECT s.expires_at FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_user_id
     WHERE s.token_hash = ? AND u.must_change_password = 0`);
  return (req) => {
    const token = bearerToken(req);
    const row = token ? find.get(hashToken(token)) : null;
    return !!row && new Date(row.expires_at).getTime() > Date.now();
  };
}

// RBAC: lejon vetëm rolet e dhëna (p.sh. requireRole('admin')).
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.admin || !roles.includes(req.admin.role)) {
      return res.status(403).json({ error: "Nuk keni të drejta për këtë veprim" });
    }
    next();
  };
}

// Vërteton çelësin API të urës së Arduino-s (header: x-api-key).
// Në databazë krahasohet vetëm hash-i SHA-256 i çelësit.
function requireApiKey(db) {
  return (req, res, next) => {
    const key = req.headers["x-api-key"];
    if (!key) return res.status(401).json({ error: "Kërkohet çelësi API (header x-api-key)" });
    const row = db
      .prepare("SELECT id, name, expires_at, is_active FROM api_keys WHERE key_hash = ?")
      .get(hashToken(key));
    if (!row || !row.is_active) return res.status(401).json({ error: "Çelës API i pavlefshëm" });
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
      return res.status(401).json({ error: "Çelësi API ka skaduar" });
    }
    req.apiKey = { id: row.id, name: row.name };
    next();
  };
}

// Gjen llogarinë e vizitorit nga token-i Bearer (ose null).
// Token-ët e vjetër pa llogari (visitor_id NULL) nuk vlejnë më — vizitori
// regjistrohet një herë me telefon + targë dhe njihet automatikisht.
function visitorFromRequest(db, req) {
  const token = bearerToken(req);
  if (!token) return null;
  return (
    db
      .prepare(
        `SELECT v.id, v.name, v.phone, v.plate
         FROM visitor_tokens t JOIN visitors v ON v.id = t.visitor_id
         WHERE t.token_hash = ?`
      )
      .get(hashToken(token)) || null
  );
}

// Vërteton token-in e vizitorit (llogaria: emër opsional + telefon + targë).
function requireVisitor(db) {
  return (req, res, next) => {
    if (!bearerToken(req)) return res.status(401).json({ error: "Duhet të kyçeni fillimisht" });
    const row = visitorFromRequest(db, req);
    if (!row) return res.status(401).json({ error: "Token i pavlefshëm, kyçuni përsëri" });
    req.visitor = row;
    next();
  };
}

// Si requireVisitor, por pa e detyruar kyçjen: req.visitor = llogaria ose null.
function optionalVisitor(db) {
  return (req, res, next) => {
    req.visitor = visitorFromRequest(db, req);
    next();
  };
}

module.exports = { staffCheck, requireAdmin, requireRole, requireApiKey, requireVisitor, optionalVisitor };