"use strict";

// Simulimi i trafikut për parkingjet ONLINE (Parking 2, 3 dhe 4).
//
// Një parking i madh bosh nuk tregon asgjë: me simulim, vendet zihen dhe
// lirohen vetë — si në një parking real, ku vendi i lirë duhet kërkuar.
// Ndizet dhe fiket nga paneli i adminit (Vendet e parkimit) ose me
// SIMULATE_TRAFFIC=<përqindja> në environment. Si parazgjedhje është i FIKUR.
//
// Rregullat, që simulimi të mos prekë KURRË të dhëna reale:
//   · vetëm vende PA sensor — maketa fizike (Parking 1) nuk preket kurrë;
//   · zihen vetëm vende të lira që s'i mban asnjë rezervim (as i ardhshëm);
//   · lirohen vetëm veturat që i ka parkuar vetë simulimi. Qëndrimet e tyre
//     kanë phone = "sim" (një telefon i vërtetë përmban vetëm shifra), prandaj
//     njihen edhe pas rinisjes së serverit;
//   · targat e simuluara nisin me 08- ose 09- (kode rajoni që s'ekzistojnë),
//     që të mos përputhen kurrë me targën e një shoferi të vërtetë.
// Veturat hyjnë dhe dalin përmes shërbimit të parkimit (registerScan / ingest),
// pra nëpër të njëjtën logjikë si shoferët: hartat dhe paneli njoftohen njësoj.

const { ParkGeo } = require("../../../frontend/shared/js/lots.js");

const SIM_TAG = "sim";
const SIM_NAME = "Simulim";
const LETTERS = "ABCDEFGHJKLMNPRSTUVZ";
const MIN_PCT = 10;
const MAX_PCT = 95;
const DEFAULT_PCT = 72;
const HISTORY_MS = 3600_000; // qëndrimet e mbyllura të simulimit mbahen një orë

const clampPct = (v) => Math.min(MAX_PCT, Math.max(MIN_PCT, Math.round(Number(v))));

