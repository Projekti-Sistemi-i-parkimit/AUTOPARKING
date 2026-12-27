"use strict";

const { Router } = require("express");
const { HttpError } = require("../middleware/errors");
const { requireAdmin, requireRole } = require("../middleware/auth");
const { requireEnum } = require("../lib/validate");
const { logAction } = require("../services/audit");
const { LOTS } = require("../../../frontend/shared/js/lots.js");

const sectorOf = (v, required = true) => {
  if (!v && !required) return null;
  if (!LOTS[v]) throw new HttpError(404, "Parkingu nuk ekziston");
  return v;
};
const int = (v, d, lo, hi) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

// Publike: vetëm të dhëna pa identitet (asnjë targë, asnjë emër)
function publicInsights(intel) {
  const router = Router();
  router.get("/features", (req, res) => res.json({ data: intel.features() }));
  // GET /api/recommend?sector=&prefer=balanced|near|price|easy&need=ev|accessible&hours=2
  router.get("/recommend", (req, res) => {
    const need = req.query.need ? requireEnum(req.query.need, "need", ["ev", "accessible"]) : null;
    res.json(intel.recommend({ sector: sectorOf(req.query.sector, false), prefer: String(req.query.prefer || "balanced"), need, hours: int(req.query.hours, 2, 1, 72) }));
  });
  // "accuracy" (gabimi i matur) llogaritet një herë në orë për çdo parking
  router.get("/forecast", (req, res) => res.json(intel.forecast(sectorOf(req.query.sector), { withBacktest: true })));
  return router;
}

function adminInsights(db, intel, parking) {
  const router = Router();
  const auth = requireAdmin(db);
  router.get("/admin/alerts", auth, (req, res) => res.json({ data: intel.alerts() }));
  router.get("/admin/health", auth, (req, res) => res.json({ ...intel.health(), sensors: intel.sensorHealth() }));
  router.get("/admin/analytics", auth, (req, res) => res.json(intel.analytics(int(req.query.days, 1, 1, 90))));
  router.get("/admin/heat", auth, (req, res) => res.json({ data: intel.heat() }));
  router.get("/admin/forecast", auth, (req, res) => res.json(intel.forecast(sectorOf(req.query.sector), { withBacktest: true })));
  router.get("/admin/replay", auth, (req, res) => res.json(intel.replay(sectorOf(req.query.sector), int(req.query.minutes, 60, 5, 1440))));
  router.get("/admin/pricing", auth, (req, res) => res.json({ data: parking.pricing() }));
  // PUT /api/admin/pricing/:sector { rate_cents, opens, closes }
  router.put("/admin/pricing/:sector", auth, requireRole("admin"), (req, res) => {
    const sector = sectorOf(req.params.sector);
    const next = parking.setPricing(sector, req.body || {});
    logAction(db, req.admin.id, "pricing_set", { sector, ...next });
    res.json({ ok: true, sector, ...next });
  });
  router.post("/admin/spots/:key/kind", auth, (req, res) => {
    const kind = requireEnum((req.body || {}).kind, "kind", ["standard", "accessible", "ev"]);
    intel.setFeature(req.params.key, kind);
    logAction(db, req.admin.id, "spot_kind_set", { key: req.params.key, kind });
    res.json({ ok: true, key: req.params.key, kind });
  });
  return router;
}
module.exports = { publicInsights, adminInsights };
