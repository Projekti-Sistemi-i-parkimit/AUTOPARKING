"use strict";

// Inteligjenca, privatësia, pagesa e qëndrimit, çmimet dhe kufizuesi i kërkesave.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");

const HOUR = 3600_000, DAY = 24 * HOUR;
let t;
test.before(async () => { t = await startTestServer({ reservationRateCents: 100 }); });
test.after(() => t.close());
const occupy = (key, plate) => t.api("POST", "/api/qr/scan", { body: { code: key, plate } });

test("privatësia: publiku nuk sheh emra e targa, stafi po", async () => {
  await t.api("POST", "/api/reserve", { body: { key: "C-P20", plate: "01-234-AB", name: "Arta Krasniqi", open_ended: true } });
  await occupy("C-P21", "02-555-CD");
  const pub = await t.api("GET", "/api/state");
  const text = JSON.stringify(pub.json) + JSON.stringify((await t.api("GET", "/api/spots/C-P20")).json) + JSON.stringify((await t.api("GET", "/api/spots/C-P21")).json);
  for (const secret of ["01-234-AB", "02-555-CD", "Arta", "Krasniqi"]) assert.ok(!text.includes(secret), secret);
  assert.equal(pub.json.res.find((r) => r.key === "C-P20").plate, "01-•••-AB");
  await t.api("POST", "/api/events", { apiKey: t.bridgeKey, body: { type: "entry", plate: "01-234-AB" } });
  assert.equal((await t.api("GET", "/api/events")).json.data[0].plate, "01-•••-AB");
  const staff = await t.staffState();
  assert.equal(staff.json.res.find((r) => r.key === "C-P20").name, "Arta Krasniqi");
  const forged = await t.api("GET", "/api/state", { token: "i-rremë" });
  assert.ok(!JSON.stringify(forged.json).includes("01-234-AB"));
});

test("rekomandimi: vetëm vende të lira, të renditura, me faktorë të shpjegueshëm", async () => {
  const r = (await t.api("GET", "/api/recommend?hours=2")).json;
  assert.equal(r.data.length, 3);
  assert.ok(r.data[0].score >= r.data[1].score);
  const state = (await t.api("GET", "/api/state")).json, kinds = (await t.api("GET", "/api/features")).json.data;
  for (const x of r.data) {
    assert.equal(state.spots[x.key].status, "free");
    assert.equal(kinds[x.key], undefined, "vendet e posaçme s'i ofrohen kujtdo");
    // pikët = shuma e peshuar e faktorëve (± rrumbullakimi)
    const sum = Object.entries(r.weights).reduce((s, [k, w]) => s + w * x.factors[k], 0);
    assert.ok(Math.abs(sum - x.score) <= 1.1, `${sum} ≠ ${x.score}`);
  }
  const best = r.data[0].key;
  await t.api("POST", "/api/reserve", { body: { key: best, plate: "03-111-AA", open_ended: true } });
  const after = (await t.api("GET", "/api/recommend?hours=2")).json;
  assert.ok(!after.data.some((x) => x.key === best), "vendi i rezervuar nuk rekomandohet më");
});

test("rekomandimi: EV dhe aftësi të kufizuara marrin vetëm vendet e tyre; preferenca ndryshon renditjen", async () => {
  const kinds = (await t.api("GET", "/api/features")).json.data;
  for (const need of ["ev", "accessible"]) {
    const r = (await t.api("GET", `/api/recommend?need=${need}`)).json;
    assert.ok(r.data.length > 0);
    for (const x of r.data) assert.equal(kinds[x.key], need);
  }
  const near = (await t.api("GET", "/api/recommend?prefer=near")).json.data[0];
  const all = (await t.api("GET", "/api/recommend?prefer=easy")).json.data;
  assert.ok(near.meters <= Math.min(...all.map((x) => x.meters)));
  assert.equal((await t.api("GET", "/api/recommend?need=x")).status, 400);
});

