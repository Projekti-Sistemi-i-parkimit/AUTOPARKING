"use strict";

// Lista e pritjes: kur parkingu është plot, vendi i parë që lirohet i ofrohet
// të parit në radhë për pak minuta (WAITLIST_OFFER_MIN).
//
// Oferta është një rresht i vërtetë te "reservations" (hold = 1). Kështu vendin e
// mbrojnë vetë rregullat ekzistuese: harta, rezervimet, skanimi QR, LCD-ja dhe
// simulimi e shohin si të rezervuar. Pagesa NUK nis me ofertën (billed_from NULL),
// vetëm kur pranohet ose kur vetura hyn aty. Indekset unike te db/index.js e bëjnë
// të pamundur dy oferta për një vend ose dy radhë për një llogari.

const { HttpError } = require("../middleware/errors");
const { generateToken, hashToken } = require("../lib/tokens");
const { LOTS } = require("../../../frontend/shared/js/lots.js");

const TICK_MS = 15_000;
const WAIT_MS = 12 * 3600_000;       // pas kaq kohe pritja skadon vetë
const HOLD_MS = 24 * 3600_000;       // sa bllokon një rezervim pa orar (si te routes/visitors.js)
const RECENT_MS = 30 * 60_000;       // sa kohë shfaqet "oferta skadoi"
const MAX_ACTIVE = 3;                // rezervime në fuqi për një llogari (si te routes/visitors.js)

