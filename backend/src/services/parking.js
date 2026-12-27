"use strict";

// Logjika qendrore e parkimit: klasifikimi i matjeve, përditësimi i gjendjes,
// hapja/mbyllja automatike e qëndrimeve, skadimi i rezervimeve dhe
// VERIFIKIMI i vendit me QR ("Parkova këtu").
// Çdo ndryshim real shpërndahet te klientët përmes SSE (hub).

const { HttpError } = require("../middleware/errors");

function createParkingService(db, config, hub) {
  const q = {
    spotByKey: db.prepare("SELECT * FROM spots WHERE spot_key = ?"),
    status: db.prepare("SELECT * FROM spot_status WHERE spot_id = ?"),
    setStatus: db.prepare(
      "UPDATE spot_status SET status = ?, distance_cm = ?, updated_at = datetime('now') WHERE spot_id = ?"
    ),
    insertReading: db.prepare(
      "INSERT INTO sensor_readings (spot_id, distance_cm, status, sensor_ok) VALUES (?, ?, ?, ?)"
    ),
    openSession: db.prepare(
      "SELECT * FROM parking_sessions WHERE spot_id = ? AND ended_at IS NULL"
    ),
    startSession: db.prepare(
      `INSERT INTO parking_sessions
         (spot_id, visitor_name, plate, started_at, planned_until, phone, visitor_id, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ),
    endSession: db.prepare("UPDATE parking_sessions SET ended_at = ? WHERE id = ?"),
    claimSession: db.prepare(
      `UPDATE parking_sessions
       SET visitor_name = ?, plate = ?, phone = ?, visitor_id = ?, verified_at = COALESCE(verified_at, ?)
       WHERE id = ?`
    ),
    // Rezervimi që "mbulon" momentin aktual për një vend (reserved ose active)
    currentReservation: db.prepare(
      `SELECT * FROM reservations
       WHERE spot_id = ? AND status IN ('reserved','active')
         AND starts_at <= ? AND (until IS NULL OR until > ?)
       ORDER BY starts_at LIMIT 1`
    ),
    activateReservation: db.prepare(
      // Hyrja te vendi i mbajtur nga lista e pritjes e bën rezervim të zakonshëm pa orar
      `UPDATE reservations SET status = 'active', checked_in_at = ?, until = CASE hold WHEN 1 THEN NULL ELSE until END, hold = 0
       WHERE id = ? AND status = 'reserved'`
    ),
    linkReservation: db.prepare("UPDATE parking_sessions SET reservation_id = ? WHERE id = ?"),
    completeReservation: db.prepare(
      `UPDATE reservations SET status = 'completed', checked_out_at = ?
       WHERE spot_id = ? AND status = 'active'`
    ),
    // Skadimi: me orar → kur kalon "until" pa check-in; pa orar → kur kalon
    // afati i paraqitjes (no-show) pa check-in. Statusi ruhet për faqen e QR-së.
    expireReservations: db.prepare(
      `UPDATE reservations SET status = 'expired'
       WHERE status = 'reserved'
         AND ((until IS NOT NULL AND until < ?) OR (until IS NULL AND starts_at + ? < ?))`
    ),
    // Rezervimi me faturë TË PAPAGUAR që e mban vendin tani (në pritje ose
    // me veturën brenda) — derisa të paguhet, vendi nuk verifikohet.
    dueReservation: db.prepare(
      `SELECT * FROM reservations
       WHERE spot_id = ? AND amount_cents > 0 AND paid_at IS NULL
         AND (status = 'active'
              OR (status = 'reserved' AND starts_at <= ? AND (until IS NULL OR until > ?)))
       ORDER BY starts_at LIMIT 1`
    ),
    verifySession: db.prepare("UPDATE parking_sessions SET verified_at = ? WHERE id = ? AND verified_at IS NULL"),
    insertScan: db.prepare(
      "INSERT INTO qr_scans (spot_id, plate, visitor_id, session_id, scanned_ms) VALUES (?, ?, ?, ?, ?)"
    ),
    // Skanimi më i fundit "në pritje" për një vend: shoferi e skanoi QR-në
    // pak PARA se sensori ta raportonte veturën (ose para "Parkova këtu").
    pendingScan: db.prepare(
      `SELECT sc.*, v.name AS v_name, v.phone AS v_phone
       FROM qr_scans sc LEFT JOIN visitors v ON v.id = sc.visitor_id
       WHERE sc.spot_id = ? AND sc.session_id IS NULL AND sc.scanned_ms >= ?
       ORDER BY sc.id DESC LIMIT 1`
    ),
    attachScan: db.prepare("UPDATE qr_scans SET session_id = ? WHERE id = ?"),
    attachSpotScans: db.prepare(
      "UPDATE qr_scans SET session_id = ? WHERE spot_id = ? AND session_id IS NULL"
    ),
    // Qëndrimi i fundit i VERIFIKUAR i një vendi, i mbyllur shumë pak më parë
    recentVerified: db.prepare(
      `SELECT * FROM parking_sessions
       WHERE spot_id = ? AND ended_at IS NOT NULL AND ended_at >= ? AND verified_at IS NOT NULL
       ORDER BY id DESC LIMIT 1`
    ),
    // Qëndrimet e hapura të së njëjtës veturë/llogari në vende ONLINE
    otherOnlineSessions: db.prepare(
      `SELECT p.id, s.spot_key FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
       WHERE p.ended_at IS NULL AND s.has_sensor = 0 AND p.spot_id != ?
         AND ((? IS NOT NULL AND p.visitor_id = ?) OR p.plate = ?)`
    ),
    // Vendet e lira të një sektori që NUK i mban asnjë rezervim tani — u
    // sugjerohen shoferëve kur vendi që skanuan është i rezervuar.
    freeUnreserved: db.prepare(
      `SELECT s.spot_key FROM spots s JOIN spot_status st ON st.spot_id = s.id
       WHERE s.sector = ? AND st.status = 'free'
         AND NOT EXISTS (
           SELECT 1 FROM reservations r
           WHERE r.spot_id = s.id AND r.status IN ('reserved','active')
             AND r.starts_at <= ? AND (r.until IS NULL OR r.until > ?))
       ORDER BY s.id LIMIT 12`
    ),
    insertGateEvent: db.prepare(
      "INSERT INTO gate_events (type, plate, details, source) VALUES (?, ?, ?, ?)"
    ),
  };

  // A i përket rezervimi r këtij shoferi? (llogaria e njëjtë ose targa e njëjtë)
  const ownsReservation = (r, who) =>
    !!r && ((who.visitorId != null && r.visitor_id === who.visitorId) || r.plate === who.plate);

  // Politikat e rezervimeve pa orar daljeje (që vendet të mos bllokohen pafund):
  // - NOSHOW_MS: pa check-in brenda 2 orësh nga fillimi → rezervimi skadon.
  // - OPEN_HOLD_MS: për llogaritjen e disponueshmërisë, një rezervim i hapur
  //   bllokon vendin deri 24 orë nga fillimi (pas check-in: deri në check-out).
  const RES_POLICY = { NOSHOW_MS: 2 * 3600_000, OPEN_HOLD_MS: 24 * 3600_000 };

  // ---------- Fatura e rezervimit ----------
  // Paguhet koha REALE: nga hyrja deri te pagesa, çdo orë e nisur, min. 1 orë.
  // Para hyrjes amount_cents është vetëm vlerësim (orari i planifikuar ose 1 orë).
  const cents = (v, d) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : d);
  // Çmimi dhe orari mund të caktohen për çdo parking nga paneli (settings.pricing);
  // pa cilësim vlejnë RESERVATION_* nga environment-i dhe orari 24 orë.
  const readPricing = db.prepare("SELECT value FROM settings WHERE key = 'pricing'");
  let priced = {};
  try { priced = JSON.parse(readPricing.get()?.value || "{}"); } catch { /* cilësim i dëmtuar → parazgjedhjet */ }
  const tariff = (sector) => ({
    rate_cents: cents(priced[sector]?.rate_cents, cents(config.reservationRateCents, 100)),
    currency: "EUR",
  });
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const hoursOf = (sector) => ({ opens: priced[sector]?.opens || "00:00", closes: priced[sector]?.closes || "00:00" });
  const pricing = () => Object.fromEntries(
    db.prepare("SELECT DISTINCT sector FROM spots ORDER BY sector").all().map(({ sector }) => [sector, { ...tariff(sector), ...hoursOf(sector) }]));
  function setPricing(sector, body) {
    const next = {};
    for (const k of ["rate_cents"]) {
      if (!Number.isInteger(body[k]) || body[k] < 0 || body[k] > 100_000) throw new HttpError(400, "Çmimi duhet të jetë mes 0 dhe 1000 €");
      next[k] = body[k];
    }
    for (const k of ["opens", "closes"]) {
      if (!HHMM.test(body[k] || "")) throw new HttpError(400, "Orari duhet të jetë si 08:00");
      next[k] = body[k];
    }
    priced = { ...priced, [sector]: next };
    db.prepare("INSERT INTO settings (key, value) VALUES ('pricing', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(priced));
    hub.broadcast("pricing", pricing());
    return next;
  }
  // Orë e njëjtë hapjeje dhe mbylljeje = hapur 24 orë; mbyllja mund të jetë pas mesnate
  function isOpenAt(sector, ts) {
    const { opens, closes } = hoursOf(sector);
    if (opens === closes) return true;
    const d = new Date(ts), m = d.getHours() * 60 + d.getMinutes();
    const [a, b] = [opens, closes].map((x) => +x.slice(0, 2) * 60 + +x.slice(3));
    return a < b ? m >= a && m < b : m >= a || m < b;
  }
  function priceFor(start, end, sector) {
    return hoursBilled(start, end ?? start) * tariff(sector).rate_cents;
  }
  function hoursBilled(from, to) { return Math.max(1, Math.ceil((to - from) / 3600_000)); }
  // Sa mbetet për t'u paguar tani. Pas pagesës ka EXIT_MS për të dalë; kush
  // rri më gjatë paguan vetëm orët shtesë. Te maketa pagesa e hap barrierën përfundimisht.
  // Koha matet prej rezervimit (ose prej orës së zgjedhur), jo prej hyrjes; kush
  // hyn më herët paguan prej hyrjes. Rezervimet e vjetra pa billed_from: prej hyrjes.
  const billStart = (r) => r.billed_from == null ? r.checked_in_at ?? null : Math.min(r.billed_from, r.checked_in_at ?? Infinity);
  const isRunning = (r, now = Date.now()) => r.status === "active" || (r.status === "reserved" && r.billed_from != null && now >= r.billed_from);
  function reservationDue(r, spot, now = Date.now()) {
    if (!r.amount_cents || r.status === "cancelled") return 0;
    // Nuk erdhi fare: paguhet koha sa u mbajt vendi, deri kur rezervimi skadoi
    if (r.status === "expired") {
      if (r.billed_from == null || r.paid_at != null) return 0;
      return hoursBilled(r.billed_from, r.until ?? r.starts_at + RES_POLICY.NOSHOW_MS) * tariff(spot.sector).rate_cents;
    }
    if (r.status === "reserved" && r.paid_at == null && isRunning(r, now)) return hoursBilled(r.billed_from, now) * tariff(spot.sector).rate_cents;
    const paid = r.paid_at != null ? r.amount_cents : 0;
    if (r.status !== "active") return paid ? 0 : r.amount_cents;
    if (paid && (spot.has_sensor || (r.paid_at >= r.checked_in_at && now - r.paid_at <= EXIT_MS))) return 0;
    return Math.max(0, hoursBilled(billStart(r), now) * tariff(spot.sector).rate_cents - paid);
  }
  // Rezervimi siç i shfaqet njeriut: shuma e çastit dhe a është paguar.
  // r duhet të ketë edhe sector, has_sensor, checked_in_at dhe checked_out_at.
  function billed(r) {
    const now = Date.now(), due = reservationDue(r, r, now), rate = tariff(r.sector).rate_cents;
    // since/running/credit_cents: faqja e numëron vetë kohën dhe shumën, sekondë pas sekonde
    const clock = { since: billStart(r), running: due > 0 && isRunning(r, now), credit_cents: r.paid_at != null ? r.amount_cents || 0 : 0 };
    const estimate = r.status === "cancelled" || (r.status === "reserved" && !clock.running) || (r.status === "expired" && !due);
    if (estimate) return { ...clock, amount_cents: r.amount_cents || 0, paid: isPaid(r), rate_cents: rate,
      hours: r.paid_at != null && r.billed_from != null && r.paid_at >= r.billed_from && rate ? Math.round(r.amount_cents / rate) : null };
    if (r.status === "expired") return { ...clock, amount_cents: due, paid: false, rate_cents: rate, hours: rate ? Math.round(due / rate) : null };
    const until = r.paid_at || r.checked_out_at || now;
    return {
      ...clock,
      amount_cents: due || (isPaid(r) ? r.amount_cents || 0 : 0), paid: due === 0, rate_cents: rate,
      hours: due && r.paid_at && rate ? Math.round(due / rate) : hoursBilled(billStart(r) ?? until, until),
    };
  }
  // ---------- Qëndrimi pa rezervim (parkingjet online) ----------
  // 15 minutat e para falas, pastaj tarifa për orë e parkingut, e rrumbullakuar
  // lart. Maketa, veturat e simuluara dhe rezervimet s'kanë këtë pagesë.
  const GRACE_MS = 15 * 60_000, EXIT_MS = 15 * 60_000;   // EXIT_MS: koha për të dalë pas pagesës
  const activeReservation = db.prepare("SELECT * FROM reservations WHERE spot_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1");
  function sessionFee(session, spot, now = Date.now()) {
    const free = { cents: 0, rate_cents: tariff(spot.sector).rate_cents, free_until: session.started_at + GRACE_MS, covered: false, paid_at: session.paid_at || null };
    if (spot.has_sensor || session.plate === "-" || session.phone === "sim") return { ...free, covered: true };
    // Me rezervim koha matet te fatura e tij (pa 15 minutat falas: vendi u mbajt)
    const r = activeReservation.get(spot.id);
    if (r) return { ...free, covered: true, cents: reservationDue(r, spot, now) };
    if (session.paid_at && now - session.paid_at <= EXIT_MS) return free;
    const used = now - session.started_at;
    const total = used <= GRACE_MS ? 0 : Math.ceil(used / 3600_000) * free.rate_cents;
    return { ...free, cents: Math.max(0, total - (session.paid_at ? session.amount_cents || 0 : 0)) };
  }
  function paySession(spot, session, method) {
    const now = Date.now(), fee = sessionFee(session, spot, now);
    if (fee.cents > 0 && fee.covered) {
      payReservation(activeReservation.get(spot.id).id, method);
    } else if (fee.cents > 0) {
      const before = session.paid_at ? session.amount_cents || 0 : 0;
      db.prepare("UPDATE parking_sessions SET amount_cents = ?, paid_at = ?, pay_method = ? WHERE id = ?").run(before + fee.cents, now, method, session.id);
      hub.broadcast("session_paid", { key: spot.spot_key });
    }
    return { paid_cents: fee.cents, exit_until: now + EXIT_MS };
  }

  // Anulimi: falas para se të nisë koha; pastaj vetëm bashkë me pagesën (method).
  // Të dyja në një transaksion, që të mos mbetet i paguar por i paanuluar.
  function cancelReservation(id, method) {
    const r = db.prepare("SELECT r.*, s.spot_key, s.sector, s.has_sensor FROM reservations r JOIN spots s ON s.id = r.spot_id WHERE r.id = ?").get(id);
    const now = Date.now(), due = isRunning(r, now) ? reservationDue(r, r, now) : 0;
    if (due > 0 && !method) {
      throw new HttpError(402, "Koha e pagesës ka filluar — paguaj që ta anulosh rezervimin",
        { code: "cancel_unpaid", key: r.spot_key, amount_cents: due, since: billStart(r) });
    }
    db.transaction(() => {
      if (due > 0) payReservation(id, method === "ebanking" ? "ebanking" : "card");
      db.prepare("UPDATE reservations SET status = 'cancelled' WHERE id = ?").run(id);
    })();
    hub.broadcast("reservation", { key: r.spot_key, action: "cancelled" });
    freed();
  }

  // "+1 orë": lëviz VETËM orën e planifikuar të daljes (until). Asnjë pagesë dhe
  // asnjë shumë s'preket: paguhet gjithmonë koha reale, në dalje.
  // seen = "until" që pa shoferi. Klikimi i dyfishtë e sjell të njëjtën vlerë
  // dhe s'shton një orë tjetër.
  const EXTEND_MS = 3600_000;
  function extendReservation(id, seen) {
    if (!Number.isSafeInteger(seen)) throw new HttpError(400, 'Fusha "until" duhet të jetë ora e tanishme e daljes');
    expireReservations();
    const done = db.transaction(() => {
      const now = Date.now();
      const r = db.prepare("SELECT r.*, s.spot_key FROM reservations r JOIN spots s ON s.id = r.spot_id WHERE r.id = ?").get(id);
      if (r?.status !== "active") throw new HttpError(409, "Vetëm parkimi aktiv mund të zgjatet", { code: "not_active" });
      if (r.until == null) throw new HttpError(409, "Ky parkim s'ka orar daljeje, prandaj s'ka nevojë të zgjatet", { code: "open_ended" });
      if (r.until !== seen) {
        if (db.prepare("SELECT 1 FROM reservation_extensions WHERE reservation_id = ? AND from_until = ?").get(id, seen)) return { key: r.spot_key, until: r.until, repeated: true };
        throw new HttpError(409, "Ora e daljes ka ndryshuar ndërkohë. Rifresko faqen", { code: "stale", until: r.until });
      }
      if (r.until <= now) throw new HttpError(409, "Koha e planifikuar ka mbaruar, prandaj nuk zgjatet më", { code: "ended" });
      const until = r.until + EXTEND_MS;
      const next = db.prepare(
        `SELECT starts_at FROM reservations WHERE spot_id = ? AND id != ? AND status IN ('reserved','active') AND starts_at < ?
         ORDER BY starts_at LIMIT 1`).get(r.spot_id, id, until);
      if (next) throw new HttpError(409, "Nuk zgjatet dot: vendi është i rezervuar nga dikush tjetër menjëherë pas teje", { code: "extend_conflict", starts_at: next.starts_at });
      db.prepare("INSERT INTO reservation_extensions (reservation_id, from_until, to_until, created_at) VALUES (?, ?, ?, ?)").run(id, r.until, until, now);
      db.prepare("UPDATE reservations SET until = ? WHERE id = ?").run(until, id);
      db.prepare("UPDATE parking_sessions SET planned_until = ? WHERE reservation_id = ? AND ended_at IS NULL").run(until, id);
      return { key: r.spot_key, until, repeated: false };
    }).immediate();
    if (!done.repeated) hub.broadcast("reservation", { key: done.key, action: "extended" });
    return done;
  }

  // E paguar = ka pagesë të regjistruar OSE s'ka shumë për t'u paguar
  // (rezervim falas / rresht i vjetër para faturimit).
  const isPaid = (r) => !r.amount_cents || r.paid_at != null;
  const UNPAID_MSG =
    "Fatura e rezervimit paguhet para daljes — paguaje kur ta përfundosh parkimin që të hapet rampa";
  // Vendi është i rezervuar nga dikush tjetër: skanimi i QR-së NUK e verifikon
  // veturën — shoferi njoftohet të ndërrojë vend (te maketa s'ka LED sinjalizuese).
  const reservedMsg = (key) =>
    `Vendi ${key} është i rezervuar — ndërro vendin e parkimit. ` +
    "Zhvendose veturën te një vend tjetër i lirë dhe skano QR-kodin e atij vendi.";

  // Sa kohë vlen një skanim QR i bërë PARA se sensori ta shohë veturën.
  const SCAN_GRACE_MS = 3 * 60_000;
  // Sensorët ultrasonikë mund të "humbasin" veturën për një çast: nëse i
  // njëjti vend zihet sërish brenda kësaj dritareje, qëndrimi i verifikuar
  // VAZHDON (shoferi s'ka pse ta skanojë QR-në dy herë).
  const GLITCH_MS = 45_000;

  // Klasifikimi sipas README-së: ≤ prag = e zënë, ≤ rrezja max = e lirë, ndryshe e panjohur.
  function classify(cm, sensorOk) {
    if (!sensorOk || cm == null || cm < 0) return "unknown";
    if (cm <= config.occThresholdCm) return "occupied";
    if (cm <= config.maxRangeCm) return "free";
    return "unknown";
  }

  function isVerified(spotId) {
    const open = q.openSession.get(spotId);
    return !!(open && open.verified_at);
  }

  // Zbaton një listë matjesh/gjendjesh nga ura. Kthen ndryshimet reale.
  // Çdo element: { key, cm?, sensor_ok?, status? } — nëse mungon status,
  // ai llogaritet nga distanca.
  const applyReadings = db.transaction((items, { recordReadings = true } = {}) => {
    const changes = [];
    const now = Date.now();
    for (const item of items) {
      const spot = q.spotByKey.get(item.key);
      if (!spot) continue; // validimi i çelësave të panjohur bëhet në rrugë
      const sensorOk = item.sensor_ok !== undefined ? !!item.sensor_ok : item.cm != null;
      const cm = typeof item.cm === "number" ? item.cm : null;
      const status = item.status || classify(cm, sensorOk);

      if (recordReadings && spot.has_sensor) {
        q.insertReading.run(spot.id, cm, status, sensorOk ? 1 : 0);
      }

      const current = q.status.get(spot.id);
      if (current.status === status && current.distance_cm === cm) continue;
      const prevStatus = current.status;
      q.setStatus.run(status, cm, spot.id);
      syncSession(spot, prevStatus, status, now);
      changes.push({
        key: spot.spot_key,
        status,
        cm,
        prev: prevStatus,
        verified: status === "occupied" ? isVerified(spot.id) : false,
      });
    }
    return changes;
  });

  // Hap qëndrim kur vendi zihet; e mbyll kur lirohet. "unknown" nuk e mbyll
  // (humbja e sinjalit nuk do të thotë se vetura iku). Rezervimi përkatës
  // kalon reserved → active (check-in real) dhe active → completed (check-out
  // real) — kohët REALE regjistrohen në checked_in_at / checked_out_at.
  // Pa rezervim: nëse vendi u skanua me QR pak më parë, qëndrimi lidhet me
  // atë shofer dhe shënohet i VERIFIKUAR.
  //
  // MAKETA FIZIKE (vende me sensor): sensori e sheh veturën, por s'e di KUSH
  // parkoi. Prandaj te një vend i rezervuar qëndrimi NUK i atribuohet vetë
  // rezervuesit: rezervimi aktivizohet vetëm kur rezervuesi e skanon QR-kodin
  // e vendit (para ose pas parkimit). Kushdo tjetër që parkon aty mbetet i
  // paverifikuar dhe skanimi i tij refuzohet ("ndërro vendin") — registerScan.
  function syncSession(spot, prevStatus, status, now) {
    const open = q.openSession.get(spot.id);
    if (status === "occupied" && !open) {
      const r = q.currentReservation.get(spot.id, now, now);
      const scan = q.pendingScan.get(spot.id, now - SCAN_GRACE_MS);
      if (r && spot.has_sensor) {
        if (scan && ownsReservation(r, { visitorId: scan.visitor_id, plate: scan.plate })) {
          // Rezervuesi e skanoi QR-në pak para se sensori ta shohë veturën
          const info = q.startSession.run(
            spot.id, r.visitor_name, r.plate, now, r.hold ? null : r.until, r.phone, r.visitor_id, isPaid(r) ? now : null
          );
          q.attachScan.run(info.lastInsertRowid, scan.id);
          q.linkReservation.run(r.id, info.lastInsertRowid);
          if (r.status === "reserved") q.activateReservation.run(now, r.id);
          return;
        }
        // E njëjta veturë e verifikuar pas një "humbjeje" të çastit të sensorit.
        // Vlen vetëm kur rezervimi kishte nisur ndërsa ajo veturë ishte ende
        // aty; një veturë që vjen PAS rezervimit s'e trashëgon verifikimin.
        const same = q.recentVerified.get(spot.id, now - GLITCH_MS);
        if (same && r.starts_at <= same.ended_at) {
          q.startSession.run(spot.id, same.visitor_name, same.plate, now, null, same.phone, same.visitor_id, now);
          return;
        }
        // Dikush parkoi në vendin e rezervuar pa u identifikuar → i paverifikuar
        q.startSession.run(spot.id, "Vizitor", "-", now, null, null, null, null);
        return;
      }
      if (r) {
        // Parkingjet ONLINE: vendi zihet vetëm nga aplikacioni (rezervuesi ose
        // admini), prandaj qëndrimi merr të dhënat e rezervimit.
        // Rezervim i PAGUAR → i verifikuar; i PAPAGUAR → i paverifikuar.
        const info = q.startSession.run(spot.id, r.visitor_name, r.plate, now, r.hold ? null : r.until, r.phone, r.visitor_id, isPaid(r) ? now : null);
        q.linkReservation.run(r.id, info.lastInsertRowid);
        if (r.status === "reserved") q.activateReservation.run(now, r.id);
        return;
      }
      if (scan) {
        const info = q.startSession.run(
          spot.id, scan.v_name || "Vizitor", scan.plate, now, null, scan.v_phone || null, scan.visitor_id, now
        );
        q.attachScan.run(info.lastInsertRowid, scan.id);
        return;
      }
      const prev = spot.has_sensor ? q.recentVerified.get(spot.id, now - GLITCH_MS) : null;
      if (prev) {
        q.startSession.run(spot.id, prev.visitor_name, prev.plate, now, null, prev.phone, prev.visitor_id, now);
        return;
      }
      q.startSession.run(spot.id, "Vizitor", "-", now, null, null, null, null);
    } else if (open && status === "free") {
      // Vetura iku pa paguar qëndrimin: shuma mbetet e shënuar si e papaguar
      const fee = sessionFee(open, spot, now);
      if (fee.cents > 0 && !fee.covered && !open.paid_at) db.prepare("UPDATE parking_sessions SET amount_cents = ? WHERE id = ?").run(fee.cents, open.id);
      const r = activeReservation.get(spot.id);       // edhe fatura ngrihet te koha reale
      if (r && r.paid_at == null) db.prepare("UPDATE reservations SET amount_cents = ? WHERE id = ?").run(reservationDue(r, spot, now), r.id);
      q.endSession.run(now, open.id);
      q.completeReservation.run(now, spot.id);
    }
  }

  function expireReservations(now = Date.now()) {
    const n = q.expireReservations.run(now, RES_POLICY.NOSHOW_MS, now).changes;
    if (n) freed();
    return n;
  }
  // Kur lirohet diçka (dalje, anulim, skadim), lista e pritjes e merr vendin
  // MENJËHERË, para se kërkesa tjetër ta kapë (services/waitlist.js)
  const freeListeners = [];
  const onFree = (fn) => freeListeners.push(fn);
  const freed = () => { for (const fn of freeListeners) fn(); };

  // "Parkova këtu": skanimi i QR-së së vendit (ose butoni në hartën 3D).
  //   who = { plate, name?, phone?, visitorId? }
  // - Vend me SENSOR (Parking 1): sensori vendos nëse vendi është i zënë;
  //   skanimi vetëm e lidh qëndrimin me shoferin dhe e VERIFIKON (barriera e
  //   daljes hapet vetëm për vende të verifikuara). Nëse sensori s'e ka parë
  //   ende veturën, skanimi mbetet "në pritje" për SCAN_GRACE_MS.
  //   Vend i REZERVUAR te maketa:
  //     · rezervuesi (e njëjta llogari ose targë) → rezervimi aktivizohet dhe
  //       qëndrimi verifikohet (faturë e paguar) ose mbetet në pritje të pagesës (402);
  //     · kushdo tjetër → 409 { code: "spot_reserved" }: «vendi është i
  //       rezervuar — ndërro vendin e parkimit». Asgjë nuk regjistrohet.
  // - Vend ONLINE (Parking 2–4): s'ka sensor — vetë skanimi E ZË vendin.
  // Kthen { key, state: "parked" | "pending", moved_from: [çelësa], reservation }.
  function registerScan(spot, who) {
    const now = Date.now();
    const name = (who.name || "").trim() || "Vizitor";
    const visitorId = who.visitorId ?? null;
    const sameDriver = (s) =>
      (visitorId != null && s.visitor_id === visitorId) || s.plate === who.plate;

    const toFree = [];
    let state = "parked";
    let refusal = null;    // "reserved" | "unpaid" — hidhet PAS transaksionit
    let activated = false; // skanimi e aktivizoi rezervimin e këtij shoferi

    db.transaction(() => {
      const open = q.openSession.get(spot.id);

      if (spot.has_sensor) {
        const r = q.currentReservation.get(spot.id, now, now);
        const mine = ownsReservation(r, { visitorId, plate: who.plate });
        // Vetura që ishte parkuar e verifikuar PARA se të niste rezervimi i
        // dikujt tjetër nuk ngatërrohet me "ndërhyrës" kur e rihap QR-në.
        const already = !!(open && open.verified_at && open.plate !== "-" && sameDriver(open));

        if (r && !mine && !already) { refusal = "reserved"; return; }
        if (open && open.verified_at && open.plate !== "-" && !sameDriver(open)) {
          throw new HttpError(409, "Ky vend është regjistruar tashmë nga një veturë tjetër");
        }

        if (r && mine) {
          const paid = isPaid(r);
          if (open) {
            // Vetura është në vend → qëndrimi lidhet me rezervuesin dhe rezervimi
            // bëhet aktiv. Verifikohet vetëm kur fatura është e paguar.
            q.insertScan.run(spot.id, who.plate, visitorId, open.id, now);
            q.claimSession.run(name, who.plate, who.phone || null, visitorId, paid ? now : null, open.id);
            q.linkReservation.run(r.id, open.id);
            if (r.status === "reserved") { q.activateReservation.run(now, r.id); activated = true; }
            if (!paid) refusal = "unpaid";
          } else if (!paid) {
            refusal = "unpaid"; // pa pagesë skanimi s'mbahet "në pritje"
          } else {
            q.insertScan.run(spot.id, who.plate, visitorId, null, now);
            state = "pending";
          }
          return;
        }

        // Pa rezervim që e mban vendin tani. (Rast kufitar: rezervim aktiv i
        // papaguar të cilit i ka kaluar orari — skanimi s'e zëvendëson pagesën.)
        if (q.dueReservation.get(spot.id, now, now)) throw new HttpError(402, UNPAID_MSG);
        q.insertScan.run(spot.id, who.plate, visitorId, open ? open.id : null, now);
        if (open) q.claimSession.run(name, who.plate, who.phone || null, visitorId, now, open.id);
        else state = "pending";
        return;
      }

      // --- vend online ---
      if (open && open.plate !== "-" && !sameDriver(open)) {
        throw new HttpError(409, "Vendi është i zënë nga një veturë tjetër");
      }
      if (!open) {
        const r = q.currentReservation.get(spot.id, now, now);
        const mine = ownsReservation(r, { visitorId, plate: who.plate });
        if (r && !mine) {
          throw new HttpError(409, "Vendi është i rezervuar nga dikush tjetër — zgjidh një vend tjetër", {
            code: "spot_reserved", key: spot.spot_key,
          });
        }
      }
      // Një veturë s'mund të jetë në dy vende online njëkohësisht → "u zhvendos"
      for (const other of q.otherOnlineSessions.all(spot.id, visitorId, visitorId, who.plate)) {
        // Zhvendosja s'është rrugë për të ikur pa paguar: vendi i vjetër lirohet vetëm i paguar
        const from = db.prepare("SELECT * FROM spots WHERE spot_key = ?").get(other.spot_key);
        const fee = sessionFee(q.openSession.get(from.id), from, now);
        if (fee.cents > 0) {
          throw new HttpError(402, `Paguaj parkimin te ${other.spot_key} para se ta ndërrosh vendin`,
            { code: "session_unpaid", key: other.spot_key, amount_cents: fee.cents });
        }
        toFree.push(other.spot_key);
      }
      q.insertScan.run(spot.id, who.plate, visitorId, open ? open.id : null, now);
      if (open) q.claimSession.run(name, who.plate, who.phone || null, visitorId, now, open.id);
    })();

    if (refusal === "reserved") {
      // Ura e Arduino-s e merr "qr_denied" dhe e shfaq në LCD ("P3 I REZERVUAR /
      // Ndërro vendin!"); refuzimi ruhet te ngjarjet që ta shohë edhe admini.
      noteRefusedScan(spot, who.plate);
      throw reservedError(spot, now);
    }
    if (activated) hub.broadcast("reservation", { key: spot.spot_key, action: "activated" });
    if (refusal === "unpaid") {
      if (activated) hub.broadcast("stats", stats(), "global");
      throw new HttpError(402, UNPAID_MSG, { code: "unpaid", key: spot.spot_key });
    }

    if (toFree.length) {
      ingest(toFree.map((key) => ({ key, status: "free" })), { recordReadings: false });
    }
    if (!spot.has_sensor) {
      if (!q.openSession.get(spot.id)) {
        // Zënia kalon nëpër logjikën qendrore: hapet qëndrimi (nga rezervimi im
        // ose nga skanimi në pritje i sapo-regjistruar) dhe njoftohen klientët.
        ingest([{ key: spot.spot_key, status: "occupied" }], { recordReadings: false });
      }
      let session = q.openSession.get(spot.id);
      if (!session) {
        // Vendi rezultonte "i zënë" pa qëndrim të hapur — krijoje tani.
        q.startSession.run(spot.id, name, who.plate, now, null, who.phone || null, visitorId, now);
        session = q.openSession.get(spot.id);
      }
      // Qëndrimi mban të dhënat e shoferit që skanoi (edhe kur u hap nga një
      // rezervim me targë tjetër) dhe asnjë skanim s'mbetet "në pritje".
      q.claimSession.run(name, who.plate, who.phone || null, visitorId, now, session.id);
      q.attachSpotScans.run(session.id, spot.id);
    }
    if (spot.has_sensor && state === "parked") {
      // Vendi u verifikua → hartat e shfaqin menjëherë "QR ✓"
      const st = q.status.get(spot.id);
      hub.broadcast("spot_update",
        { key: spot.spot_key, status: st.status, cm: st.distance_cm, prev: st.status, verified: isVerified(spot.id) },
        spot.spot_key);
    }
    hub.broadcast("qr_scan", { key: spot.spot_key, state });
    hub.broadcast("stats", stats(), "global");
    return { key: spot.spot_key, state, moved_from: toFree, reservation: activated ? "activated" : null };
  }

  // Përgjigjja «vendi është i rezervuar»: aplikacioni e njeh nga "code" dhe i
  // tregon shoferit vendet e lira (jo të rezervuara) të të njëjtit parking.
  const reservedError = (spot, now) =>
    new HttpError(409, reservedMsg(spot.spot_key), {
      code: "spot_reserved",
      key: spot.spot_key,
      free: q.freeUnreserved.all(spot.sector, now, now).map((x) => x.spot_key),
    });

  // Skanim nga një telefon që s'e njeh ende shoferin (pa llogari, pa targë).
  // Parkimi s'mund të ruhet pa targë, por kur vendin e maketës e mban një
  // rezervim përgjigjja nuk varet nga targa: shoferi njoftohet MENJËHERË, sapo
  // hapet QR-ja, të ndërrojë vend (dhe LCD-ja e maketës e shfaq të njëjtën gjë).
  // Kur vendi s'është i rezervuar nuk bën asgjë — rruga kërkon targën si zakonisht.
  function refuseAnonymousScan(spot) {
    if (!spot.has_sensor) return;
    const now = Date.now();
    if (!q.currentReservation.get(spot.id, now, now)) return;
    noteRefusedScan(spot, "");
    throw reservedError(spot, now);
  }

  // Skanim i refuzuar te një vend i rezervuar nga dikush tjetër: njoftohen
  // klientët (ura → LCD) dhe ruhet një rresht te ngjarjet e portës. I njëjti
  // refuzim (vend + targë) brenda 20 s nuk regjistrohet dy herë.
  const refusedRecently = new Map();
  function noteRefusedScan(spot, plate) {
    const sig = `${spot.spot_key}|${plate}`;
    const now = Date.now();
    hub.broadcast("qr_denied", { key: spot.spot_key, reason: "reserved" });
    if (now - (refusedRecently.get(sig) || 0) < 20_000) return;
    refusedRecently.set(sig, now);
    if (refusedRecently.size > 200) refusedRecently.clear();
    // Targa NUK ruhet te ngjarja: lista e ngjarjeve lexohet publikisht.
    const details = `${spot.spot_key} · vend i rezervuar — skanim i refuzuar`;
    const info = q.insertGateEvent.run("denied", null, details, "server");
    hub.broadcast("gate_event", {
      id: info.lastInsertRowid, type: "denied", plate: null, details, source: "server", reason: "reserved",
    });
  }

  // Sektori A (prototipi fizik): kur Arduino hesht më gjatë se pragu,
  // vendet me sensor shënohen "unknown" (OFFLINE) — kurrë nuk shpiken matje.
  // Prek VETËM vendet me sensor; sektorët online B/C/D nuk bëhen kurrë offline.
  function sweepOfflineSensors(thresholdS) {
    const stale = db
      .prepare(
        `SELECT s.spot_key FROM spots s JOIN spot_status st ON st.spot_id = s.id
         WHERE s.has_sensor = 1 AND st.status != 'unknown'
           AND COALESCE(
                 (SELECT MAX(created_at) FROM sensor_readings r WHERE r.spot_id = s.id),
                 '1970-01-01'
               ) < datetime('now', ?)`
      )
      .all(`-${Math.round(thresholdS)} seconds`);
    if (!stale.length) return [];
    return ingest(stale.map((r) => ({ key: r.spot_key, sensor_ok: false })));
  }

  // Statistikat për një sektor ose për gjithë parkingun.
  function stats(sector) {
    const where = sector ? "WHERE s.sector = ?" : "";
    const rows = db
      .prepare(
        `SELECT st.status, COUNT(*) AS n FROM spots s
         JOIN spot_status st ON st.spot_id = s.id ${where} GROUP BY st.status`
      )
      .all(...(sector ? [sector] : []));
    const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    const total = (by.free || 0) + (by.occupied || 0) + (by.unknown || 0);
    const now = Date.now();
    const reserved = db
      .prepare(
        `SELECT COUNT(*) AS n FROM reservations r JOIN spots s ON s.id = r.spot_id
         WHERE r.status = 'reserved' AND r.starts_at <= ?
           AND (r.until IS NULL OR r.until > ?) ${sector ? "AND s.sector = ?" : ""}`
      )
      .get(now, now, ...(sector ? [sector] : [])).n;
    const known = (by.free || 0) + (by.occupied || 0);
    return {
      sector: sector || "all",
      total,
      free: by.free || 0,
      occupied: by.occupied || 0,
      unknown: by.unknown || 0,
      reserved,
      occupancy_pct: known ? Math.round(((by.occupied || 0) / known) * 100) : 0,
    };
  }

  // Fotografia e plotë e gjendjes në formatin që pret frontend-i ekzistues.
  // "verified" = vetura në atë vend e ka skanuar QR-në (ura e Arduino-s e
  // përdor për të autorizuar daljen te barriera).
  // "due" (vetëm kur është true) = rezervuesi është në vend, por fatura e
  // rezervimit s'është paguar ende — barriera e daljes pret pagesën.
  function stateSnapshot() {
    expireReservations();
    const spots = {};
    for (const row of db
      .prepare(
        `SELECT s.spot_key, st.status, st.distance_cm,
                (SELECT p.verified_at FROM parking_sessions p
                  WHERE p.spot_id = s.id AND p.ended_at IS NULL LIMIT 1) AS verified_at,
                (SELECT 1 FROM reservations r
                  WHERE r.spot_id = s.id AND r.status = 'active'
                    AND COALESCE(r.amount_cents, 0) > 0 AND r.paid_at IS NULL LIMIT 1) AS due
         FROM spots s JOIN spot_status st ON st.spot_id = s.id`
      )
      .all()) {
      const spot = {
        status: row.status,
        cm: row.distance_cm,
        verified: row.status === "occupied" && !!row.verified_at,
      };
      if (row.due && row.status === "occupied") spot.due = true;
      spots[row.spot_key] = spot;
    }
    // Vetëm rezervimet NË PRITJE (reserved) — përfshirë të ardhshmet, që
    // frontend-i të shfaqë "rezervimet e mia"; harta i trajton si "rezervuar"
    // vetëm ato me starts_at <= tani.
    const res = db
      .prepare(
        `SELECT s.spot_key AS key, r.visitor_name AS name, r.plate,
                r.starts_at AS start, r.until AS end, r.status,
                CASE WHEN COALESCE(r.amount_cents, 0) = 0 OR r.paid_at IS NOT NULL THEN 1 ELSE 0 END AS paid
         FROM reservations r JOIN spots s ON s.id = r.spot_id
         WHERE r.status = 'reserved' AND (r.until IS NULL OR r.until > ?)`
      )
      .all(Date.now())
      .map((r) => ({ ...r, paid: !!r.paid }));
    // TË GJITHA qëndrimet aktive (një parking i madh ka qindra vetura
    // njëkohësisht — asnjëra s'duhet të mungojë te paneli i adminit) dhe 100
    // të mbyllurat e fundit për historikun; më të rejat të parat.
    const sessionSql = (where) =>
      `SELECT p.id, s.spot_key AS key, p.visitor_name AS name, p.plate, p.started_at AS start,
              p.planned_until AS until, p.ended_at AS end,
              CASE WHEN p.verified_at IS NULL THEN 0 ELSE 1 END AS verified
       FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
       WHERE ${where} ORDER BY p.id DESC`;
    const sessions = [
      ...db.prepare(sessionSql("p.ended_at IS NULL")).all(),
      ...db.prepare(`${sessionSql("p.ended_at IS NOT NULL")} LIMIT 100`).all(),
    ]
      .sort((a, b) => b.id - a.id)
      .map(({ id, ...session }) => session);
    return { spots, res, sessions };
  }

  // Pagesa e faturës së rezervimit (online me QR, ose kesh te admini).
  // Idempotente. Nëse vetura është tashmë në vend (rezervim aktiv i
  // paverifikuar), pagesa e VERIFIKON qëndrimin — barriera e daljes hapet.
  function payReservation(id, method) {
    const now = Date.now();
    let verified = false;
    let justPaid = false;
    const row = db.transaction(() => {
      const r = db
        .prepare(
          `SELECT r.*, s.spot_key, s.sector, s.has_sensor FROM reservations r
           JOIN spots s ON s.id = r.spot_id WHERE r.id = ?`
        )
        .get(id);
      if (!r) throw new HttpError(404, "Rezervimi nuk u gjet");
      const due = reservationDue(r, r, now);
      if (isPaid(r) && !due) return r;
      if (r.status === "cancelled" || (r.status === "expired" && !due)) {
        throw new HttpError(409, `Rezervimi është "${r.status}" — s'ka faturë për të paguar`);
      }
      const amount = (r.paid_at != null ? r.amount_cents : 0) + due;
      db.prepare("UPDATE reservations SET amount_cents = ?, paid_at = ?, pay_method = ? WHERE id = ?").run(amount, now, method, id);
      justPaid = true;
      if (r.status === "active") {
        const open = q.openSession.get(r.spot_id);
        if (open) verified = q.verifySession.run(now, open.id).changes > 0;
      }
      return { ...r, paid_at: now, pay_method: method };
    })();
    if (justPaid) {
      hub.broadcast("reservation", { key: row.spot_key, action: "paid" });
      if (verified) {
        const st = q.status.get(row.spot_id);
        hub.broadcast("spot_update",
          { key: row.spot_key, status: st.status, cm: st.distance_cm, prev: st.status, verified: true }, row.spot_key);
      }
    }
    return row;
  }

  // Maketa ka DY barriera (hyrje + dalje). Databaza mban gjendjen e
  // përmbledhur (e hapur kur cilado është hapur); gjendja për secilën mbahet
  // këtu në memorie — pas rinisjes së serverit ura e Arduino-s e raporton sërish.
  const gates = { in: "closed", out: "closed" };
  function combine() {
    if (gates.in === "open" || gates.out === "open") return "open";
    if (gates.in === "error" || gates.out === "error") return "error";
    return "closed";
  }
  // gate: "in" | "out" | null (të dyja). Kthen { status, gates, changed }.
  function setGate(gate, status) {
    const before = `${gates.in}|${gates.out}`;
    if (gate === "in" || gate === "out") gates[gate] = status;
    else gates.in = gates.out = status;
    return { status: combine(), gates: { ...gates }, changed: before !== `${gates.in}|${gates.out}` };
  }
  const gateState = () => ({ status: combine(), gates: { ...gates } });
  // Pas rinisjes së serverit memoria është bosh: mos trego "të mbyllura"
  // kur databaza thotë se barriera kishte mbetur e hapur.
  const storedGate = db.prepare("SELECT status, updated_at FROM barrier_state WHERE id = 1");
  function barrierState() {
    const row = storedGate.get();
    const lost = row.status === "open" && gates.in !== "open" && gates.out !== "open";
    return { ...row, gates: lost ? { in: "open", out: "open" } : { ...gates } };
  }

  // Dëgjuesit e brendshëm të ndryshimeve (services/intelligence.js)
  const listeners = [];
  const onChanges = (fn) => listeners.push(fn);

  // Zbaton matjet dhe njofton klientët SSE vetëm për ndryshimet reale.
  function ingest(items, opts) {
    const changes = applyReadings(items, opts);
    for (const c of changes) {
      hub.broadcast("spot_update", c, c.key);
    }
    if (changes.length) {
      hub.broadcast("stats", stats(), "global");
      for (const fn of listeners) fn(changes);
      freed();
    }
    return changes;
  }

  return {
    classify, ingest, applyReadings, expireReservations, sweepOfflineSensors,
    stats, stateSnapshot, registerScan, refuseAnonymousScan, cancelReservation, extendReservation, setGate, gateState, barrierState,
    tariff, priceFor, billed, reservationDue, pricing, setPricing, isOpenAt, sessionFee, paySession, onChanges, onFree, isPaid, payReservation, UNPAID_MSG,
  };
}

module.exports = { createParkingService };
