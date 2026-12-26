"use strict";

const { Router } = require("express");
const { pagination, paginated, optionalEnum } = require("../lib/validate");
const { maskPlate } = require("../lib/privacy");
const { staffCheck } = require("../middleware/auth");

// Lexim publik i ngjarjeve të hyrjes/daljes dhe gjendjes së barrierës.
module.exports = function eventsRoutes(db, parking) {
  const router = Router();
  const isStaff = staffCheck(db);

  // GET /api/events?type=entry&page=1&limit=50
  router.get("/events", (req, res) => {
    const type = optionalEnum(req.query.type, "type", ["entry", "exit", "denied", "full"]);
    const pg = pagination(req.query);
    const whereSql = type ? "WHERE type = ?" : "";
    const params = type ? [type] : [];
    const total = db.prepare(`SELECT COUNT(*) AS n FROM gate_events ${whereSql}`).get(...params).n;
    const rows = db
      .prepare(`SELECT id, type, plate, details, source, created_at FROM gate_events ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, pg.limit, pg.offset);
    if (!isStaff(req)) for (const r of rows) if (r.plate) r.plate = maskPlate(r.plate);
    res.json(paginated(rows, pg, total));
  });

  // GET /api/barrier — gjendja aktuale: e përmbledhur + për secilën barrierë
  // (gates.in = hyrja, gates.out = dalja)
  router.get("/barrier", (req, res) => {
    const row = db.prepare("SELECT status, updated_at FROM barrier_state WHERE id = 1").get();
    const live = parking ? parking.gateState().gates : { in: row.status, out: row.status };
    // Pas rinisjes së serverit memoria është bosh: mos trego "të mbyllura"
    // kur databaza thotë se barriera kishte mbetur e hapur.
    const gates = row.status === "open" && live.in !== "open" && live.out !== "open"
      ? { in: "open", out: "open" } : live;
    res.json({ ...row, gates });
  });

  // GET /api/barrier/events?page=1&limit=50
  router.get("/barrier/events", (req, res) => {
    const pg = pagination(req.query);
    const total = db.prepare("SELECT COUNT(*) AS n FROM barrier_events").get().n;
    const rows = db
      .prepare("SELECT id, status, reason, source, created_at FROM barrier_events ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(pg.limit, pg.offset);
    res.json(paginated(rows, pg, total));
  });

  return router;
};