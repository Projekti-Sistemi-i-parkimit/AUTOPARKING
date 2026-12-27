"use strict";

// Njoftimet: "edhe 10 minuta" dhe "koha mbaroi" për rezervimet me orar daljeje.
//
// Koha matet në SERVER, prandaj njoftimi niset edhe kur faqja është e mbyllur
// (Web Push). Çdo njoftim ka një rresht te "notifications" me dedupe_key unik:
// i njëjti afat s'njoftohet dy herë, as pas rinisjes. Pas zgjatjes "until" është
// tjetër, prandaj afati i ri merr njoftimin e vet. Rezervimet pa orar (until
// NULL) kapërcehen: s'kanë çfarë t'u mbarojë.
//
// Teksti nuk shkruhet këtu: sw.js e formaton në gjuhën dhe orën e pajisjes.

const crypto = require("crypto");
const { HttpError } = require("../middleware/errors");

const TICK_MS = 20_000;
const LATE_MS = 3600_000;          // "koha mbaroi" s'dërgohet më vonë se kaq (p.sh. serveri flinte)
const MAX_ATTEMPTS = 3;
const KEEP_MS = 30 * 24 * 3600_000;

// Adresa e push-it vjen nga shfletuesi, pra nga përdoruesi: serveri dërgon VETËM
// te shërbimet e njohura, që të mos përdoret për të arritur adresa të tjera (SSRF).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/];
function pushEndpoint(value) {
  let url = null;
  try { url = new URL(String(value)); } catch { /* më poshtë */ }
  if (!url || url.protocol !== "https:" || url.port || url.username || String(value).length > 1000 || !PUSH_HOSTS.some((h) => h.test(url.hostname))) {
    throw new HttpError(400, "Adresa e njoftimeve nuk pranohet");
  }
  return url.href;
}

