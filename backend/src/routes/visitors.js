"use strict";

const { Router } = require("express");
const { HttpError } = require("../middleware/errors");
const { requireVisitor, optionalVisitor } = require("../middleware/auth");
const { generateToken, hashToken } = require("../lib/tokens");
const { requireString, optionalNumber, requirePhone, requirePlate } = require("../lib/validate");

// Rrugët e vizitorëve:
//   POST /api/login            regjistrim / kyçje (emër opsional + telefon + targë)
//   GET|PUT /api/me            llogaria ime (ndrysho emrin, telefonin, targën)
//   POST /api/reserve          rezervim (targa mund të ndryshohet për këtë rezervim)
//   DELETE /api/reserve/:key   anulim i rezervimit tim
//   GET /api/my/reservations   rezervimet e mia
//   GET /api/my/parking        ku e kam veturën tani ("Gjej veturën")
//   POST /api/my/parking/:key/leave   "Po largohem" (liron vendin online)
//
// REGJISTRIMI NUK ËSHTË I DETYRUESHËM: rezervimi, "rezervimet e mia",
// "parkimi im" dhe "po largohem" punojnë edhe për MYSAFIRIN — pa token,
// vetëm me targën e veturës (plate). Llogaria (telefon + targë) është
// opsionale: shërben që shoferi të njihet edhe në pajisje të tjera.
module.exports = function visitorRoutes(db, parking, hub) {
  const router = Router();
  const auth = requireVisitor(db);
  const optional = optionalVisitor(db);

  // Llogari (Bearer token) OSE mysafir. Token i dhënë por i pavlefshëm → 401,
  // që pajisja ta harrojë dhe të vazhdojë si mysafir.
  const who = (req, res, next) =>
    optional(req, res, () => {
      if (!req.visitor && String(req.headers.authorization || "").startsWith("Bearer ")) {
        return res.status(401).json({ error: "Token i pavlefshëm, kyçuni përsëri" });
      }
      next();
    });

  const given = (x) => x != null && String(x).trim() !== "";
  // Targa e mysafirit: nga trupi ose nga ?plate=
  function guestPlate(req) {
    const raw = given((req.body || {}).plate) ? req.body.plate : req.query.plate;
    if (!given(raw)) throw new HttpError(400, "Shkruaj targën e veturës");
    return requirePlate(raw);
  }

  const publicVisitor = (v) => ({ name: v.name, phone: v.phone, plate: v.plate });
  const optionalName = (value) =>
    value == null || String(value).trim() === "" ? "" : requireString(String(value), "name", { max: 40 });

  // POST /api/login  { phone, plate, name? } → { token, name, phone, plate, created }
  // Llogaria identifikohet nga numri i telefonit:
  // - numër i ri        → krijohet llogaria (regjistrimi bëhet vetëm një herë);
  // - numër ekzistues   → kyçje, por vetëm me targën e regjistruar në llogari
  //   (targa ndryshohet nga "Llogaria ime" ose gjatë rezervimit).
  // Pajisja e mban token-in, prandaj përdoruesi njihet automatikisht më pas.
  router.post("/login", (req, res) => {
    const body = req.body || {};
    const phone = requirePhone(body.phone);
    const plate = requirePlate(body.plate);
    const name = optionalName(body.name);

    let visitor = db.prepare("SELECT * FROM visitors WHERE phone = ?").get(phone);
    let created = false;
    if (visitor) {
      if (visitor.plate !== plate) {
        throw new HttpError(
          409,
          "Ky numër telefoni është i regjistruar me një targë tjetër — shkruaj targën e regjistruar në llogari"
        );
      }
      if (name && name !== visitor.name) {
        db.prepare("UPDATE visitors SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name, visitor.id);
        visitor.name = name;
      }
    } else {
      const info = db
        .prepare("INSERT INTO visitors (name, phone, plate) VALUES (?, ?, ?)")
        .run(name, phone, plate);
      visitor = { id: info.lastInsertRowid, name, phone, plate };
      created = true;
    }

    const token = generateToken("vt_");
    db.prepare("INSERT INTO visitor_tokens (token_hash, name, plate, visitor_id) VALUES (?, ?, ?, ?)").run(
      hashToken(token), visitor.name, visitor.plate, visitor.id
    );
    res.status(201).json({ token, ...publicVisitor(visitor), created });
  });

  // GET /api/me — të dhënat e llogarisë (për njohjen automatike në çdo pajisje të kyçur)
  router.get("/me", auth, (req, res) => {
    res.json(publicVisitor(req.visitor));
  });

  // PUT /api/me  { name?, phone?, plate? } — p.sh. kur ndërrohet vetura
  router.put("/me", auth, (req, res) => {
    const body = req.body || {};
    const next = { ...req.visitor };
    if (body.name !== undefined) next.name = optionalName(body.name);
    if (body.plate !== undefined) next.plate = requirePlate(body.plate);
    if (body.phone !== undefined) {
      next.phone = requirePhone(body.phone);
      const taken = db.prepare("SELECT id FROM visitors WHERE phone = ? AND id != ?").get(next.phone, next.id);
      if (taken) throw new HttpError(409, "Ky numër telefoni përdoret nga një llogari tjetër");
    }
    db.prepare(
      "UPDATE visitors SET name = ?, phone = ?, plate = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(next.name, next.phone, next.plate, next.id);
    res.json(publicVisitor(next));
  });

  // Politikat (përputhen me services/parking.js):
  const OPEN_HOLD_MS = 24 * 3600_000; // rezervimi pa orar bllokon deri 24h për disponueshmërinë
  const MAX_FUTURE_MS = 7 * 24 * 3600_000; // rezervohet deri 7 ditë përpara
  const MAX_ACTIVE = 3; // rezervime në pritje/aktive për një llogari (ose targë mysafiri)

  // POST /api/reserve  (me llogari: Bearer token · pa llogari: mjafton "plate")
  //   Mënyra A: { key, start?, end }        — me orar daljeje
  //   Mënyra B: { key, start?, open_ended } — "nuk e di ende kur do të dal"
  //   start mungon = tani. Kontrata e vjetër { key, end } mbetet e vlefshme.
  //   Opsionale: { plate, name, phone } — të dhënat e llogarisë vendosen
  //   automatikisht; targa/emri mund të ndryshohen vetëm për këtë rezervim
  //   (p.sh. kur vjen me veturë tjetër).
  //   Mysafiri: { plate } e detyrueshme, { phone, name } opsionale.
  //   Vlen për TË GJITHA parkingjet — edhe për 6 vendet fizike të Parking 1:
  //   aty rezervimi shfaqet në LCD-në e maketës; rezervuesi parkon dhe e
  //   skanon QR-kodin e vendit (kushdo tjetër që e skanon merr njoftimin
  //   «vendi është i rezervuar — ndërro vendin e parkimit»).
  router.post("/reserve", who, (req, res) => {
    const v = req.visitor;
    const body = req.body || {};
    const key = requireString(body.key, "key", { max: 20 });
    const now = Date.now();
    const start = optionalNumber(body.start, "start") || now;
    const openEnded = !!body.open_ended;
    const end = openEnded ? null : optionalNumber(body.end, "end");

    const plate = given(body.plate) ? requirePlate(body.plate) : v ? v.plate : guestPlate(req);
    const phone = given(body.phone) ? requirePhone(body.phone) : v ? v.phone : null;
    const name = (body.name != null ? optionalName(body.name) : v ? v.name : "") || "Vizitor";

    if (!openEnded && !end) {
      throw new HttpError(400, 'Jep orën e daljes ("end") ose zgjidh "open_ended" (pa orar daljeje)');
    }
    if (start < now - 60_000) throw new HttpError(400, "Ora e fillimit nuk mund të jetë në të kaluarën");
    if (start > now + MAX_FUTURE_MS) throw new HttpError(400, "Rezervimet pranohen deri 7 ditë përpara");
    if (end !== null) {
      if (end <= start) throw new HttpError(400, "Ora e daljes duhet të jetë pas orës së hyrjes");
      if (end <= now) throw new HttpError(400, "Ora e përfundimit duhet të jetë në të ardhmen");
    }

    const spot = db
      .prepare(
        `SELECT s.id, s.sector, s.has_sensor, st.status FROM spots s JOIN spot_status st ON st.spot_id = s.id
         WHERE s.spot_key = ?`
      )
      .get(key);
    if (!spot) throw new HttpError(404, `Vendi "${key}" nuk ekziston`);
    // Rezervim që fillon tani: vendi duhet të jetë fizikisht i lirë.
    if (start <= now && spot.status === "occupied") throw new HttpError(409, "Vendi është i zënë");

    parking.expireReservations();

    // Fatura: kjo është vlerësim; koha e pagesës nis te "start" dhe shuma rritet me orët
    if (!parking.isOpenAt(spot.sector, start)) throw new HttpError(409, "Parkingu është i mbyllur në atë orë — zgjidh një orë tjetër");
    const amount = parking.priceFor(start, end, spot.sector);

    // Intervali efektiv i bllokimit (pa orar → deri 24h nga fillimi)
    const effEnd = end !== null ? end : start + OPEN_HOLD_MS;

    // E gjithë verifikimi + regjistrimi në NJË transaksion — kërkesat paralele
    // nuk mund të krijojnë mbivendosje (better-sqlite3 është serial + atomik).
    const token = generateToken("rt_");
    const result = db.transaction(() => {
      // Mbivendosja me rezervime të tjera të të njëjtit vend:
      // ato pa orar ende pa check-in bllokojnë [starts_at, starts_at+24h];
      // ato aktive (vetura brenda) bllokojnë deri në check-out real (pafund).
      const conflict = db
        .prepare(
          `SELECT 1 FROM reservations
           WHERE spot_id = ? AND status IN ('reserved','active')
             AND starts_at < ?
             AND CASE
                   WHEN status = 'active' AND until IS NULL THEN 1
                   ELSE COALESCE(CASE hold WHEN 1 THEN NULL ELSE until END, starts_at + ?) > ?
                 END
           LIMIT 1`
        )
        .get(spot.id, effEnd, OPEN_HOLD_MS, start);
      if (conflict) return { error: new HttpError(409, "Vendi është i rezervuar për këtë interval — zgjidh orar ose vend tjetër") };

      const mine = v
        ? db
            .prepare("SELECT COUNT(*) AS n FROM reservations WHERE visitor_id = ? AND status IN ('reserved','active')")
            .get(v.id).n
        : db
            .prepare(
              `SELECT COUNT(*) AS n FROM reservations
               WHERE visitor_id IS NULL AND plate = ? AND status IN ('reserved','active')`
            )
            .get(plate).n;
      if (mine >= MAX_ACTIVE) {
        return { error: new HttpError(409, `Keni tashmë ${mine} rezervime në fuqi — anuloni një para se të shtoni të ri`) };
      }

      const info = db
        .prepare(
          `INSERT INTO reservations
             (spot_id, visitor_name, plate, created_at, starts_at, until, status, qr_token_hash, phone, visitor_id, amount_cents, billed_from)
           VALUES (?, ?, ?, ?, ?, ?, 'reserved', ?, ?, ?, ?, ?)`
        )
        .run(spot.id, name, plate, now, start, end, hashToken(token), phone, v ? v.id : null, amount, start);
      const id = Number(info.lastInsertRowid);
      const invoiceNo = `F-${new Date(now).getFullYear()}-${String(id).padStart(5, "0")}`;
      db.prepare("UPDATE reservations SET invoice_no = ? WHERE id = ?").run(invoiceNo, id);
      return { id, invoiceNo };
    })();
    if (result.error) throw result.error;

    hub.broadcast("reservation", { key, action: "created" });
    // Token-i kthehet VETËM këtu, një herë — në databazë ruhet vetëm hash-i.
    res.status(201).json({
      ok: true,
      key,
      start,
      end,
      open_ended: openEnded,
      status: "reserved",
      name,
      plate,
      phone,
      has_sensor: !!spot.has_sensor,
      // Vlerësim: shuma e vërtetë del në dalje, sipas kohës reale
      invoice_no: result.invoiceNo,
      amount_cents: amount,
      currency: parking.tariff().currency,
      paid: amount === 0,
      since: start, running: amount > 0 && start <= Date.now(), rate_cents: parking.tariff(spot.sector).rate_cents,
      token,
      qr_path: `/#/r/${token}`,
    });
  });

  // DELETE /api/reserve/:key — anulon rezervimin e vet në pritje për këtë vend.
  // Rezervimi aktiv (vetura brenda) nuk anulohet — përfundohet me check-out.
  // (Mysafiri e anulon me token-in e rezervimit: POST /api/reservation/:token/cancel.)
  // Llogaria i "trashëgon" edhe rezervimet e bëra si mysafir me të njëjtën targë.
  router.delete("/reserve/:key", auth, (req, res) => {
    const spot = db.prepare("SELECT id FROM spots WHERE spot_key = ?").get(req.params.key);
    if (!spot) throw new HttpError(404, `Vendi "${req.params.key}" nuk ekziston`);
    const rows = db
      .prepare(
        `SELECT id, visitor_id, plate FROM reservations WHERE spot_id = ? AND status = 'reserved' AND hold = 0
         ORDER BY starts_at`
      )
      .all(spot.id);
    if (!rows.length) throw new HttpError(404, "Nuk ka rezervim në pritje për këtë vend");
    const mine = rows.find(
      (r) => r.visitor_id === req.visitor.id || (r.visitor_id == null && r.plate === req.visitor.plate)
    );
    if (!mine) throw new HttpError(403, "Mund të anuloni vetëm rezervimin tuaj");
    parking.cancelReservation(mine.id, (req.body || {}).method);
    res.json({ ok: true });
  });

  // GET /api/my/reservations — rezervimet e mia (pa token-ë QR; ata u kthyen
  // vetëm një herë në krijim dhe i mban pajisja e vizitorit).
  // Me llogari: të llogarisë + ato të bëra si mysafir me targën e llogarisë.
  // Mysafir: ?plate=01-234-AB → rezervimet pa llogari të asaj targe.
  router.get("/my/reservations", who, (req, res) => {
    parking.expireReservations();
    const cols = `s.spot_key AS key, s.sector, s.label, s.has_sensor, r.starts_at, r.until, r.status,
                  r.plate, r.checked_in_at, r.checked_out_at,
                  r.invoice_no, r.amount_cents, r.paid_at, r.pay_method, r.billed_from, r.visitor_id`;
    const rows = req.visitor
      ? db
          .prepare(
            `SELECT ${cols} FROM reservations r JOIN spots s ON s.id = r.spot_id
             WHERE r.hold = 0 AND (r.visitor_id = ? OR (r.visitor_id IS NULL AND r.plate = ?))
             ORDER BY r.id DESC LIMIT 20`
          )
          .all(req.visitor.id, req.visitor.plate)
      : db
          .prepare(
            `SELECT ${cols} FROM reservations r JOIN spots s ON s.id = r.spot_id
             WHERE r.visitor_id IS NULL AND r.plate = ? ORDER BY r.id DESC LIMIT 20`
          )
          .all(guestPlate(req));
    // own: e bëri kjo llogari (përndryshe zgjatja kërkon token-in e rezervimit)
    res.json({ data: rows.map(({ visitor_id, ...r }) => ({ ...r, own: !!req.visitor && visitor_id === req.visitor.id, has_sensor: !!r.has_sensor, ...parking.billed(r) })) });
  });

  // POST /api/my/reservations/:key/extend  { until } — "+1 orë" me llogari.
  // Vetëm rezervimi i kësaj llogarie; targa e njëjtë nuk mjafton.
  router.post("/my/reservations/:key/extend", auth, (req, res) => {
    const r = db
      .prepare(
        `SELECT r.id FROM reservations r JOIN spots s ON s.id = r.spot_id
         WHERE s.spot_key = ? AND r.visitor_id = ? AND r.status = 'active' ORDER BY r.id DESC LIMIT 1`
      )
      .get(req.params.key, req.visitor.id);
    if (!r) throw new HttpError(404, "S'ke parkim aktiv me rezervim në këtë vend");
    res.json({ ok: true, ...parking.extendReservation(r.id, (req.body || {}).until) });
  });

  // GET /api/my/parking — vendet ku është e parkuar vetura ime TANI
  // (qëndrimet e hapura të lidhura me llogarinë: skanim QR, "Parkova këtu"
  // ose check-in me rezervim). Baza e "Gjej veturën" me navigim 3D.
  // Mysafir: ?plate=01-234-AB → qëndrimet pa llogari të asaj targe.
  router.get("/my/parking", who, (req, res) => {
    const plate = req.visitor ? null : guestPlate(req);
    const mineSql = req.visitor ? "p.visitor_id = ?" : "p.visitor_id IS NULL AND p.plate = ?";
    const mineArg = req.visitor ? req.visitor.id : plate;
    const rows = db
      .prepare(
        `SELECT s.spot_key AS key, s.id AS spot_id, s.sector, s.label, s.has_sensor, st.status,
                p.plate, p.started_at, p.verified_at, p.planned_until, p.phone, p.amount_cents, p.paid_at
         FROM parking_sessions p
         JOIN spots s ON s.id = p.spot_id
         JOIN spot_status st ON st.spot_id = s.id
         WHERE ${mineSql} AND p.ended_at IS NULL
         ORDER BY p.id DESC`
      )
      .all(mineArg);
    // Skanim "në pritje" te maketa fizike: QR u skanua, sensori s'e ka
    // konfirmuar ende veturën (vlen 3 minuta).
    const pending = db
      .prepare(
        `SELECT s.spot_key AS key, s.sector, s.label, sc.scanned_ms
         FROM qr_scans sc JOIN spots s ON s.id = sc.spot_id
         WHERE ${req.visitor ? "sc.visitor_id = ?" : "sc.visitor_id IS NULL AND sc.plate = ?"}
           AND sc.session_id IS NULL AND sc.scanned_ms >= ?
         ORDER BY sc.id DESC LIMIT 1`
      )
      .get(mineArg, Date.now() - 3 * 60_000);
    res.json({
      data: rows.map(({ spot_id, phone, amount_cents, paid_at, ...r }) => ({
        ...r, has_sensor: !!r.has_sensor,
        fee: parking.sessionFee({ plate: r.plate, started_at: r.started_at, phone, amount_cents, paid_at }, { id: spot_id, sector: r.sector, has_sensor: r.has_sensor }),
      })),
      pending: pending || null,
    });
  });

  // POST /api/my/parking/:key/leave — "Po largohem".
  // Vend online: lirohet vendi dhe mbyllet qëndrimi (rezervimi → completed).
  // Vend me sensor: lirimi vjen nga sensori kur vetura largohet realisht —
  // këtu vetëm hiqet nga llogaria (verifikimi për barrierën mbetet i vlefshëm).
  // Mysafir: { plate } — duhet të përputhet me targën e qëndrimit.
  const myOpen = (req) => {
    const row = db
      .prepare(
        `SELECT p.*, s.spot_key, s.sector, s.has_sensor FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
         WHERE s.spot_key = ? AND p.ended_at IS NULL
           AND ${req.visitor ? "p.visitor_id = ?" : "p.visitor_id IS NULL AND p.plate = ?"}`
      )
      .get(req.params.key, req.visitor ? req.visitor.id : guestPlate(req));
    if (!row) throw new HttpError(404, "Nuk keni veturë të parkuar në këtë vend");
    return { row, spot: { id: row.spot_id, spot_key: row.spot_key, sector: row.sector, has_sensor: row.has_sensor } };
  };
  // POST /api/my/parking/:key/pay { method } — pagesa e qëndrimit pa rezervim.
  // DEMO si pagesat e tjera: simulohet, pa të dhëna kartele.
  router.post("/my/parking/:key/pay", who, (req, res) => {
    const { row, spot } = myOpen(req);
    const method = (req.body || {}).method === "ebanking" ? "ebanking" : "card";
    res.json({ ok: true, key: row.spot_key, ...parking.paySession(spot, row, method) });
  });

  router.post("/my/parking/:key/leave", who, (req, res) => {
    const { row: mine, spot } = myOpen(req);
    const fee = parking.sessionFee(mine, spot);
    if (fee.cents > 0) throw new HttpError(402, "Paguaj qëndrimin para se të dalësh", { code: "session_unpaid", key: mine.spot_key, amount_cents: fee.cents });
    const row = db
      .prepare(
        `SELECT p.id, s.spot_key, s.has_sensor FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
         WHERE s.spot_key = ? AND p.ended_at IS NULL
           AND ${req.visitor ? "p.visitor_id = ?" : "p.visitor_id IS NULL AND p.plate = ?"}`
      )
      .get(req.params.key, req.visitor ? req.visitor.id : guestPlate(req));
    if (!row) throw new HttpError(404, "Nuk keni veturë të parkuar në këtë vend");
    if (row.has_sensor) {
      if (req.visitor) db.prepare("UPDATE parking_sessions SET visitor_id = NULL WHERE id = ?").run(row.id);
      return res.json({ ok: true, key: row.spot_key, freed: false });
    }
    parking.ingest([{ key: row.spot_key, status: "free" }], { recordReadings: false });
    hub.broadcast("reservation", { key: row.spot_key, action: "completed" });
    res.json({ ok: true, key: row.spot_key, freed: true });
  });

  return router;
};
