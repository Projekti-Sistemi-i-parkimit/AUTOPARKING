"use strict";

// Inteligjenca e parkimit — rregulla dhe statistikë e shpjegueshme, pa "AI" të
// jashtme. Çdo rezultat kthen edhe PSE-në: faktorët e rekomandimit, metodën dhe
// gabimin e matur të parashikimit. Testet: tests/intelligence.test.js
//
//   rekomandimi    pikë 0–100 nga katër faktorë të matshëm
//   parashikimi    profili sipas orës (ditë pune / fundjavë) + devijimi i tanishëm
//   alarmet        nga gjendja reale e sensorëve, kapacitetit, faturave, serverit
//   analitika      të ardhura, trafik, nxehtësi — reale dhe të simuluara VEÇ
//
// Veturat e simuluara (phone = "sim") numërohen gjithmonë ndaras.

const fs = require("fs");
const { LOTS, ParkGeo } = require("../../../frontend/shared/js/lots.js");
const { HttpError } = require("../middleware/errors");

const HOUR = 3600_000, DAY = 24 * HOUR;
const SAMPLE_MS = 5 * 60_000;
const KEEP_MS = 90 * DAY;
const MIN_DAYS = 3;            // ditë të ndryshme para se të parashikohet
const FULL_PCT = 90;           // paralajmërimi i kapacitetit
const hourOf = (ts) => Math.floor(ts / HOUR) * HOUR;
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const isWeekend = (ts) => [0, 6].includes(new Date(ts).getDay());
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