function createSimulator(db, parking, { tickMs = 5000, random = Math.random } = {}) {
  const q = {
    candidates: db.prepare(
      `SELECT s.spot_key FROM spots s JOIN spot_status st ON st.spot_id = s.id
       WHERE s.has_sensor = 0 AND st.status = 'free'
         AND NOT EXISTS (SELECT 1 FROM spot_features f WHERE f.spot_id = s.id AND (f.kind = 'accessible' OR s.id % 2 = 0))
         AND NOT EXISTS (
           SELECT 1 FROM reservations r
           WHERE r.spot_id = s.id AND r.status IN ('reserved','active')
             AND (r.until IS NULL OR r.until > ?))`
    ),
    simulated: db.prepare(
      `SELECT s.spot_key FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
       WHERE p.ended_at IS NULL AND p.phone = ? AND s.has_sensor = 0`
    ),
    online: db.prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(st.status = 'occupied'), 0) AS occupied
       FROM spots s JOIN spot_status st ON st.spot_id = s.id WHERE s.has_sensor = 0`
    ),
    spot: db.prepare("SELECT * FROM spots WHERE spot_key = ?"),
    plateBusy: db.prepare("SELECT 1 FROM parking_sessions WHERE ended_at IS NULL AND plate = ? LIMIT 1"),
    pruneScans: db.prepare(
      `DELETE FROM qr_scans WHERE session_id IN
         (SELECT id FROM parking_sessions WHERE phone = ? AND ended_at IS NOT NULL AND ended_at < ?)`
    ),
    pruneSessions: db.prepare(
      "DELETE FROM parking_sessions WHERE phone = ? AND ended_at IS NOT NULL AND ended_at < ?"
    ),
    getSetting: db.prepare("SELECT value FROM settings WHERE key = 'simulator'"),
    setSetting: db.prepare(
      "INSERT INTO settings (key, value) VALUES ('simulator', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ),
  };

  let timer = null;
  let target = DEFAULT_PCT / 100;

  // Largësia e vendit nga hyrja (rruga e veturës) — llogaritet një herë
  const dist = new Map();
  function distOf(key) {
    if (!dist.has(key)) {
      let d = 1e6; // vend jashtë planimetrisë: zgjidhet i fundit
      try {
        const lot = ParkGeo.lotOf(key);
        if (lot && ParkGeo.numOf(key) <= ParkGeo.total(lot)) d = ParkGeo.routeLength(ParkGeo.driveRoute(key));
      } catch { /* mbetet larg */ }
      dist.set(key, d);
    }
    return dist.get(key);
  }

  const letter = () => LETTERS[Math.floor(random() * LETTERS.length)];
  function newPlate() {
    for (let i = 0; i < 25; i++) {
      const plate = `0${8 + Math.floor(random() * 2)}-${String(Math.floor(random() * 1000)).padStart(3, "0")}-${letter()}${letter()}`;
      if (!q.plateBusy.get(plate)) return plate;
    }
    return null;
  }

  // Zë `count` vende të lira. Vendet afër hyrjes kanë më shumë gjasa të
  // zgjidhen — si në realitet, ku skajet e largëta mbushen të fundit.
  function park(count) {
    if (!(count > 0)) return 0;
    const free = q.candidates.all(Date.now()).map((r) => r.spot_key).sort((a, b) => distOf(a) - distOf(b));
    let done = 0;
    while (done < count && free.length) {
      const key = free.splice(Math.floor(Math.pow(random(), 1.7) * free.length), 1)[0];
      const plate = newPlate();
      if (!plate) break;
      try {
        parking.registerScan(q.spot.get(key), { plate, name: SIM_NAME, phone: SIM_TAG });
        done++;
      } catch { /* vendin e mori ndërkohë një shofer i vërtetë — kalohet */ }
    }
    return done;
  }

  // Largon `count` vetura të simuluara (të zgjedhura rastësisht).
  function leave(count) {
    if (!(count > 0)) return 0;
    const cars = q.simulated.all(SIM_TAG).map((r) => r.spot_key);
    const keys = [];
    while (keys.length < count && cars.length) {
      keys.push(cars.splice(Math.floor(random() * cars.length), 1)[0]);
    }
    if (keys.length) parking.ingest(keys.map((key) => ({ key, status: "free" })), { recordReadings: false });
    return keys.length;
  }

  function prune(before = Date.now() - HISTORY_MS) {
    q.pruneScans.run(SIM_TAG, before);
    q.pruneSessions.run(SIM_TAG, before);
  }

  // Një hap: mbërritje dhe largime të rastësishme rreth zënies së synuar.
  // Veturat e shoferëve të vërtetë numërohen te zënia, por nuk preken.
  function tick() {
    const o = q.online.get();
    if (!o.total) return { parked: 0, left: 0 };
    const gap = target - o.occupied / o.total; // > 0: duhen më shumë vetura
    const some = () => 1 + (random() < 0.3 ? 1 : 0);
    const depart = random() < 0.55 - gap * 4 ? some() : 0;
    const arrive = random() < 0.55 + gap * 4 ? some() : 0;
    const left = leave(depart);
    const parked = park(arrive);
    prune();
    return { parked, left };
  }

  function status() {
    const o = q.online.get();
    return {
      running: !!timer,
      target_pct: Math.round(target * 100),
      simulated: q.simulated.all(SIM_TAG).length,
      online: { total: o.total, occupied: o.occupied, free: o.total - o.occupied },
      occupancy_pct: o.total ? Math.round((o.occupied / o.total) * 100) : 0,
    };
  }

  const save = () => q.setSetting.run(JSON.stringify({ running: !!timer, target_pct: Math.round(target * 100) }));

  // Nis (ose rregullon) simulimin: parkingjet mbushen menjëherë deri te zënia
  // e synuar, pastaj veturat vijnë e shkojnë vetë çdo disa sekonda.
  function start({ targetPct, persist = true } = {}) {
    if (targetPct != null && Number.isFinite(Number(targetPct))) target = clampPct(targetPct) / 100;
    const o = q.online.get();
    const want = Math.round(target * o.total) - o.occupied;
    if (want > 0) park(want);
    else if (want < 0) leave(-want);
    if (!timer) {
      timer = setInterval(() => {
        try { tick(); } catch (e) { console.error("Simulimi i trafikut:", e.message); }
      }, tickMs);
      timer.unref?.();
    }
    if (persist) save();
    return status();
  }

  // Ndalon lëvizjen; veturat e simuluara mbeten të parkuara.
  function stop({ persist = true } = {}) {
    if (timer) clearInterval(timer);
    timer = null;
    if (persist) save();
    return status();
  }

  // Ndalon simulimin dhe largon të gjitha veturat e tij (edhe nga historiku).
  function clear() {
    stop();
    leave(Infinity);
    prune(Date.now() + 1);
    return status();
  }

  // Në nisjen e serverit: vazhdon siç e la admini; pa cilësim të ruajtur vlen
  // SIMULATE_TRAFFIC (p.sh. "70" — i dobishëm në cloud, ku databaza rikrijohet).
  function restore(envValue) {
    let saved = null;
    try { saved = JSON.parse(q.getSetting.get()?.value || "null"); } catch { /* cilësim i dëmtuar */ }
    if (saved && Number.isFinite(saved.target_pct)) target = clampPct(saved.target_pct) / 100;
    if (saved) return saved.running ? start({ persist: false }) : status();
    const raw = String(envValue ?? "").trim().toLowerCase();
    if (!raw || ["0", "off", "false", "no"].includes(raw)) return status();
    const pct = parseFloat(raw);
    return start({ targetPct: Number.isFinite(pct) && pct > 1 ? pct : DEFAULT_PCT, persist: false });
  }

  return { start, stop, clear, tick, status, restore, MIN_PCT, MAX_PCT };
}

module.exports = { createSimulator, SIM_TAG, SIM_NAME };
