"use strict";

const { Router } = require("express");
const { requireVisitor, optionalVisitor } = require("../middleware/auth");
const { optionalEnum } = require("../lib/validate");
const { LOTS } = require("../../../frontend/shared/js/lots.js");

// Lista e pritjes: GET /api/waitlist (publike; me llogari edhe radha ime) ·
// POST /api/waitlist · DELETE /api/waitlist · POST /api/waitlist/accept
module.exports = function waitlistRoutes(db, waitlist, parking) {
  const router = Router();
  const auth = requireVisitor(db);
  const view = (visitorId) => ({ sectors: waitlist.sectors(), entry: visitorId ? waitlist.entry(visitorId) : null, offer_minutes: waitlist.OFFER_MS / 60_000 });

  router.get("/waitlist", optionalVisitor(db), (req, res) => {
    waitlist.process();
    res.set("Cache-Control", "no-store").json(view(req.visitor?.id));
  });
  router.post("/waitlist", auth, (req, res) => {
    waitlist.join(req.visitor, optionalEnum((req.body || {}).sector || null, "sector", Object.keys(LOTS)));
    res.status(201).json(view(req.visitor.id));
  });
  router.delete("/waitlist", auth, (req, res) => {
    waitlist.leave(req.visitor.id);
    res.json(view(req.visitor.id));
  });
  // Përgjigjja ka formën e POST /api/reserve (token-i i QR-së kthehet vetëm këtu)
  router.post("/waitlist/accept", auth, (req, res) => {
    const { r, token } = waitlist.accept(req.visitor.id);
    res.status(201).json({
      ok: true, key: r.spot_key, start: r.starts_at, end: null, open_ended: true, status: r.status, name: r.visitor_name, plate: r.plate,
      phone: r.phone, has_sensor: !!r.has_sensor, invoice_no: r.invoice_no, amount_cents: r.amount_cents, currency: parking.tariff().currency,
      paid: r.amount_cents === 0, since: r.billed_from, running: r.amount_cents > 0, rate_cents: parking.tariff(r.sector).rate_cents,
      token, qr_path: `/#/r/${token}`,
    });
  });
  return router;
};
