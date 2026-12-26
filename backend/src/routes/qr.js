"use strict";

const { Router } = require("express");
const { HttpError } = require("../middleware/errors");
const { requireString, requirePlate } = require("../lib/validate");
const { optionalVisitor } = require("../middleware/auth");

// Integrimi me QR (skema e Isra-s): informacioni i QR-së për çdo vend,
// regjistrimi i skanimeve ("Parkova këtu") dhe "Gjeje veturën time".
module.exports = function qrRoutes(db, config, hub, parking) {
  const router = Router();

  // URL-ja që kodohet në QR për një vend. Përdor PUBLIC_BASE_URL nëse është
  // konfiguruar (prodhim); ndryshe null — frontend-i e ndërton vetë nga
  // adresa e shfletuesit (zhvillim lokal).
  function spotUrl(spotKey) {
    const base = (config && config.publicBaseUrl) || "";
    return base ? `${base}/#/spot/${encodeURIComponent(spotKey)}` : null;
  }

  // GET /api/qr/find?plate=01-234-AB — vendi i fundit ku ka parkuar targa
  // (para /:key që të mos kapet "find" si çelës vendi)
  router.get("/qr/find", (req, res) => {
    const plate = requirePlate(req.query.plate);
    const row = db
      .prepare(
        `SELECT s.spot_key, s.sector, s.label, q.created_at AS scanned_at, st.status
         FROM qr_scans q JOIN spots s ON s.id = q.spot_id
         JOIN spot_status st ON st.spot_id = s.id
         WHERE q.plate = ? ORDER BY q.id DESC LIMIT 1`
      )
      .get(plate);
    if (!row) throw new HttpError(404, `Asnjë skanim i regjistruar për targën "${plate}"`);
    res.json(row);
  });

  // GET /api/qr/:key — informacioni i QR-së për një vend
  router.get("/qr/:key", (req, res) => {
    const row = db
      .prepare(
        `SELECT s.spot_key, s.sector, s.label, q.code, st.status
         FROM qr_codes q JOIN spots s ON s.id = q.spot_id
         JOIN spot_status st ON st.spot_id = s.id WHERE s.spot_key = ?`
      )
      .get(req.params.key);
    if (!row) throw new HttpError(404, `Vendi "${req.params.key}" nuk ekziston`);
    res.json({ ...row, url: spotUrl(row.spot_key) });
  });

  // POST /api/qr/scan  { code, plate? } — "Parkova këtu": skanohet QR-ja e
  // vendit ku u parkua vetura.
  // - Me llogari (Bearer token i vizitorit): targa merret nga llogaria (mund
  //   të mbishkruhet me "plate" kur shoferi ka ndërruar veturë) dhe vendi
  //   shfaqet te "Parkimi im" / "Gjej veturën".
  // - Pa llogari: mjafton targa — vendi gjendet më pas me kërkim sipas targës.
  // Parking 1 (sensorë): skanimi e VERIFIKON vendin — pa të, barriera e
  // daljes nuk hapet. Parkingjet online: skanimi e zë vetë vendin.
  // Gabimet që duhet t'i dallojë aplikacioni:
  //   409 { code: "spot_reserved", key, free: [...] }  vendi është i rezervuar
  //        nga dikush tjetër → «ndërro vendin e parkimit» (asgjë s'regjistrohet)
  //   402 { code: "unpaid" }  rezervimi im ka faturë të papaguar
  // Pa targë dhe pa llogari (telefon që e hap QR-në për herë të parë): kur
  // vendi i maketës është i rezervuar kthehet po ai 409 — njoftimi del sapo
  // hapet faqja, pa pritur që shoferi të shkruajë targën; përndryshe 400.
  router.post("/qr/scan", optionalVisitor(db), (req, res) => {
    const body = req.body || {};
    const code = requireString(body.code, "code", { max: 100 }).toUpperCase();
    const given = body.plate != null && String(body.plate).trim() !== "";
    const plate = given ? requirePlate(body.plate) : req.visitor ? req.visitor.plate : null;
    const spot = db
      .prepare(
        `SELECT s.* FROM qr_codes q JOIN spots s ON s.id = q.spot_id
         WHERE q.code = ? OR s.spot_key = ?`
      )
      .get(code, code);
    if (plate == null) {
      if (spot) parking.refuseAnonymousScan(spot); // hedh 409 kur vendi është i rezervuar
      requirePlate(body.plate);                    // 400: mungon targa
    }
    if (!spot) throw new HttpError(404, `Kodi QR "${code}" nuk njihet`);
    const result = parking.registerScan(spot, {
      plate,
      name: req.visitor ? req.visitor.name : "",
      phone: req.visitor ? req.visitor.phone : null,
      visitorId: req.visitor ? req.visitor.id : null,
    });
    res.status(201).json({
      ok: true,
      key: result.key,
      plate,
      sector: spot.sector,
      label: spot.label,
      has_sensor: !!spot.has_sensor,
      state: result.state, // "parked" | "pending" (sensori s'e ka parë ende veturën)
      moved_from: result.moved_from,
      reservation: result.reservation, // "activated" kur skanimi aktivizoi rezervimin tim
    });
  });

  return router;
};