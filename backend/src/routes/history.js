"use strict";

const { Router } = require("express");
const { HttpError } = require("../middleware/errors");
const { requireVisitor } = require("../middleware/auth");
const { optionalEnum, pagination, paginated } = require("../lib/validate");
const { STATUSES, PAYMENTS } = require("../services/history");
const { invoicePdf } = require("../documents/invoice-pdf");
const { LOTS } = require("../../../frontend/shared/js/lots.js");

// Historiku im: GET /api/my/history · /stats · /:id · /:id/invoice.pdf
// Kërkon GJITHMONË token-in e llogarisë; ?plate= nuk pranohet si identitet.
module.exports = function historyRoutes(db, history, config = {}) {
  const router = Router();
  const auth = [requireVisitor(db), (req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); }];

  const time = (value, field) => {
    if (value == null || value === "") return null;
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(400, `Fusha "${field}" duhet të jetë kohë në milisekonda`);
    return n;
  };
  const choice = (value, field, allowed) => optionalEnum(value === "" ? null : value, field, allowed);

  router.get("/my/history", auth, (req, res) => {
    const pg = pagination(req.query, { defaultLimit: 20, maxLimit: 100 });
    const rows = history.list(req.visitor.id, {
      from: time(req.query.from, "from"), to: time(req.query.to, "to"),
      sector: choice(req.query.sector, "sector", Object.keys(LOTS)),
      status: choice(req.query.status, "status", STATUSES),
      payment: choice(req.query.payment, "payment", PAYMENTS),
    });
    res.json(paginated(rows.slice(pg.offset, pg.offset + pg.limit), pg, rows.length));
  });
  router.get("/my/history/stats", auth, (req, res) => res.json(history.stats(req.visitor.id)));
  router.get("/my/history/:id", auth, (req, res) => res.json(history.one(req.visitor.id, req.params.id)));

  router.get("/my/history/:id/invoice.pdf", auth, async (req, res, next) => {
    try {
      const row = history.one(req.visitor.id, req.params.id);
      if (!row.invoice_no) {
        throw new HttpError(409, row.status === "active" ? "Fatura del pasi ta përfundosh parkimin" : "Ky parkim s'ka faturë", { code: "no_invoice" });
      }
      const pdf = await invoicePdf({ row, customer: req.visitor, lot: LOTS[row.sector], lang: req.query.lang === "en" ? "en" : "sq", timeZone: config.timeZone });
      res.set({ "Content-Type": "application/pdf", "Content-Length": pdf.length, "Content-Disposition": `attachment; filename="AutoParking-${row.invoice_no}.pdf"` });
      res.end(pdf);
    } catch (e) { next(e); }
  });
  return router;
};