test("parashikimi: refuzon të hamendësojë pa të dhëna; me histori ndjek profilin e orës", async () => {
  assert.equal((await t.api("GET", "/api/forecast?sector=B")).json.ready, false);
  const put = t.db.prepare("INSERT OR REPLACE INTO occupancy_samples (ts, sector, occupied, reserved, known, simulated) VALUES (?, 'B', ?, 0, 120, 0)");
  // Orë fikse (dje në 06:00), që rezultati të mos varet nga ora kur nisen testet
  const now = new Date(Date.now() - DAY).setHours(6, 0, 0, 0);
  // 10 ditë: natën bosh (20 %), nga ora 8 deri 18 plot (80 %)
  for (let ts = now - 10 * DAY; ts <= now; ts += HOUR) { const h = new Date(ts).getHours(); put.run(ts, h >= 8 && h < 18 ? 96 : 24); }
  const intel = t.app.locals.intel;
  const f = intel.forecast("B", { withBacktest: true, now });
  assert.equal(f.ready, true);
  assert.equal(f.data.length, 12);
  const day = f.data.filter((x) => { const h = new Date(x.ts).getHours(); return h >= 8 && h < 18; }), night = f.data.filter((x) => !day.includes(x));
  const last = (a) => a.at(-1)?.pct;
  if (day.length && night.length) assert.ok(last(day) > last(night) + 25, JSON.stringify(f.data));
  assert.ok(f.accuracy.mae < f.accuracy.naive_mae, "duhet të jetë më i saktë se «mbetet siç është»");
});

test("qëndrimi pa rezervim: 15 min falas, pastaj paguhet para daljes", async () => {
  const plate = "04-222-BB";
  await occupy("D-P30", plate);
  const mine = async () => (await t.api("GET", `/api/my/parking?plate=${plate}`)).json.data.find((x) => x.key === "D-P30");
  assert.equal((await mine()).fee.cents, 0);
  t.db.prepare("UPDATE parking_sessions SET started_at = ? WHERE plate = ? AND ended_at IS NULL").run(Date.now() - 2.5 * HOUR, plate);
  assert.equal((await mine()).fee.cents, 300, "2 orë e gjysmë → 3 orë");
  const blocked = await t.api("POST", "/api/my/parking/D-P30/leave", { body: { plate } });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.json.code, "session_unpaid");
  assert.equal((await t.api("POST", "/api/my/parking/D-P30/pay", { body: { plate: "09-999-ZZ" } })).status, 404, "veturën e tjetrit s'e paguan dot");
  assert.equal((await t.api("POST", "/api/my/parking/D-P30/pay", { body: { plate } })).json.paid_cents, 300);
  assert.equal((await t.api("POST", "/api/my/parking/D-P30/pay", { body: { plate } })).json.paid_cents, 0, "s'paguhet dy herë");
  assert.equal((await t.api("POST", "/api/my/parking/D-P30/leave", { body: { plate } })).status, 200);
  const token = await t.adminLogin();
  const a = (await t.api("GET", "/api/admin/analytics?days=1", { token })).json;
  assert.equal(a.revenue.by_source.session, 300);
});

test("veturat e simuluara nuk numërohen kurrë si reale", async () => {
  const s = await startTestServer();
  try {
    const token = await s.adminLogin();
    s.app.locals.simulator.start({ targetPct: 40 });
    s.app.locals.simulator.stop();
    await s.api("POST", "/api/qr/scan", { body: { code: (await s.api("GET", "/api/recommend")).json.data[0].key, plate: "01-555-RR" } });
    const a = (await s.api("GET", "/api/admin/analytics?days=1", { token })).json;
    const sum = (k) => a.series.reduce((n, x) => n + x[k], 0);
    assert.equal(sum("arrivals"), 1);
    assert.ok(sum("sim_arrivals") > 100);
    const heat = Object.values((await s.api("GET", "/api/admin/heat", { token })).json.data);
    assert.equal(heat.reduce((n, h) => n + h.real, 0), 1);
    assert.equal(a.revenue.total_cents, 0);
  } finally { s.close(); }
});

test("rezervimi i paguar në fund e mbulon qëndrimin; vetura e simuluar s'ka faturë", async () => {
  const plate = "05-333-CC";
  const r = (await t.api("POST", "/api/reserve", { body: { key: "D-P31", plate, open_ended: true } })).json;
  await t.api("POST", `/api/reservation/${r.token}/checkin`);
  t.db.prepare("UPDATE parking_sessions SET started_at = ? WHERE plate = ?").run(Date.now() - 4.5 * HOUR, plate);
  t.db.prepare("UPDATE reservations SET checked_in_at = ? WHERE plate = ?").run(Date.now() - 4.5 * HOUR, plate);
  assert.equal((await t.api("POST", `/api/reservation/${r.token}/pay`, { body: {} })).json.invoice.amount_cents, 500);
  const m = (await t.api("GET", `/api/my/parking?plate=${plate}`)).json.data[0];
  assert.deepEqual([m.fee.covered, m.fee.cents], [true, 0]);
  assert.equal((await t.api("POST", "/api/my/parking/D-P31/leave", { body: { plate } })).status, 200);
});

