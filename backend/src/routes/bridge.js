"use strict";

const { Router } = require("express");
const { maskPlate } = require("../lib/privacy");
const { HttpError } = require("../middleware/errors");
const { requireApiKey } = require("../middleware/auth");
const { requireEnum, requireString, optionalNumber } = require("../lib/validate");

// Rrugët e urës së Arduino-s — të gjitha kërkojnë çelës API (header x-api-key).
// POST /api/sensor ruan formatin që përdor tashmë frontend-i (Web Serial bridge).
module.exports = function bridgeRoutes(db, parking, hub) {
  const router = Router();
  // KUJDES: çelësi API kërkohet vetëm për rrugët e urës — jo me router.use(),
  // sepse ai do të bllokonte edhe rrugët e router-ëve të mëpasshëm nën /api.
  const apiKey = requireApiKey(db);

  // POST /api/sensor  { spots: [{ key, status?, cm?, sensor_ok? }] }
  router.post("/sensor", apiKey, (req, res) => {
    const { spots } = req.body || {};
    if (!Array.isArray(spots) || spots.length === 0) {
      throw new HttpError(400, 'Trupi duhet të ketë "spots" si listë jo bosh');
    }
    if (spots.length > 500) throw new HttpError(400, "Maksimumi 500 vende për kërkesë");
    const known = [];
    const unknownKeys = [];
    for (const s of spots) {
      const key = requireString(s && s.key, "key", { max: 20 });
      // Pranohen vetëm vendet me sensor fizik (Sektori A) — sektorët online
      // B/C menaxhohen nga aplikacioni, jo nga ura e Arduino-s.
      const spot = db.prepare("SELECT has_sensor FROM spots WHERE spot_key = ?").get(key);
      if (!spot || !spot.has_sensor) {
        unknownKeys.push(key);
        continue;
      }
      known.push({
        key,
        cm: optionalNumber(s.cm, "cm", { min: -1, max: 1000 }),
        sensor_ok: s.sensor_ok,
        status: s.status == null ? null : requireEnum(s.status, "status", ["free", "occupied", "unknown"]),
      });
    }
    const changes = parking.ingest(known);
    res.json({ ok: true, applied: known.length, changed: changes.length, unknown_keys: unknownKeys });
  });

  // POST /api/events  { type: "entry"|"exit"|"denied"|"full", plate?, details? }
  //   entry/exit — veturë kaloi te barriera
  //   denied     — dalja u REFUZUA: vendi (details, p.sh. "A-P3") u lirua pa
  //                u skanuar QR-ja e tij — barriera mbetet e mbyllur
  //   full       — hyrja u refuzua: parkingu është plot
  router.post("/events", apiKey, (req, res) => {
    const type = requireEnum((req.body || {}).type, "type", ["entry", "exit", "denied", "full"]);
    const plate = req.body.plate ? requireString(req.body.plate, "plate", { max: 15 }) : null;
    const details = req.body.details ? requireString(String(req.body.details), "details", { max: 100 }) : null;
    const info = db
      .prepare("INSERT INTO gate_events (type, plate, details, source) VALUES (?, ?, ?, ?)")
      .run(type, plate, details, req.apiKey.name);
    const event = { id: info.lastInsertRowid, type, plate, details, source: req.apiKey.name };
    hub.broadcast("gate_event", { ...event, plate: event.plate ? maskPlate(event.plate) : event.plate }); // rrjedha live është publike
    res.status(201).json(event);
  });

  // POST /api/barrier  { status: "open"|"closed"|"error", gate?: "in"|"out", reason? }
  //   gate "in" = barriera e HYRJES, "out" = barriera e DALJES; pa "gate" = të dyja.
  //   "status" në përgjigje/SSE është gjendja e përmbledhur (e hapur kur
  //   cilado është hapur); "gates" jep gjendjen e secilës.
  router.post("/barrier", apiKey, (req, res) => {
    const body = req.body || {};
    const status = requireEnum(body.status, "status", ["open", "closed", "error"]);
    const gate = body.gate == null ? null : requireEnum(body.gate, "gate", ["in", "out"]);
    const reason = body.reason ? requireString(body.reason, "reason", { max: 200 }) : null;
    const current = db.prepare("SELECT status FROM barrier_state WHERE id = 1").get();
    const next = parking.setGate(gate, status);
    db.prepare("UPDATE barrier_state SET status = ?, updated_at = datetime('now') WHERE id = 1").run(next.status);
    db.prepare("INSERT INTO barrier_events (status, reason, source) VALUES (?, ?, ?)").run(
      status, reason, req.apiKey.name
    );
    const changed = current.status !== next.status || next.changed;
    if (changed) {
      hub.broadcast("barrier_update", { status: next.status, reason, gate, gates: next.gates }, "barrier");
    }
    res.json({ ok: true, status: next.status, gates: next.gates, changed });
  });

  return router;
};