function createIntelligence(db, parking, hub, config = {}) {
  const spots = db.prepare("SELECT id, spot_key, sector, has_sensor FROM spots").all();
  const byKey = new Map(spots.map((s) => [s.spot_key, s]));
  const walk = new Map();
  const walkOf = (key) => {
    if (!walk.has(key)) walk.set(key, Math.round(ParkGeo.routeLength(ParkGeo.route(key))));
    return walk.get(key);
  };
  seedFeatures();

  /* ---------- Vendet e posaçme ---------- */
  // Hera e parë: vendet më afër hyrjes (ose ashensorit) në çdo parking online.
  function seedFeatures() {
    if (db.prepare("SELECT 1 FROM settings WHERE key = 'features_seeded'").get()) return;
    const add = db.prepare("INSERT OR IGNORE INTO spot_features (spot_id, kind) VALUES (?, ?)");
    db.transaction(() => {
      for (const lot of Object.values(LOTS).filter((l) => l.online)) {
        const n = Math.max(2, Math.round(ParkGeo.total(lot) * 0.03));
        const near = ParkGeo.keys(lot.id, 0).sort((a, b) => walkOf(a) - walkOf(b));
        near.slice(0, n).forEach((k) => byKey.has(k) && add.run(byKey.get(k).id, "accessible"));
        near.slice(n, n * 2).forEach((k) => byKey.has(k) && add.run(byKey.get(k).id, "ev"));
      }
      db.prepare("INSERT INTO settings (key, value) VALUES ('features_seeded', '1')").run();
    })();
  }
  const features = () => Object.fromEntries(
    db.prepare("SELECT s.spot_key AS k, f.kind FROM spot_features f JOIN spots s ON s.id = f.spot_id").all().map((r) => [r.k, r.kind]));
  function setFeature(key, kind) {
    const spot = byKey.get(key);
    if (!spot) throw new HttpError(404, `Vendi "${key}" nuk ekziston`);
    if (kind === "standard") db.prepare("DELETE FROM spot_features WHERE spot_id = ?").run(spot.id);
    else db.prepare("INSERT INTO spot_features (spot_id, kind) VALUES (?, ?) ON CONFLICT(spot_id) DO UPDATE SET kind = excluded.kind").run(spot.id, kind);
    hub.broadcast("features", { key, kind });
  }

  /* ---------- Mbledhja e të dhënave ---------- */
  const bump = {
    hour: db.prepare(`INSERT INTO usage_hourly (hour, sector, simulated, arrivals, departures) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(sector, hour, simulated) DO UPDATE SET arrivals = arrivals + excluded.arrivals, departures = departures + excluded.departures`),
    spot: db.prepare(`INSERT INTO spot_usage (spot_id, simulated, arrivals) VALUES (?, ?, 1)
      ON CONFLICT(spot_id, simulated) DO UPDATE SET arrivals = arrivals + 1`),
    last: db.prepare("SELECT phone FROM parking_sessions WHERE spot_id = ? ORDER BY id DESC LIMIT 1"),
  };
  // Pas hapjes së qëndrimit shërbimi i parkimit e lidh atë me shoferin; vetëm
  // atëherë dihet nëse vetura është e simuluar — prandaj numërohet menjëherë pas.
  parking.onChanges((changes) => queueMicrotask(() => {
    if (!db.open) return;
    const now = hourOf(Date.now());
    db.transaction(() => {
      for (const c of changes) {
        const arrive = c.status === "occupied" && c.prev !== "occupied", leave = c.status === "free" && c.prev === "occupied";
        const spot = byKey.get(c.key);
        if (!spot || (!arrive && !leave)) continue;
        const sim = bump.last.get(spot.id)?.phone === "sim" ? 1 : 0;
        bump.hour.run(now, spot.sector, sim, arrive ? 1 : 0, leave ? 1 : 0);
        if (arrive) bump.spot.run(spot.id, sim);
      }
    })();
  }));

  function occupancy() {
    const now = Date.now();
    return db.prepare(
      `SELECT s.sector, COUNT(*) AS total,
              SUM(st.status = 'occupied') AS occupied, SUM(st.status != 'unknown') AS known,
              SUM(st.status = 'free' AND EXISTS (SELECT 1 FROM reservations r WHERE r.spot_id = s.id AND r.status = 'reserved'
                  AND r.starts_at <= ? AND (r.until IS NULL OR r.until > ?))) AS reserved,
              SUM(EXISTS (SELECT 1 FROM parking_sessions p WHERE p.spot_id = s.id AND p.ended_at IS NULL AND p.phone = 'sim')) AS simulated
       FROM spots s JOIN spot_status st ON st.spot_id = s.id GROUP BY s.sector`).all(now, now);
  }
  const insertSample = db.prepare("INSERT OR REPLACE INTO occupancy_samples (ts, sector, occupied, reserved, known, simulated) VALUES (?, ?, ?, ?, ?, ?)");
  function sample(now = Date.now()) {
    const ts = Math.floor(now / SAMPLE_MS) * SAMPLE_MS;
    db.transaction(() => {
      for (const o of occupancy()) if (o.known) insertSample.run(ts, o.sector, o.occupied, o.reserved, o.known, o.simulated);
      db.prepare("DELETE FROM occupancy_samples WHERE ts < ?").run(now - KEEP_MS);
      db.prepare("DELETE FROM usage_hourly WHERE hour < ?").run(now - KEEP_MS);
    })();
  }

  /* ---------- Rekomandimi i vendit ---------- */
  const WEIGHTS = {
    balanced: { near: 0.4, price: 0.2, room: 0.25, ease: 0.15 },
    near: { near: 0.7, price: 0.1, room: 0.1, ease: 0.1 },
    price: { near: 0.2, price: 0.6, room: 0.1, ease: 0.1 },
    easy: { near: 0.2, price: 0.1, room: 0.25, ease: 0.45 },
  };
  function recommend({ sector = null, prefer = "balanced", need = null, hours = 2, limit = 3 } = {}) {
    const weights = WEIGHTS[prefer] || WEIGHTS.balanced;
    const now = Date.now(), kinds = features();
    const state = new Map(db.prepare("SELECT s.spot_key AS k, st.status FROM spots s JOIN spot_status st ON st.spot_id = s.id").all().map((r) => [r.k, r.status]));
    // rezervimet që e mbajnë vendin tani ose nisin brenda kohës së kërkuar
    const held = new Set(db.prepare(
      `SELECT s.spot_key AS k FROM reservations r JOIN spots s ON s.id = r.spot_id
       WHERE r.status IN ('reserved','active') AND r.starts_at < ? AND (r.until IS NULL OR r.until > ?)`).all(now + hours * HOUR, now).map((r) => r.k));
    const open = (k) => state.get(k) === "free" && !held.has(k);
    const occ = Object.fromEntries(occupancy().map((o) => [o.sector, o]));
    const lots = Object.values(LOTS).filter((l) => (!sector || l.id === sector) && occ[l.id]?.known && parking.isOpenAt(l.id, now));
    const cost = Object.fromEntries(lots.map((l) => [l.id, parking.priceFor(now, now + hours * HOUR, l.id)]));
    const prices = Object.values(cost), lo = Math.min(...prices), hi = Math.max(...prices);
    const list = [];
    for (const lot of lots) {
      const free = ParkGeo.keys(lot.id).filter(open);
      const room = free.length / occ[lot.id].known;
      for (const key of free) {
        const kind = kinds[key] || null;
        if (need ? kind !== need : kind) continue;          // vendet e posaçme vetëm për kë i duhen
        const p = ParkGeo.spotPos(key), n = ParkGeo.numOf(key);
        const side = [p.col > 0 ? `${lot.id}-P${n - 1}` : null, p.col < lot.cols - 1 ? `${lot.id}-P${n + 1}` : null];
        const factors = {
          near: 1 - Math.min(1, walkOf(key) / 160),
          price: hi > lo ? 1 - (cost[lot.id] - lo) / (hi - lo) : 1,
          room,
          ease: side.filter((k) => k && state.get(k) !== "occupied").length / 2,
        };
        const score = Object.entries(weights).reduce((s, [k, w]) => s + w * factors[k], 0);
        list.push({
          key, sector: lot.id, kind, score: Math.round(score * 100), meters: walkOf(key), price_cents: cost[lot.id],
          free_in_lot: free.length, factors: Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, Math.round(v * 100)])),
        });
      }
    }
    list.sort((a, b) => b.score - a.score || a.meters - b.meters);
    return { data: list.slice(0, limit), considered: list.length, weights, hours, need, prefer: WEIGHTS[prefer] ? prefer : "balanced" };
  }

  /* ---------- Parashikimi i zënies ---------- */
  function hourly(sector) {
    return db.prepare(
      `SELECT (ts / ${HOUR}) * ${HOUR} AS h, 100.0 * SUM(occupied) / SUM(known) AS pct, MAX(simulated) AS sim
       FROM occupancy_samples WHERE sector = ? GROUP BY h ORDER BY h`).all(sector);
  }
  // Vlera e pritur për një orë nga ditët e mëparshme të të njëjtit lloj
  function profile(rows, ts, before) {
    const hour = new Date(ts).getHours(), today = dayKey(before);
    const same = rows.filter((r) => r.h < before && new Date(r.h).getHours() === hour && dayKey(r.h) !== today);
    const typed = same.filter((r) => isWeekend(r.h) === isWeekend(ts));
    return mean((typed.length >= 2 ? typed : same).map((r) => r.pct));
  }
  function predict(rows, now, current, ahead) {
    const target = profile(rows, now + ahead * HOUR, now), base = profile(rows, now, now);
    if (target === null) return null;
    const drift = base === null ? 0 : (current - base) * Math.pow(0.6, ahead);   // devijimi i sotëm shuhet
    return Math.max(0, Math.min(100, target + drift));
  }
  // Matja e saktësisë: parashikohet e shkuara 1 orë përpara dhe krahasohet
  function backtest(rows) {
    const err = [], naive = [];
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1], cur = rows[i];
      if (cur.h - prev.h !== HOUR) continue;
      if (new Set(rows.slice(0, i).map((r) => dayKey(r.h))).size <= MIN_DAYS) continue;
      const p = predict(rows.slice(0, i), prev.h, prev.pct, 1);
      if (p === null) continue;
      err.push(Math.abs(p - cur.pct)); naive.push(Math.abs(prev.pct - cur.pct));
    }
    return err.length >= 6 ? { samples: err.length, mae: +mean(err).toFixed(1), naive_mae: +mean(naive).toFixed(1) } : null;
  }
  // Matja kushton (rreth 150 ms me 90 ditë histori) dhe ndryshon vetëm kur
  // mbyllet një orë e re, prandaj mbahet në memorie.
  const measured = new Map();
  function accuracyOf(sector, rows, now) {
    const sig = `${hourOf(now)}|${rows.length}`;
    if (measured.get(sector)?.sig !== sig) measured.set(sector, { sig, value: backtest(rows.slice(-24 * 21)) });
    return measured.get(sector).value;
  }
  function forecast(sector, { hours = 12, now = Date.now(), withBacktest = false } = {}) {
    if (!LOTS[sector]) throw new HttpError(404, "Parkingu nuk ekziston");
    const rows = hourly(sector);
    const days = new Set(rows.map((r) => dayKey(r.h))).size;
    const live = occupancy().find((o) => o.sector === sector);
    const current = live?.known ? (100 * live.occupied) / live.known : null;
    const capacity = live?.known || 0;
    const freeAt = (pct) => Math.round(capacity * (1 - pct / 100));
    const base = { sector, capacity, current_free: current === null ? null : capacity - live.occupied, days, needed_days: MIN_DAYS, current_pct: current === null ? null : Math.round(current), simulated: rows.some((r) => r.sim > 0) };
    if (days < MIN_DAYS || current === null) return { ...base, ready: false, data: [], method: null };
    const data = [];
    for (let i = 1; i <= hours; i++) {
      const pct = predict(rows, now, current, i);
      if (pct !== null) data.push({ ts: hourOf(now) + i * HOUR, pct: Math.round(pct), free: freeAt(pct) });
    }
    const peak = data.reduce((a, b) => (!a || b.pct > a.pct ? b : a), null);
    return { ...base, ready: data.length > 0, data, peak, method: "hour-profile", accuracy: withBacktest ? accuracyOf(sector, rows, now) : undefined };
  }

  /* ---------- Alarmet ---------- */
  function sensorHealth(now = Date.now()) {
    return db.prepare(
      `SELECT s.spot_key AS key, st.status, st.distance_cm AS cm,
              (SELECT sensor_ok FROM sensor_readings r WHERE r.spot_id = s.id ORDER BY r.id DESC LIMIT 1) AS ok,
              (SELECT CAST(strftime('%s', created_at) AS INTEGER) * 1000 FROM sensor_readings r WHERE r.spot_id = s.id ORDER BY r.id DESC LIMIT 1) AS last_ms,
              (SELECT AVG(sensor_ok) FROM (SELECT sensor_ok FROM sensor_readings r WHERE r.spot_id = s.id ORDER BY r.id DESC LIMIT 50)) AS reliability
       FROM spots s JOIN spot_status st ON st.spot_id = s.id WHERE s.has_sensor = 1 ORDER BY s.id`).all()
      .map((r) => ({ ...r, ok: r.ok === null ? null : !!r.ok, age_s: r.last_ms ? Math.max(0, Math.round((now - r.last_ms) / 1000)) : null,
        reliability: r.reliability === null ? null : Math.round(r.reliability * 100) }));
  }
  function diskFree() {
    try { const s = fs.statfsSync(!config.dbPath || config.dbPath === ":memory:" ? "." : require("path").dirname(config.dbPath)); return s.bavail * s.bsize; }
    catch { return null; }
  }
  function alerts(now = Date.now()) {
    const out = [];
    const add = (level, code, data = {}) => out.push({ level, code, ...data });
    for (const o of occupancy()) {
      if (!o.known) continue;
      const pct = Math.round((100 * (o.occupied + o.reserved)) / o.known);
      if (pct >= 100) add("critical", "lot_full", { sector: o.sector, pct });
      else if (pct >= FULL_PCT) add("warning", "lot_near_full", { sector: o.sector, pct, free: o.known - o.occupied - o.reserved });
    }
    const sensors = sensorHealth(now), limit = config.sensorOfflineS || 60;
    const silent = sensors.filter((s) => s.age_s === null || s.age_s > limit);
    if (sensors.length && silent.length === sensors.length) add(sensors.some((s) => s.age_s !== null) ? "critical" : "info", "bridge_silent", { age_s: Math.min(...sensors.map((s) => s.age_s ?? Infinity)) });
    else for (const s of silent) add("critical", "sensor_silent", { key: s.key, age_s: s.age_s });
    for (const s of sensors) {
      if (silent.includes(s)) continue;
      if (s.ok === false) add("critical", "sensor_fault", { key: s.key });
      else if (s.reliability !== null && s.reliability < 80) add("warning", "sensor_unstable", { key: s.key, pct: s.reliability });
    }
    for (const r of db.prepare(
      `SELECT s.spot_key AS key, r.until FROM reservations r JOIN spots s ON s.id = r.spot_id
       WHERE r.status = 'active' AND r.until IS NOT NULL AND r.until < ? ORDER BY r.until LIMIT 5`).all(now)) add("warning", "overstay", { key: r.key, minutes: Math.round((now - r.until) / 60_000) });
    const due = db.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS cents FROM parking_sessions WHERE ended_at IS NOT NULL AND amount_cents > 0 AND paid_at IS NULL`).get();
    if (due.n) add("warning", "unpaid_sessions", due);
    const free = diskFree();
    if (free !== null && free < 500e6) add(free < 100e6 ? "critical" : "warning", "disk_low", { mb: Math.round(free / 1e6) });
    const rank = { critical: 0, warning: 1, info: 2 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  /* ---------- Shëndeti teknik ---------- */
  function health() {
    const t0 = process.hrtime.bigint();
    db.prepare("SELECT COUNT(*) FROM spots").get();
    const queryMs = Number(process.hrtime.bigint() - t0) / 1e6;
    const m = process.memoryUsage();
    const last = sensorHealth().map((s) => s.age_s).filter((x) => x !== null);
    return {
      uptime_s: Math.round(process.uptime()), node: process.version, memory_mb: Math.round(m.rss / 1e6),
      db_mb: +((db.pragma("page_count", { simple: true }) * db.pragma("page_size", { simple: true })) / 1e6).toFixed(1),
      db_query_ms: +queryMs.toFixed(2), disk_free_mb: diskFree() === null ? null : Math.round(diskFree() / 1e6),
      live_clients: hub.clients.size, last_sensor_s: last.length ? Math.min(...last) : null,
      samples: db.prepare("SELECT COUNT(*) AS n FROM occupancy_samples").get().n,
    };
  }

  /* ---------- Analitika dhe raportet ---------- */
  function analytics(days = 1, now = Date.now()) {
    const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
    const since = days <= 1 ? midnight.getTime() : midnight.getTime() - (days - 1) * DAY;
    const paid = [
      ...db.prepare(`SELECT r.paid_at AS ts, r.amount_cents AS cents, r.pay_method AS method, s.sector, 'reservation' AS source
        FROM reservations r JOIN spots s ON s.id = r.spot_id WHERE r.paid_at >= ? AND r.amount_cents > 0`).all(since),
      ...db.prepare(`SELECT p.paid_at AS ts, p.amount_cents AS cents, p.pay_method AS method, s.sector, 'session' AS source
        FROM parking_sessions p JOIN spots s ON s.id = p.spot_id WHERE p.paid_at >= ? AND p.amount_cents > 0`).all(since),
    ];
    const group = (rows, key) => { const o = {}; for (const r of rows) o[r[key]] = (o[r[key]] || 0) + r.cents; return o; };
    const buckets = [];
    if (days <= 1) for (let h = since; h <= now; h += HOUR) buckets.push([h, h + HOUR]);
    else for (let i = 0; i < days; i++) { const d = new Date(since); d.setDate(d.getDate() + i); const e = new Date(d); e.setDate(e.getDate() + 1); buckets.push([d.getTime(), e.getTime()]); }
    const usage = db.prepare("SELECT * FROM usage_hourly WHERE hour >= ?").all(hourOf(since));
    const sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
    const series = buckets.map(([a, b]) => {
      const u = usage.filter((r) => r.hour >= a && r.hour < b);
      return { ts: a, revenue_cents: sum(paid.filter((p) => p.ts >= a && p.ts < b), "cents"),
        arrivals: sum(u.filter((r) => !r.simulated), "arrivals"), departures: sum(u.filter((r) => !r.simulated), "departures"),
        sim_arrivals: sum(u.filter((r) => r.simulated), "arrivals"), sim_departures: sum(u.filter((r) => r.simulated), "departures") };
    });
    const byHour = Array.from({ length: 24 }, (_, hour) => {
      const u = usage.filter((r) => new Date(r.hour).getHours() === hour);
      return { hour, arrivals: sum(u.filter((r) => !r.simulated), "arrivals"), sim_arrivals: sum(u.filter((r) => r.simulated), "arrivals") };
    });
    const occ = {};
    for (const r of db.prepare(
      `SELECT sector, (ts / ${HOUR}) * ${HOUR} AS h, 100.0 * SUM(occupied) / SUM(known) AS pct FROM occupancy_samples WHERE ts >= ? GROUP BY sector, h ORDER BY h`).all(now - Math.max(1, days) * DAY))
      (occ[r.sector] = occ[r.sector] || []).push({ ts: r.h, pct: Math.round(r.pct) });
    const stay = db.prepare(
      `SELECT COUNT(*) AS n, AVG(ended_at - started_at) AS avg_ms FROM parking_sessions
       WHERE ended_at >= ? AND COALESCE(phone, '') != 'sim' AND plate != '-'`).get(since);
    return {
      since, until: now, days, series, by_hour: byHour, occupancy: occ,
      revenue: { total_cents: sum(paid, "cents"), count: paid.length, by_sector: group(paid, "sector"), by_method: group(paid, "method"), by_source: group(paid, "source") },
      stays: { count: stay.n, avg_min: stay.avg_ms ? Math.round(stay.avg_ms / 60_000) : null },
      peak_hour: byHour.reduce((a, b) => (b.arrivals + b.sim_arrivals > (a ? a.arrivals + a.sim_arrivals : 0) ? b : a), null)?.hour ?? null,
    };
  }
  const heat = () => Object.fromEntries(db.prepare(
    `SELECT s.spot_key AS k, SUM(CASE WHEN u.simulated = 0 THEN u.arrivals ELSE 0 END) AS real, SUM(CASE WHEN u.simulated = 1 THEN u.arrivals ELSE 0 END) AS sim
     FROM spot_usage u JOIN spots s ON s.id = u.spot_id GROUP BY s.id`).all().map((r) => [r.k, { real: r.real, sim: r.sim }]));

  // Makina e kohës: kush vend ishte i zënë dhe kur (pa targa, pa emra)
  function replay(sector, minutes = 60, now = Date.now()) {
    const from = now - minutes * 60_000;
    return { sector, from, to: now, data: db.prepare(
      `SELECT s.spot_key AS key, p.started_at AS start, p.ended_at AS end, (COALESCE(p.phone, '') = 'sim') AS sim
       FROM parking_sessions p JOIN spots s ON s.id = p.spot_id
       WHERE s.sector = ? AND (p.ended_at IS NULL OR p.ended_at >= ?) ORDER BY p.started_at`).all(sector, from).map((r) => ({ ...r, sim: !!r.sim })) };
  }

  let timer = null;
  function start() {
    sample();
    timer = setInterval(() => { try { sample(); } catch (e) { console.error("Mostra e zënies dështoi:", e.message); } }, SAMPLE_MS);
    timer.unref?.();
  }
  return { features, setFeature, recommend, forecast, alerts, health, sensorHealth, analytics, heat, replay, sample, occupancy, start, stop: () => clearInterval(timer), MIN_DAYS, FULL_PCT };
}

module.exports = { createIntelligence };