test("çmimi dhe orari për parking: vetëm admini, vlejnë menjëherë", async () => {
  const token = await t.adminLogin();
  const body = { rate_cents: 250, opens: "00:00", closes: "00:00" };
  assert.equal((await t.api("PUT", "/api/admin/pricing/C", { body })).status, 401);
  assert.equal((await t.api("PUT", "/api/admin/pricing/C", { body: { ...body, rate_cents: -5 }, token })).status, 400);
  assert.equal((await t.api("PUT", "/api/admin/pricing/C", { body, token })).status, 200);
  const now = Date.now();
  const c = (await t.api("POST", "/api/reserve", { body: { key: "C-P40", plate: "06-444-DD", start: now + HOUR, end: now + 3 * HOUR } })).json;
  const b = (await t.api("POST", "/api/reserve", { body: { key: "B-P40", plate: "06-444-DD", start: now + HOUR, end: now + 3 * HOUR } })).json;
  assert.deepEqual([c.amount_cents, b.amount_cents], [500, 200]);
  // i mbyllur tani: nga ora e ardhshme deri në orën pas saj
  const hh = (ts) => `${String(new Date(ts).getHours()).padStart(2, "0")}:00`;
  await t.api("PUT", "/api/admin/pricing/C", { body: { ...body, opens: hh(now + 2 * HOUR), closes: hh(now + 4 * HOUR) }, token });
  assert.equal((await t.api("POST", "/api/reserve", { body: { key: "C-P41", plate: "06-444-DE", open_ended: true } })).status, 409);
  assert.ok((await t.api("GET", "/api/recommend")).json.data.every((x) => x.sector !== "C"));
});

test("alarmet: sensori që hesht dhe parkingu gati plot", async () => {
  const intel = t.app.locals.intel;
  assert.ok(intel.alerts().some((a) => a.code === "bridge_silent"));
  const send = (bad) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: [1, 2, 3, 4, 5, 6].map((n) => (n === bad ? { key: `A-P${n}`, sensor_ok: false } : { key: `A-P${n}`, cm: 8 })) } });
  const r = await send(4);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(intel.alerts().filter((a) => a.code.startsWith("sensor") || a.code === "bridge_silent").map((a) => [a.code, a.key]), [["sensor_fault", "A-P4"]]);
  t.db.prepare("UPDATE spot_status SET status = 'occupied' WHERE spot_id IN (SELECT id FROM spots WHERE sector = 'D' AND spot_key != 'D-P1')").run();
  assert.ok(intel.alerts().some((a) => a.code === "lot_near_full" && a.sector === "D"));
});

test("rezervime të njëkohshme: vetëm njëri e merr vendin", async () => {
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    t.api("POST", "/api/reserve", { body: { key: "B-P77", plate: `07-${100 + i}-XX`, open_ended: true } })));
  assert.equal(all.filter((r) => r.status === 201).length, 1);
  assert.equal(all.filter((r) => r.status === 409).length, 19);
});

test("siguria: header-at, SQL injection dhe kufizuesi i kërkesave", async () => {
  const res = await fetch(t.base + "/");
  assert.match(res.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  const evil = "x' OR '1'='1";
  assert.equal((await t.api("GET", `/api/spots/${encodeURIComponent(evil)}`)).status, 404);
  assert.equal((await t.api("GET", `/api/forecast?sector=${encodeURIComponent(evil)}`)).status, 404);
  for (const p of ["alerts", "health", "analytics", "heat", "replay?sector=B", "pricing"]) assert.equal((await t.api("GET", `/api/admin/${p}`)).status, 401, p);
  const small = await startTestServer({ writesPerMinute: 5 });
  try {
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await small.api("POST", "/api/qr/scan", { body: { code: "B-P1" } })).status);
    assert.deepEqual(codes.slice(5), [429, 429]);
    assert.equal((await small.api("GET", "/api/state")).status, 200);
  } finally { small.close(); }
});
