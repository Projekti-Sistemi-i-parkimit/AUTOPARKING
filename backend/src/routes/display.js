"use strict";

const { Router } = require("express");

// Ekrani i hyrjes (#/display): GET /api/display — publike, vetëm lexim.
// Kthen VETËM numra për parkingjet dhe lëvizjet e fundit sipas vendit:
// asnjë targë, emër, telefon, faturë apo ID e brendshme.
const ACTIVITY = 8;
const DAY = 24 * 3600_000;

module.exports = function displayRoutes(db, intel, parking, config = {}) {
  const router = Router();
  const q = {
    entered: db.prepare(
      `SELECT 'in' AS type, s.spot_key AS key, p.started_at AS ts, COALESCE(p.phone, '') = 'sim' AS sim
       FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
       WHERE p.started_at >= @since ORDER BY p.started_at DESC LIMIT @n`),
    left: db.prepare(
      `SELECT 'out' AS type, s.spot_key AS key, p.ended_at AS ts, COALESCE(p.phone, '') = 'sim' AS sim
       FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
       WHERE p.ended_at >= @since ORDER BY p.ended_at DESC LIMIT @n`),
    gate: db.prepare(
      `SELECT type, details, CAST(strftime('%s', created_at) AS INTEGER) * 1000 AS ts
       FROM gate_events ORDER BY id DESC LIMIT @n`),
  };

  // offline = asnjë vend me gjendje të njohur · busy = mbi pragun e alarmit të kapacitetit
  function statusOf({ known, free, open }) {
    if (!known) return "offline";
    if (!open) return "closed";
    if (free <= 0) return "full";
    return (100 * (known - free)) / known >= intel.FULL_PCT ? "busy" : "open";
  }

  // "free" = vende që mund t'i zërë dikush tani: të lira dhe pa rezervim në fuqi
  function counts(o, open) {
    const free = o.known - o.occupied - o.reserved;
    return {
      total: o.total, known: o.known, occupied: o.occupied, reserved: o.reserved, free,
      occupancy_pct: o.known ? Math.round((100 * o.occupied) / o.known) : null,
      simulated: o.simulated, status: statusOf({ known: o.known, free, open }),
    };
  }

  function activity(now) {
    const since = now - DAY;
    const gate = q.gate.all({ n: ACTIVITY }).filter((e) => e.ts >= since).map((e) => ({
      type: { entry: "gate_in", exit: "gate_out" }[e.type] || e.type,
      // "details" është tekst i lirë nga ura: publikohet vetëm çelësi i vendit
      key: /^[A-Z]-P\d+/.exec(e.details || "")?.[0] || null,
      ts: e.ts, sim: false,
    }));
    const moves = [...q.entered.all({ since, n: ACTIVITY }), ...q.left.all({ since, n: ACTIVITY })].map((e) => ({ ...e, sim: !!e.sim }));
    return [...moves, ...gate].sort((a, b) => b.ts - a.ts).slice(0, ACTIVITY);
  }

  router.get("/display", (req, res) => {
    const now = Date.now();
    parking.expireReservations();
    const rows = intel.occupancy();
    const sum = { total: 0, known: 0, occupied: 0, reserved: 0, simulated: 0 };
    for (const o of rows) for (const k of Object.keys(sum)) sum[k] += o[k];
    const sensors = intel.sensorHealth(now), maxAge = config.sensorOfflineS || 60;
    res.set("Cache-Control", "no-store");
    res.json({
      ts: now,
      overall: counts(sum, rows.some((o) => parking.isOpenAt(o.sector, now))),
      sectors: rows.map((o) => ({ sector: o.sector, ...counts(o, parking.isOpenAt(o.sector, now)) })),
      sensors: { total: sensors.length, online: sensors.filter((s) => s.ok && s.age_s !== null && s.age_s <= maxAge).length },
      gates: parking.barrierState().gates,
      activity: activity(now),
    });
  });

  return router;
};