function createNotifier(db, config = {}) {
  const BEFORE_MS = (config.notifyBeforeMin || 10) * 60_000;
  const q = {
    due: db.prepare(
      `SELECT r.id, r.until, r.visitor_id, s.spot_key FROM reservations r JOIN spots s ON s.id = r.spot_id
       WHERE r.status = 'active' AND r.until IS NOT NULL AND r.until <= ? AND r.until > ?`),
    add: db.prepare(
      `INSERT OR IGNORE INTO notifications (kind, visitor_id, reservation_id, data, dedupe_key, created_at, expires_at)
       VALUES (@kind, @visitorId, @reservationId, @data, @dedupe, @now, @expiresAt)`),
    pending: db.prepare("SELECT * FROM notifications WHERE push_state = 'pending' ORDER BY id LIMIT 200"),
    state: db.prepare("UPDATE notifications SET push_state = ?, attempts = attempts + 1 WHERE id = ?"),
    prune: db.prepare("DELETE FROM notifications WHERE created_at < ?"),
    until: db.prepare("SELECT until FROM reservations WHERE id = ? AND status = 'active'"),
    offer: db.prepare("SELECT 1 FROM waitlist WHERE reservation_id = ? AND status = 'offered'"),
    targets: db.prepare(
      `SELECT * FROM push_subscriptions p WHERE (p.visitor_id IS NOT NULL AND p.visitor_id = @visitorId)
         OR EXISTS (SELECT 1 FROM push_links l WHERE l.subscription_id = p.id AND l.reservation_id = @reservationId)`),
    upsert: db.prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, lang, visitor_id, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, visitor_id = excluded.visitor_id
       RETURNING id`),
    unlink: db.prepare("DELETE FROM push_links WHERE subscription_id = ?"),
    link: db.prepare(
      `INSERT OR IGNORE INTO push_links (subscription_id, reservation_id)
       SELECT ?, id FROM reservations WHERE qr_token_hash = ? AND status IN ('reserved','active')`),
    drop: db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?"),
    getSetting: db.prepare("SELECT value FROM settings WHERE key = 'vapid'"),
    setSetting: db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('vapid', ?)"),
  };

  // Çelësat VAPID: nga environment-i, ose krijohen vetë një herë dhe ruhen në
  // databazë. Pajtimet ruhen në të njëjtën databazë, prandaj humbin ose mbeten bashkë.
  let vapid = null;
  function keys() {
    if (vapid) return vapid;
    if (config.vapidPublicKey && config.vapidPrivateKey) return (vapid = { publicKey: config.vapidPublicKey, privateKey: config.vapidPrivateKey });
    if (!q.getSetting.get()) {
      const ec = crypto.createECDH("prime256v1");
      ec.generateKeys();
      const priv = ec.getPrivateKey();
      q.setSetting.run(JSON.stringify({
        publicKey: ec.getPublicKey().toString("base64url"),
        privateKey: Buffer.concat([Buffer.alloc(32 - priv.length), priv]).toString("base64url"),
      }));
    }
    return (vapid = JSON.parse(q.getSetting.get().value));
  }

  // Dërguesi zëvendësohet në teste (config.pushSender) — asnjë kërkesë e vërtetë jashtë
  async function webPush(subscription, payload, ttl) {
    const lib = await import("web-push");
    const { publicKey, privateKey } = keys();
    const subject = /^https:\/\//.test(config.publicBaseUrl || "") ? config.publicBaseUrl : "mailto:webpush@example.com";
    return (lib.default || lib).sendNotification(subscription, payload, { TTL: ttl, urgency: "high", timeout: 10_000, vapidDetails: { subject, publicKey, privateKey } });
  }
  const send = config.pushSender || webPush;

  function add({ kind, visitorId = null, reservationId = null, data, dedupe, expiresAt, now = Date.now() }) {
    return q.add.run({ kind, visitorId, reservationId, data: JSON.stringify(data), dedupe, now, expiresAt }).changes > 0;
  }

  const scan = db.transaction((now) => {
    let added = 0;
    for (const r of q.due.all(now + BEFORE_MS, now - LATE_MS)) {
      const kind = r.until > now ? "expiring" : "expired";
      added += add({ kind, visitorId: r.visitor_id, reservationId: r.id, data: { key: r.spot_key, until: r.until },
        dedupe: `${kind}:${r.id}:${r.until}`, expiresAt: kind === "expiring" ? r.until : r.until + LATE_MS, now });
    }
    q.prune.run(now - KEEP_MS);
    return added;
  });

  // Vlen ende? (ndërkohë mund të jetë zgjatur ose të ketë dalë)
  function current(n, data, now) {
    if (n.expires_at <= now) return false;
    if (n.kind === "waitlist_offer") return !!q.offer.get(n.reservation_id);
    return !["expiring", "expired"].includes(n.kind) || q.until.get(n.reservation_id)?.until === data.until;
  }

  let sending = null;
  function deliver(now = Date.now()) {
    return (sending ||= deliverAll(now).finally(() => { sending = null; }));
  }
  async function deliverAll(now) {
    for (const n of q.pending.all()) {
      const data = JSON.parse(n.data);
      const subs = current(n, data, now) ? q.targets.all({ visitorId: n.visitor_id, reservationId: n.reservation_id }) : [];
      const results = await Promise.all(subs.map(async (s) => {
        const payload = JSON.stringify({ kind: n.kind, lang: s.lang, tag: n.dedupe_key, ...data });
        try {
          await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, Math.max(1, Math.round((n.expires_at - now) / 1000)));
          return "sent";
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) { if (db.open) q.drop.run(s.endpoint); return "gone"; }
          console.error(`Njoftimi ${n.id} s'u dërgua:`, e.statusCode || e.code || e.message);   // pa adresë dhe pa përmbajtje
          return "error";
        }
      }));
      if (!db.open) return;
      const state = results.includes("sent") ? "sent" : results.includes("error") ? (n.attempts + 1 >= MAX_ATTEMPTS ? "failed" : "pending") : "none";
      q.state.run(state, n.id);
    }
  }

  function tick(now = Date.now()) {
    scan(now);
    return deliver(now);
  }

  const subscribe = db.transaction(({ endpoint, p256dh, auth, lang, visitorId, tokenHashes }) => {
    const { id } = q.upsert.get(endpoint, p256dh, auth, lang, visitorId, Date.now());
    q.unlink.run(id);
    for (const h of tokenHashes) q.link.run(id, h);
  });

  let timer = null;
  const run = () => { try { tick().catch((e) => console.error("Njoftimet:", e.message)); } catch (e) { console.error("Njoftimet:", e.message); } };
  return {
    BEFORE_MS, add, tick, deliver, subscribe, unsubscribe: (endpoint) => q.drop.run(endpoint).changes > 0,
    publicKey: () => keys().publicKey,
    start() { if (!timer) { run(); timer = setInterval(run, TICK_MS); timer.unref?.(); } },
    stop() { clearInterval(timer); timer = null; },
  };
}

module.exports = { createNotifier, pushEndpoint };