function createWaitlist(db, parking, hub, notifier, config = {}) {
  const OFFER_MS = (config.waitlistOfferMin || 10) * 60_000;
  const q = {
    open: db.prepare("SELECT * FROM waitlist WHERE visitor_id = ? AND status IN ('waiting','offered')"),
    last: db.prepare("SELECT * FROM waitlist WHERE visitor_id = ? ORDER BY id DESC LIMIT 1"),
    waiting: db.prepare("SELECT w.*, v.name, v.phone, v.plate FROM waitlist w JOIN visitors v ON v.id = w.visitor_id WHERE w.status = 'waiting' ORDER BY w.id"),
    offered: db.prepare(
      `SELECT w.*, r.status AS r_status, r.until AS r_until, s.spot_key, st.status AS spot_status
       FROM waitlist w LEFT JOIN reservations r ON r.id = w.reservation_id
       LEFT JOIN spots s ON s.id = r.spot_id LEFT JOIN spot_status st ON st.spot_id = r.spot_id WHERE w.status = 'offered'`),
    insert: db.prepare("INSERT INTO waitlist (visitor_id, sector, status, created_at) VALUES (?, ?, 'waiting', ?)"),
    close: db.prepare("UPDATE waitlist SET status = ?, closed_at = ? WHERE id = ? AND status IN ('waiting','offered')"),
    requeue: db.prepare("UPDATE waitlist SET status = 'waiting', reservation_id = NULL WHERE id = ? AND status = 'offered'"),
    offer: db.prepare("UPDATE waitlist SET status = 'offered', reservation_id = ? WHERE id = ? AND status = 'waiting'"),
    // Radha para meje: kush pret për të njëjtin parking (NULL = cilido)
    ahead: db.prepare("SELECT COUNT(*) AS n FROM waitlist WHERE status = 'waiting' AND id < @id AND (sector IS NULL OR @sector IS NULL OR sector = @sector)"),
    waitingBy: db.prepare("SELECT sector, COUNT(*) AS n FROM waitlist WHERE status = 'waiting' GROUP BY sector"),
    active: db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE visitor_id = ? AND status IN ('reserved','active')"),
    // Vende të lira që s'i mban asnjë rezervim deri te "horizon". Vendet për persona
    // me aftësi të kufizuara s'i jepen kurrë vetvetiu dikujt; ato me karikues ofrohen të fundit.
    free: db.prepare(
      `SELECT s.id, s.spot_key, s.sector FROM spots s JOIN spot_status st ON st.spot_id = s.id
       WHERE st.status = 'free'
         AND NOT EXISTS (SELECT 1 FROM spot_features f WHERE f.spot_id = s.id AND f.kind = 'accessible')
         AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.spot_id = s.id AND r.status IN ('reserved','active') AND r.starts_at <= ?)
       ORDER BY EXISTS (SELECT 1 FROM spot_features f WHERE f.spot_id = s.id AND f.kind = 'ev'), s.id`),
    known: db.prepare("SELECT s.sector, SUM(st.status != 'unknown') AS n FROM spots s JOIN spot_status st ON st.spot_id = s.id GROUP BY s.sector"),
    hold: db.prepare(
      `INSERT INTO reservations (spot_id, visitor_name, plate, created_at, starts_at, until, status, phone, visitor_id, amount_cents, hold)
       VALUES (?, ?, ?, ?, ?, ?, 'reserved', ?, ?, ?, 1)`),
    invoiceNo: db.prepare("UPDATE reservations SET invoice_no = ? WHERE id = ?"),
    dropHold: db.prepare("UPDATE reservations SET status = 'cancelled' WHERE id = ? AND hold = 1 AND status = 'reserved'"),
    accept: db.prepare(
      `UPDATE reservations SET hold = 0, starts_at = @now, billed_from = @now, until = NULL, amount_cents = @amount, qr_token_hash = @hash
       WHERE id = @id AND hold = 1 AND status = 'reserved' AND until > @now
         AND (SELECT status FROM spot_status WHERE spot_id = reservations.spot_id) != 'occupied'`),
    reservation: db.prepare("SELECT r.*, s.spot_key, s.sector, s.has_sensor FROM reservations r JOIN spots s ON s.id = r.spot_id WHERE r.id = ?"),
  };

  // { A: { free, known, full }, … }. Pa asnjë sinjal (Arduino i shkëputur) s'është "plot".
  function sectors(now = Date.now()) {
    const known = Object.fromEntries(q.known.all().map((r) => [r.sector, r.n]));
    const free = {}, waiting = Object.fromEntries(q.waitingBy.all().map((r) => [r.sector ?? "any", r.n]));
    for (const s of q.free.all(now)) free[s.sector] = (free[s.sector] || 0) + 1;
    return Object.fromEntries(Object.keys(LOTS).map((id) => [id, {
      full: known[id] > 0 && !free[id], known: known[id] > 0, waiting: (waiting[id] || 0) + (waiting.any || 0),
    }]));
  }

  // Një kalim i radhës. Çdo gjë në një transaksion të vetëm (immediate).
  const step = db.transaction((now) => {
    const freed = [], held = [], notes = [];
    let changed = false;
    for (const w of q.offered.all()) {
      if (w.r_status === "active" || w.r_status === "completed") { q.close.run("accepted", now, w.id); changed = true; }   // hyri direkt te vendi i mbajtur
      else if (w.r_status !== "reserved") {
        q.close.run("expired", now, w.id); changed = true;
        notes.push({ kind: "waitlist_expired", visitorId: w.visitor_id, reservationId: w.reservation_id, data: { key: w.spot_key }, dedupe: `waitlist_expired:${w.id}`, expiresAt: now + RECENT_MS, now });
      } else if (w.spot_status === "occupied") {
        // Maketa: dikush parkoi te vendi i mbajtur. S'është faji i tij: kthehet ku ishte në radhë
        q.dropHold.run(w.reservation_id); q.requeue.run(w.id); freed.push(w.spot_key); changed = true;
      }
    }
    const list = q.waiting.all(), spots = list.length ? q.free.all(now + HOLD_MS).filter((s) => parking.isOpenAt(s.sector, now)) : [];
    for (const w of list) {
      if (w.created_at < now - WAIT_MS) { q.close.run("expired", now, w.id); changed = true; continue; }
      if (!spots.length || q.active.get(w.visitor_id).n >= MAX_ACTIVE) continue;
      const i = spots.findIndex((s) => !w.sector || s.sector === w.sector);
      if (i < 0) continue;
      const [spot] = spots.splice(i, 1), until = now + OFFER_MS;
      const id = Number(q.hold.run(spot.id, w.name || "Vizitor", w.plate, now, now, until, w.phone, w.visitor_id, parking.priceFor(now, null, spot.sector)).lastInsertRowid);
      q.invoiceNo.run(`F-${new Date(now).getFullYear()}-${String(id).padStart(5, "0")}`, id);
      q.offer.run(id, w.id);
      held.push(spot.spot_key); changed = true;
      notes.push({ kind: "waitlist_offer", visitorId: w.visitor_id, reservationId: id, data: { key: spot.spot_key, until }, dedupe: `waitlist_offer:${id}`, expiresAt: until, now });
    }
    for (const n of notes) notifier.add(n);
    return { freed, held, changed, notes: notes.length };
  });

  let busy = false;
  function process(now = Date.now()) {
    if (busy || !db.open) return;       // expireReservations më poshtë na thërret sërish
    busy = true;
    try {
      parking.expireReservations(now);
      const r = step.immediate(now);
      for (const key of r.freed) hub.broadcast("reservation", { key, action: "cancelled" });
      for (const key of r.held) hub.broadcast("reservation", { key, action: "created" });
      if (r.changed) hub.broadcast("waitlist", {});     // pa të dhëna: kush pret e pyet vetë serverin
      if (r.notes) notifier.deliver().catch((e) => console.error("Njoftimet:", e.message));
    } finally { busy = false; }
  }

  function entry(visitorId, now = Date.now()) {
    const w = q.last.get(visitorId);
    if (!w || (w.status !== "waiting" && w.status !== "offered" && !(w.status === "expired" && w.closed_at > now - RECENT_MS))) return null;
    const r = w.status === "offered" ? q.reservation.get(w.reservation_id) : null;
    return {
      id: w.id, sector: w.sector, status: w.status, created_at: w.created_at,
      position: w.status === "waiting" ? q.ahead.get({ id: w.id, sector: w.sector }).n + 1 : null,
      offer: r ? { key: r.spot_key, sector: r.sector, until: r.until, rate_cents: parking.tariff(r.sector).rate_cents } : null,
    };
  }

  function join(visitor, sector) {
    process();
    const now = Date.now();
    db.transaction(() => {
      if (q.open.get(visitor.id)) throw new HttpError(409, "Je tashmë në listën e pritjes", { code: "already" });
      if (q.active.get(visitor.id).n >= MAX_ACTIVE) throw new HttpError(409, `Ke tashmë ${MAX_ACTIVE} rezervime në fuqi. Anulo një para se të presësh për vend`, { code: "limit" });
      const all = sectors(now), mine = sector ? [all[sector]] : Object.values(all);
      if (!mine.some((s) => s.known)) throw new HttpError(409, "Parkingu është pa sinjal, prandaj s'dihet a është plot", { code: "offline" });
      if (mine.some((s) => s.known && !s.full)) throw new HttpError(409, "Ka ende vende të lira. Mund të rezervosh menjëherë", { code: "available" });
      q.insert.run(visitor.id, sector, now);
    }).immediate();
    hub.broadcast("waitlist", {});
    return entry(visitor.id);
  }

  function leave(visitorId) {
    const w = q.open.get(visitorId);
    if (!w) throw new HttpError(404, "Nuk je në listën e pritjes");
    const key = w.reservation_id ? q.reservation.get(w.reservation_id)?.spot_key : null;
    db.transaction(() => { if (w.reservation_id) q.dropHold.run(w.reservation_id); q.close.run("cancelled", Date.now(), w.id); }).immediate();
    if (key) hub.broadcast("reservation", { key, action: "cancelled" });
    hub.broadcast("waitlist", {});
    process();                          // vendi i refuzuar i shkon menjëherë tjetrit
  }

  // Oferta bëhet rezervim i zakonshëm pa orar daljeje; tani nis koha e pagesës
  function accept(visitorId) {
    process();
    const token = generateToken("rt_"), now = Date.now();
    const r = db.transaction(() => {
      const w = q.open.get(visitorId), hold = w?.status === "offered" ? q.reservation.get(w.reservation_id) : null;
      const amount = hold ? parking.priceFor(now, null, hold.sector) : 0;
      if (!hold || !q.accept.run({ id: hold.id, now, amount, hash: hashToken(token) }).changes) {
        throw new HttpError(409, "Oferta nuk vlen më. Vendi i kaloi tjetrit në radhë", { code: "offer_gone" });
      }
      q.close.run("accepted", now, w.id);
      return q.reservation.get(hold.id);
    }).immediate();
    hub.broadcast("reservation", { key: r.spot_key, action: "created" });
    hub.broadcast("waitlist", {});
    return { r, token };
  }

  parking.onFree(() => process());
  let timer = null;
  const run = () => { try { process(); } catch (e) { console.error("Lista e pritjes:", e.message); } };
  return {
    process, join, leave, accept, entry, sectors, OFFER_MS,
    start() { if (!timer) { run(); timer = setInterval(run, TICK_MS); timer.unref?.(); } },
    stop() { clearInterval(timer); timer = null; },
  };
}

module.exports = { createWaitlist };
