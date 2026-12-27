"use strict";

// Historiku personal i parkimeve: qëndrimet e llogarisë + rezervimet e saj që
// kushtuan pa u përdorur (nuk erdhi, ose anuloi pasi kishte nisur koha).
//
// Pronësia: vetëm visitor_id i token-it. Targa NUK mjafton kurrë — kushdo mund
// ta lexojë në rrugë. Edhe shuma e një rezervimi shfaqet vetëm kur rezervimin e
// bëri vetë llogaria; përndryshe payment_status = "separate" (pa shumë, pa faturë).
//
// Shumat vijnë nga services/parking.js; këtu nuk ka asnjë rregull çmimi.

const { HttpError } = require("../middleware/errors");

const HOUR = 3600_000;
const GLITCH_MS = 45_000;   // si te services/parking.js
const STATUSES = ["active", "completed", "cancelled", "expired"];
const PAYMENTS = ["paid", "unpaid", "partial", "free", "separate"];

function createHistory(db, parking, config = {}) {
  const q = {
    sessions: db.prepare(
      `SELECT p.id, p.spot_id, p.plate, p.phone, p.started_at, p.ended_at, p.amount_cents, p.paid_at, p.pay_method,
              p.reservation_id, s.spot_key, s.sector, s.has_sensor
       FROM parking_sessions p JOIN spots s ON s.id = p.spot_id WHERE p.visitor_id = ? ORDER BY p.id`),
    reservations: db.prepare(
      `SELECT r.*, s.spot_key, s.sector, s.has_sensor
       FROM reservations r JOIN spots s ON s.id = r.spot_id WHERE r.visitor_id = ?`),
  };
  const yearOf = (ts) => new Intl.DateTimeFormat("en", { year: "numeric", timeZone: config.timeZone }).format(ts);
  const paymentOf = (paid, due) => (due > 0 ? (paid > 0 ? "partial" : "unpaid") : paid > 0 ? "paid" : "free");

  function reservationMoney(r, now) {
    const paid = r.paid_at != null ? r.amount_cents || 0 : 0, due = parking.reservationDue(r, r, now);
    return { paid, due, hours: paid + due > 0 && !(paid && due) ? parking.billed(r).hours : null, paid_at: r.paid_at, method: r.pay_method, invoice_no: r.invoice_no };
  }
  // Qëndrim pa rezervim: numri i faturës del nga ID-ja e pandryshueshme e qëndrimit
  function sessionMoney(p, now) {
    const paid = p.paid_at != null ? p.amount_cents || 0 : 0;
    const due = p.ended_at == null ? parking.sessionFee(p, { id: p.spot_id, sector: p.sector, has_sensor: p.has_sensor }, now).cents
      : p.paid_at == null ? p.amount_cents || 0 : 0;
    return { paid, due, hours: paid + due > 0 ? Math.max(1, Math.ceil(((due ? p.ended_at ?? now : p.paid_at) - p.started_at) / HOUR)) : null,
      paid_at: p.paid_at, method: p.pay_method, invoice_no: p.ended_at ? `S-${yearOf(p.ended_at)}-${String(p.id).padStart(5, "0")}` : null };
  }

  function item(base, m) {
    const total = m.paid + m.due;
    const payment = m.separate ? "separate" : paymentOf(m.paid, m.due);
    // Faturë ka vetëm kur shuma është përfundimtare
    const invoice = base.status !== "active" && !m.separate && total > 0 && !!m.invoice_no;
    return {
      ...base,
      duration_ms: base.entry_at == null ? null : (base.exit_at ?? Date.now()) - base.entry_at,
      payment_status: payment,
      amount_cents: m.separate ? null : total, paid_cents: m.separate ? null : m.paid, due_cents: m.separate ? null : m.due,
      hours: m.hours ?? null,
      // Tarifa mund të ketë ndryshuar që atëherë: çmimi për orë del nga vetë shuma
      unit_cents: m.hours && total % m.hours === 0 ? total / m.hours : null,
      currency: parking.tariff().currency,
      paid_at: m.paid ? m.paid_at : null, pay_method: m.paid ? m.method : null,
      invoice_no: invoice ? m.invoice_no : null,
    };
  }

  function all(visitorId, now = Date.now()) {
    parking.expireReservations();
    const mine = new Map(q.reservations.all(visitorId).map((r) => [r.id, r]));
    const out = [], used = new Set(), last = new Map();
    for (const p of q.sessions.all(visitorId)) {
      // Maketa: sensori e humbi veturën për një çast dhe hapi qëndrim të ri. Është
      // i njëjti parkim, prandaj vazhdon rreshtin e parë (vetëm kur s'ka shumë të vetën).
      const prev = p.has_sensor && p.reservation_id == null ? last.get(p.spot_id) : null;
      if (prev && prev.row.plate === p.plate && prev.row.exit_at != null && p.started_at - prev.row.exit_at <= GLITCH_MS) {
        const own = sessionMoney(p, now);
        if (own.paid + own.due === 0) {
          const active = p.ended_at == null;
          Object.assign(prev.row, {
            exit_at: p.ended_at, duration_ms: (p.ended_at ?? now) - prev.row.entry_at,
            status: active ? "active" : "completed", invoice_no: active ? null : prev.invoice,
          });
          continue;
        }
      }
      const r = p.reservation_id == null ? null : mine.get(p.reservation_id);
      if (r) used.add(r.id);
      const row = item({
        id: `s${p.id}`, kind: "session", key: p.spot_key, sector: p.sector, plate: p.plate, date: p.started_at,
        entry_at: p.started_at, exit_at: p.ended_at, status: p.ended_at == null ? "active" : "completed",
      }, r ? reservationMoney(r, now) : p.reservation_id != null ? { separate: true, paid: 0, due: 0 } : sessionMoney(p, now));
      out.push(row);
      last.set(p.spot_id, { row, invoice: row.invoice_no });
    }
    for (const r of mine.values()) {
      if (used.has(r.id) || r.status === "reserved") continue;   // ajo në pritje s'është ende parkim
      const m = reservationMoney(r, now);
      if (r.checked_in_at == null && m.paid + m.due === 0) continue;
      out.push(item({
        id: `r${r.id}`, kind: "reservation", key: r.spot_key, sector: r.sector, plate: r.plate,
        date: r.checked_in_at ?? r.billed_from ?? r.starts_at, entry_at: r.checked_in_at, exit_at: r.checked_out_at, status: r.status,
      }, m));
    }
    return out.sort((a, b) => b.date - a.date);
  }

  const list = (visitorId, { from = null, to = null, sector = null, status = null, payment = null } = {}) =>
    all(visitorId).filter((x) => (from === null || x.date >= from) && (to === null || x.date <= to) &&
      (!sector || x.sector === sector) && (!status || x.status === status) && (!payment || x.payment_status === payment));

  function stats(visitorId) {
    const rows = all(visitorId), sessions = rows.filter((x) => x.kind === "session");
    const sum = (a, k) => a.reduce((n, x) => n + (x[k] || 0), 0);
    return {
      sessions: sessions.length, active: sessions.filter((x) => x.status === "active").length,
      completed: sessions.filter((x) => x.status === "completed").length,
      total_duration_ms: sum(sessions, "duration_ms"),
      spent_cents: sum(rows, "paid_cents"), due_cents: sum(rows, "due_cents"), currency: parking.tariff().currency,
    };
  }

  // E njëjta përgjigje për "s'ekziston" dhe "s'është e jotja": ID-të s'zbulojnë asgjë
  function one(visitorId, id) {
    const row = all(visitorId).find((x) => x.id === id);
    if (!row) throw new HttpError(404, "Parkimi nuk u gjet");
    return row;
  }

  return { list, stats, one };
}

module.exports = { createHistory, STATUSES, PAYMENTS };
