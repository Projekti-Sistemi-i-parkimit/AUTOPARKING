"use strict";

const os = require("os");
const { Router } = require("express");
const { HttpError } = require("../middleware/errors");
const { requireAdmin, requireRole } = require("../middleware/auth");
const { safeEqual, verifyPassword, hashPassword } = require("../lib/passwords");
const { adminAuthStatus } = require("../config");
const { ensureEnvAdmin, ENV_MANAGED_HASH } = require("../db/seed");
const { generateToken, hashToken } = require("../lib/tokens");
const { requireString, requireEnum, pagination, paginated } = require("../lib/validate");
const { logAction } = require("../services/audit");

// Rrugët administrative (M3): hyrja/dalja, menaxhimi i përdoruesve dhe
// çelësave API, dhe leximi i audit log-ut. Të gjitha përveç login-it
// kërkojnë Bearer token; veprimet e ndjeshme kërkojnë rolin "admin" (RBAC).
module.exports = function adminRoutes(db, config, hub, adminAuth, parking, simulator) {
  const router = Router();

  // Kufizues i përpjekjeve të dështuara të login-it (mbrojtje nga brute-force).
  // Në memorie, për IP: pas MAX dështimeve brenda dritares kthehet 429.
  const LOGIN_WINDOW_MS = 15 * 60_000;
  const LOGIN_MAX_FAILS = 10;
  const loginFails = new Map(); // ip → { count, first }
  function loginBlocked(ip) {
    const e = loginFails.get(ip);
    if (!e) return false;
    if (Date.now() - e.first > LOGIN_WINDOW_MS) { loginFails.delete(ip); return false; }
    return e.count >= LOGIN_MAX_FAILS;
  }
  function recordLoginFail(ip) {
    const e = loginFails.get(ip);
    if (!e || Date.now() - e.first > LOGIN_WINDOW_MS) {
      loginFails.set(ip, { count: 1, first: Date.now() });
    } else {
      e.count += 1;
    }
  }

  // ---------- Hyrja e parë: llogaria e adminit caktohet nga vetë përdoruesi ----------
  // Derisa në databazë s'ka asnjë admin me fjalëkalim të vetin, paneli e
  // pyet përdoruesin çfarë emri dhe fjalëkalimi do ("hyrja e parë është e lirë").
  // SIGURIA: lejohet VETËM nga kompjuteri ku punon serveri (lidhje loopback,
  // pa proxy) — kështu në një server publik (Render) askush nga interneti
  // s'mund ta marrë panelin; atje vlejnë ADMIN_USERNAME / ADMIN_PASSWORD.
  const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
  const isLocalRequest = (req) =>
    LOOPBACK.has(req.socket.remoteAddress || "") && !req.headers["x-forwarded-for"];
  const hasOwnAdmins = () =>
    !!db.prepare("SELECT 1 FROM admin_users WHERE password_hash != ? LIMIT 1").get(ENV_MANAGED_HASH);

  function openSession(user) {
    const token = generateToken("at_");
    const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600_000).toISOString();
    db.prepare(
      "INSERT INTO admin_sessions (admin_user_id, token_hash, expires_at) VALUES (?, ?, ?)"
    ).run(user.id, hashToken(token), expiresAt);
    db.prepare("UPDATE admin_users SET last_login = datetime('now') WHERE id = ?").run(user.id);
    return {
      token,
      role: user.role,
      username: user.username,
      expires_at: expiresAt,
      must_change_password: !!user.must_change_password,
    };
  }

  // GET /api/admin/setup → { needed } — a duhet krijuar llogaria e parë?
  router.get("/admin/setup", (req, res) => {
    res.json({ needed: isLocalRequest(req) && !hasOwnAdmins() });
  });

  // POST /api/admin/setup  { username, password } → si login-i (token)
  router.post("/admin/setup", (req, res) => {
    if (!isLocalRequest(req)) {
      throw new HttpError(403, "Llogaria e parë e adminit krijohet vetëm nga kompjuteri ku punon serveri");
    }
    if (hasOwnAdmins()) {
      throw new HttpError(409, "Llogaria e adminit është krijuar tashmë — kyçu me të");
    }
    const username = requireString((req.body || {}).username, "username", { min: 3, max: 50 });
    if (!/^[A-Za-z0-9._-]+$/.test(username)) {
      throw new HttpError(400, "Emri i përdoruesit: vetëm shkronja, numra, pikë, vizë (min. 3 karaktere, pa hapësira)");
    }
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (password.length > 200) throw new HttpError(400, "Fjalëkalimi është shumë i gjatë");
    const valid = adminAuthStatus(username, password);
    if (!valid.enabled) {
      throw new HttpError(400, password.length < 8
        ? "Fjalëkalimi duhet të ketë të paktën 8 karaktere"
        : "Ky fjalëkalim është shumë i thjeshtë — zgjidh një tjetër");
    }
    // Emri mund të jetë i njëjtë me adminin e environment-it: rreshti i tij
    // merr fjalëkalimin e ri (hash scrypt) — s'krijohet llogari e dyfishtë.
    const hash = hashPassword(password);
    const existing = db.prepare("SELECT id FROM admin_users WHERE username = ?").get(username);
    let id;
    if (existing) {
      db.prepare(
        "UPDATE admin_users SET password_hash = ?, role = 'admin', must_change_password = 0 WHERE id = ?"
      ).run(hash, existing.id);
      id = existing.id;
    } else {
      id = db
        .prepare("INSERT INTO admin_users (username, password_hash, role) VALUES (?, ?, 'admin')")
        .run(username, hash).lastInsertRowid;
    }
    loginFails.delete(req.ip);
    logAction(db, id, "admin_setup", { username });
    res.status(201).json(openSession({ id, username, role: "admin", must_change_password: 0 }));
  });

  // POST /api/admin/login  { username, password }
  //   → { token, role, expires_at, must_change_password }
  // Dy burime kredencialesh, të dyja me krahasim timing-safe:
  //   1. Admini bootstrap i environment-it (ADMIN_USERNAME / ADMIN_PASSWORD) —
  //      databaza mban vetëm identitetin (sentinel "env-managed").
  //   2. Adminët e databazës ("npm run seed:admins") — hash scrypt salt:hash;
  //      me must_change_password=1 hyrja lejohet vetëm për ndryshim fjalëkalimi.
  router.post("/admin/login", (req, res) => {
    if (loginBlocked(req.ip)) {
      throw new HttpError(429, "Shumë përpjekje të dështuara — provo përsëri pas 15 minutash");
    }
    const hasDbAdmins = !!db
      .prepare("SELECT 1 FROM admin_users WHERE password_hash != ? LIMIT 1")
      .get(ENV_MANAGED_HASH);
    if ((!adminAuth || !adminAuth.enabled) && !hasDbAdmins) {
      throw new HttpError(503, "Hyrja e adminit nuk është e konfiguruar në server — kontakto administratorin e sistemit");
    }
    const username = requireString((req.body || {}).username, "username", { max: 50 });
    const password = requireString(req.body.password, "password", { max: 200 });

    let user = null;
    // 1) Admini i environment-it — të dyja krahasimet kryhen gjithmonë
    if (adminAuth && adminAuth.enabled) {
      const okUser = safeEqual(username, config.adminUsername);
      const okPass = safeEqual(password, config.adminPassword);
      if (okUser && okPass) {
        user = { ...ensureEnvAdmin(db, config.adminUsername), role: "admin", must_change_password: 0 };
      }
    }
    // 2) Adminët e databazës (hash scrypt)
    if (!user) {
      const row = db
        .prepare(
          `SELECT id, username, role, password_hash, must_change_password
           FROM admin_users WHERE username = ?`
        )
        .get(username);
      if (row && row.password_hash !== ENV_MANAGED_HASH && verifyPassword(password, row.password_hash)) {
        user = row;
      }
    }
    if (!user) {
      recordLoginFail(req.ip);
      logAction(db, null, "login_failed", { username });
      throw new HttpError(401, "Emri i përdoruesit ose fjalëkalimi është gabim");
    }
    loginFails.delete(req.ip);
    logAction(db, user.id, "login", { username });
    res.json(openSession(user));
  });

  const auth = requireAdmin(db);

  // POST /api/admin/logout
  router.post("/admin/logout", auth, (req, res) => {
    db.prepare("DELETE FROM admin_sessions WHERE id = ?").run(req.adminSessionId);
    logAction(db, req.admin.id, "logout");
    res.json({ ok: true });
  });

  // GET /api/admin/me
  router.get("/admin/me", auth, (req, res) => {
    res.json(req.admin);
  });

  // POST /api/admin/password  { current_password, new_password }
  // Ndryshon fjalëkalimin e llogarisë së vet (vetëm adminët e databazës;
  // admini i environment-it ndryshohet te ADMIN_PASSWORD në .env / Render).
  // Heq flamurin must_change_password dhe mbyll sesionet e tjera të llogarisë.
  router.post("/admin/password", auth, (req, res) => {
    const current = requireString((req.body || {}).current_password, "current_password", { max: 200 });
    const next = requireString(req.body.new_password, "new_password", { max: 200 });
    const row = db
      .prepare("SELECT id, username, password_hash FROM admin_users WHERE id = ?")
      .get(req.admin.id);
    if (row.password_hash === ENV_MANAGED_HASH) {
      throw new HttpError(400, "Kjo llogari menaxhohet me ADMIN_PASSWORD në environment — ndryshoje atje");
    }
    if (!verifyPassword(current, row.password_hash)) {
      recordLoginFail(req.ip);
      throw new HttpError(401, "Fjalëkalimi aktual është gabim");
    }
    if (safeEqual(current, next)) {
      throw new HttpError(400, "Fjalëkalimi i ri duhet të jetë i ndryshëm nga aktuali");
    }
    const valid = adminAuthStatus(row.username, next);
    if (!valid.enabled) throw new HttpError(400, valid.reason);
    db.prepare(
      "UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE id = ?"
    ).run(hashPassword(next), row.id);
    // Siguri: çdo sesion tjetër i kësaj llogarie mbyllet
    db.prepare("DELETE FROM admin_sessions WHERE admin_user_id = ? AND id != ?").run(
      row.id,
      req.adminSessionId
    );
    logAction(db, row.id, "password_changed");
    res.json({ ok: true });
  });

  // GET /api/admin/users (vetëm roli admin)
  router.get("/admin/users", auth, requireRole("admin"), (req, res) => {
    const rows = db
      .prepare("SELECT id, username, role, last_login, created_at FROM admin_users ORDER BY id")
      .all();
    res.json({ data: rows });
  });

  // POST /api/admin/users — HEQUR: llogaritë nuk krijohen nga paneli.
  // Admini bootstrap vjen nga environment-i (ADMIN_USERNAME / ADMIN_PASSWORD);
  // adminët e ekipit krijohen me "npm run seed:admins" në server.
  router.post("/admin/users", auth, requireRole("admin"), () => {
    throw new HttpError(
      410,
      "Llogaritë nuk krijohen nga paneli — përdor \"npm run seed:admins\" në server (shih backend/README.md)"
    );
  });

  // GET /api/admin/api-keys (vetëm roli admin) — kurrë nuk kthen hash-et
  router.get("/admin/api-keys", auth, requireRole("admin"), (req, res) => {
    const rows = db
      .prepare("SELECT id, name, created_at, expires_at, is_active FROM api_keys ORDER BY id")
      .all();
    res.json({ data: rows.map((r) => ({ ...r, is_active: !!r.is_active })) });
  });

  // POST /api/admin/api-keys  { name, expires_at? } → çelësi i plotë kthehet VETËM këtu
  router.post("/admin/api-keys", auth, requireRole("admin"), (req, res) => {
    const name = requireString((req.body || {}).name, "name", { max: 50 });
    let expiresAt = null;
    if (req.body.expires_at) {
      const t = new Date(req.body.expires_at);
      if (isNaN(t.getTime()) || t.getTime() <= Date.now()) {
        throw new HttpError(400, '"expires_at" duhet të jetë datë e vlefshme në të ardhmen');
      }
      expiresAt = t.toISOString();
    }
    const key = generateToken("pk_");
    const info = db
      .prepare("INSERT INTO api_keys (key_hash, name, expires_at) VALUES (?, ?, ?)")
      .run(hashToken(key), name, expiresAt);
    logAction(db, req.admin.id, "api_key_created", { name, id: info.lastInsertRowid });
    res.status(201).json({ id: info.lastInsertRowid, name, key, expires_at: expiresAt });
  });

  // DELETE /api/admin/api-keys/:id — çaktivizon çelësin (vetëm roli admin)
  router.delete("/admin/api-keys/:id", auth, requireRole("admin"), (req, res) => {
    const id = parseInt(req.params.id, 10);
    const info = db.prepare("UPDATE api_keys SET is_active = 0 WHERE id = ?").run(id);
    if (info.changes === 0) throw new HttpError(404, "Çelësi API nuk u gjet");
    logAction(db, req.admin.id, "api_key_revoked", { id });
    res.json({ ok: true });
  });

  // POST /api/admin/barrier  { status, reason? } — kontrolli i barrierës nga paneli
  // (i lejuar për admin dhe operator; regjistrohet në audit_log dhe barrier_events)
  router.post("/admin/barrier", auth, (req, res) => {
    const status = requireEnum((req.body || {}).status, "status", ["open", "closed"]);
    const reason = req.body.reason ? requireString(req.body.reason, "reason", { max: 200 }) : null;
    const source = `admin:${req.admin.username}`;
    const current = db.prepare("SELECT status FROM barrier_state WHERE id = 1").get();
    db.prepare("UPDATE barrier_state SET status = ?, updated_at = datetime('now') WHERE id = 1").run(status);
    db.prepare("INSERT INTO barrier_events (status, reason, source) VALUES (?, ?, ?)").run(status, reason, source);
    logAction(db, req.admin.id, "barrier_control", { status, reason });
    // "source: admin" i tregon urës së Arduino-s (Admin → Lidhja Arduino) që
    // kjo është KOMANDË për servon — jo jehonë e gjendjes që raportoi vetë
    // Arduino. Dërgohet gjithmonë (pa dedupe), që komanda të përsëritet dot.
    const next = parking ? parking.setGate(null, status) : { gates: { in: status, out: status } };
    if (hub) hub.broadcast("barrier_update", { status, reason, source: "admin", gate: null, gates: next.gates });
    res.json({ ok: true, status, changed: current.status !== status });
  });

  // GET /api/admin/network — adresat e serverit në rrjetin lokal (IPv4), që
  // QR-të e printuara të hapen nga telefonat në të njëjtin Wi-Fi (jo "localhost").
  router.get("/admin/network", auth, (req, res) => {
    // Porta e faqes PUBLIKE (QR-të i hapin shoferët) — jo ajo e panelit të adminit
    const port = config.port || req.socket.localPort;
    const urls = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const ni of list || []) {
        if (ni.family === "IPv4" && !ni.internal) urls.push(`http://${ni.address}:${port}`);
      }
    }
    res.json({ lan_urls: urls, public_base_url: config.publicBaseUrl || null });
  });

  // GET /api/admin/visitors — llogaritë e regjistruara (emër, telefon, targë)
  router.get("/admin/visitors", auth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT v.id, v.name, v.phone, v.plate, v.created_at,
                (SELECT s.spot_key FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
                  WHERE p.visitor_id = v.id AND p.ended_at IS NULL ORDER BY p.id DESC LIMIT 1) AS parked_at
         FROM visitors v ORDER BY v.id DESC LIMIT 200`
      )
      .all();
    res.json({ data: rows });
  });

  // GET /api/admin/reservations — rezervimet në fuqi me kontaktin e rezervuesit
  router.get("/admin/reservations", auth, (req, res) => {
    parking.expireReservations();
    const rows = db
      .prepare(
        `SELECT r.id, s.spot_key AS key, r.visitor_name AS name, r.phone, r.plate,
                r.starts_at, r.until, r.status, r.checked_in_at, r.checked_out_at, s.sector, s.has_sensor,
                r.invoice_no, r.amount_cents, r.paid_at, r.pay_method, r.billed_from
         FROM reservations r JOIN spots s ON s.id = r.spot_id
         WHERE r.status IN ('reserved','active') ORDER BY r.starts_at LIMIT 1000`
      )
      .all();
    res.json({ data: rows.map((r) => ({ ...r, ...parking.billed(r) })) });
  });

  // GET /api/admin/invoices — faturat e rezervimeve (100 të fundit) + totalet
  router.get("/admin/invoices", auth, (req, res) => {
    parking.expireReservations();
    const rows = db
      .prepare(
        `SELECT r.id, r.invoice_no, s.spot_key AS key, r.visitor_name AS name, r.plate, r.status,
                r.created_at, r.starts_at, r.until, r.amount_cents, r.paid_at, r.pay_method,
                r.billed_from, r.checked_in_at, r.checked_out_at, s.sector, s.has_sensor
         FROM reservations r JOIN spots s ON s.id = r.spot_id
         WHERE r.amount_cents > 0 AND r.hold = 0 ORDER BY r.id DESC LIMIT 100`
      )
      .all();
    const totals = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN paid_at IS NOT NULL THEN amount_cents END), 0) AS paid_cents,
                COUNT(CASE WHEN paid_at IS NOT NULL THEN 1 END) AS paid_count
         FROM reservations WHERE amount_cents > 0`
      )
      .get();
    // Të papaguarat rriten me kohën, prandaj numërohen me shumën e çastit
    const due = db
      .prepare(
        `SELECT r.*, s.sector, s.has_sensor FROM reservations r JOIN spots s ON s.id = r.spot_id
         WHERE r.amount_cents > 0 AND r.hold = 0 AND (r.status = 'active' OR (r.paid_at IS NULL AND (r.status IN ('reserved','completed') OR (r.status = 'expired' AND r.billed_from IS NOT NULL))))`
      )
      .all().map(parking.billed).filter((b) => !b.paid);
    totals.due_cents = due.reduce((n, b) => n + b.amount_cents, 0);
    totals.due_count = due.length;
    res.json({
      data: rows.map((r) => ({ ...r, ...parking.billed(r) })),
      totals: { ...totals, currency: parking.tariff().currency },
    });
  });

  // POST /api/admin/reservations/:id/pay — pagesë KESH te sporteli (admin/operator)
  router.post("/admin/reservations/:id/pay", auth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "ID e pavlefshme e rezervimit");
    const r = parking.payReservation(id, "cash");
    logAction(db, req.admin.id, "reservation_paid_cash", { id, key: r.spot_key, invoice: r.invoice_no });
    res.json({ ok: true, id, key: r.spot_key, paid: true, paid_at: r.paid_at, method: r.pay_method });
  });

  // POST /api/admin/spots/:key/status  { status: "free"|"occupied" }
  // Menaxhimi manual i vendeve (admin + operator): statusi i sektorëve ONLINE
  // B/C vendoset nga paneli; Sektori A mbetet i kontrollueshëm për demonstrime
  // (por sensori/sweeper-i mund ta mbishkruajë kur Arduino flet ose hesht).
  // Shënim: rruga ishte "/spots/:key/status" dhe frontend-i thërriste
  // "/admin/spots/..." — 404 i heshtur; tani përputhen.
  router.post("/admin/spots/:key/status", auth, (req, res) => {
    const status = requireEnum((req.body || {}).status, "status", ["free", "occupied"]);
    const spot = db.prepare("SELECT spot_key, has_sensor FROM spots WHERE spot_key = ?").get(req.params.key);
    if (!spot) throw new HttpError(404, `Vendi "${req.params.key}" nuk ekziston`);
    const changes = parking.ingest([{ key: spot.spot_key, status }], { recordReadings: false });
    logAction(db, req.admin.id, "spot_status_set", { key: spot.spot_key, status });
    res.json({ ok: true, key: spot.spot_key, status, changed: changes.length > 0 });
  });

  // GET /api/admin/simulator — gjendja e simulimit të trafikut (Parking 2–4)
  router.get("/admin/simulator", auth, (req, res) => {
    if (!simulator) throw new HttpError(404, "Simulimi i trafikut s'është i disponueshëm");
    res.json(simulator.status());
  });

  // POST /api/admin/simulator  { action: "start"|"stop"|"clear", target_pct? }
  //   start  mbush parkingjet online deri te zënia e synuar dhe nis lëvizjen
  //   stop   ndalon lëvizjen (veturat e simuluara mbeten)
  //   clear  ndalon dhe largon të gjitha veturat e simuluara
  // Maketa (Parking 1), rezervimet dhe veturat e shoferëve s'preken kurrë.
  router.post("/admin/simulator", auth, (req, res) => {
    if (!simulator) throw new HttpError(404, "Simulimi i trafikut s'është i disponueshëm");
    const body = req.body || {};
    const action = requireEnum(body.action, "action", ["start", "stop", "clear"]);
    let targetPct;
    if (body.target_pct != null) {
      targetPct = Number(body.target_pct);
      if (!Number.isFinite(targetPct) || targetPct < simulator.MIN_PCT || targetPct > simulator.MAX_PCT) {
        throw new HttpError(400, `Fusha "target_pct" duhet të jetë mes ${simulator.MIN_PCT} dhe ${simulator.MAX_PCT}`);
      }
    }
    const status = action === "start" ? simulator.start({ targetPct })
      : action === "stop" ? simulator.stop() : simulator.clear();
    logAction(db, req.admin.id, `simulator_${action}`, { target_pct: status.target_pct, simulated: status.simulated });
    res.json(status);
  });

  // GET /api/admin/audit-log?page=1&limit=50
  router.get("/admin/audit-log", auth, requireRole("admin"), (req, res) => {
    const pg = pagination(req.query);
    const total = db.prepare("SELECT COUNT(*) AS n FROM audit_log").get().n;
    const rows = db
      .prepare(
        `SELECT a.id, a.action, a.details, a.created_at, u.username
         FROM audit_log a LEFT JOIN admin_users u ON u.id = a.admin_user_id
         ORDER BY a.id DESC LIMIT ? OFFSET ?`
      )
      .all(pg.limit, pg.offset);
    res.json(paginated(rows, pg, total));
  });

  return router;
};