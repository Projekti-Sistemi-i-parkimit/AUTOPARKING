"use strict";

// Ekrani i hyrjes: GET /api/display — vetëm numra, i saktë dhe pa të dhëna private.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");
const { LOTS, ParkGeo } = require("../../frontend/shared/js/lots.js");

let t;
test.beforeEach(async () => { t = await startTestServer(); });
test.afterEach(() => t.close());
const display = async () => (await t.api("GET", "/api/display")).json;
const sector = (d, id) => d.sectors.find((s) => s.sector === id);
const sense = (spots) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots } });

test("pa kyçje: të gjitha parkingjet e lots.js me totalet e tyre", async () => {
  const d = await display();
  assert.deepEqual(d.sectors.map((s) => [s.sector, s.total]), Object.values(LOTS).map((l) => [l.id, ParkGeo.total(l)]));
  assert.equal(d.overall.total, d.sectors.reduce((n, s) => n + s.total, 0));
  // Maketa pa Arduino: gjendja s'dihet — nuk shfaqet as «e lirë», as «plot»
  assert.equal(sector(d, "A").status, "offline");
  assert.equal(sector(d, "A").occupancy_pct, null);
  assert.equal(d.sensors.online, 0);
});

test("hyrja, rezervimi dhe dalja ndryshojnë numrat dhe lëvizjet", async () => {
  const total = ParkGeo.total(LOTS.B), plate = "01-777-DS";
  await t.api("POST", "/api/qr/scan", { body: { code: "B-P1", plate } });
  await t.api("POST", "/api/reserve", { body: { key: "B-P2", plate, open_ended: true } });
  let d = await display(), b = sector(d, "B");
  assert.deepEqual([b.occupied, b.reserved, b.free], [1, 1, total - 2]);
  assert.deepEqual([d.activity[0].type, d.activity[0].key], ["in", "B-P1"]);
  await t.api("POST", "/api/my/parking/B-P1/leave", { body: { plate } });
  d = await display(); b = sector(d, "B");
  assert.deepEqual([b.occupied, b.free], [0, total - 1]);
  assert.ok(d.activity.some((e) => e.type === "out" && e.key === "B-P1"));
});

test("maketa: sensorët, barriera dhe «plot»", async () => {
  await sense(ParkGeo.keys("A").map((key) => ({ key, cm: 2 })));
  await t.api("POST", "/api/barrier", { apiKey: t.bridgeKey, body: { status: "open", gate: "in" } });
  await t.api("POST", "/api/events", { apiKey: t.bridgeKey, body: { type: "entry" } });
  const d = await display(), a = sector(d, "A");
  assert.deepEqual([a.status, a.free, a.occupancy_pct], ["full", 0, 100]);
  assert.deepEqual(d.sensors, { total: a.total, online: a.total });
  assert.deepEqual(d.gates, { in: "open", out: "closed" });
  assert.ok(d.activity.some((e) => e.type === "gate_in"));
});

test("parkingu i mbyllur sipas orarit del «closed»", async () => {
  const h = new Date().getHours(), hh = (n) => `${String(((n % 24) + 24) % 24).padStart(2, "0")}:00`;
  t.app.locals.parking.setPricing("C", { rate_cents: 100, opens: hh(h + 2), closes: hh(h + 3) });
  assert.equal(sector(await display(), "C").status, "closed");
});

test("privatësia: asnjë targë, emër, telefon apo tekst i lirë i urës", async () => {
  await t.api("POST", "/api/reserve", { body: { key: "C-P3", plate: "05-321-QZ", name: "Arta Krasniqi", phone: "044987654", open_ended: true } });
  await t.api("POST", "/api/qr/scan", { body: { code: "C-P3", plate: "05-321-QZ" } });
  await t.api("POST", "/api/events", { apiKey: t.bridgeKey, body: { type: "denied", plate: "05-321-QZ", details: "A-P3 · Arta 05-321-QZ" } });
  const d = await display(), text = JSON.stringify(d);
  for (const secret of ["05-", "321", "Arta", "Krasniqi", "987654", "plate", "name", "phone"]) assert.ok(!text.includes(secret), secret);
  for (const e of d.activity) assert.deepEqual(Object.keys(e).sort(), ["key", "sim", "ts", "type"]);
  assert.ok(d.activity.some((e) => e.type === "denied" && e.key === "A-P3"));
});

test("trafiku i simuluar numërohet dhe shënohet si i tillë", async () => {
  t.app.locals.simulator.start({ targetPct: 20 });
  const d = await display();
  assert.ok(d.overall.simulated > 0);
  assert.ok(d.activity.length > 0 && d.activity.every((e) => e.sim === true));
});

test("barriera e mbetur hapur njihet edhe pas rinisjes së serverit", async () => {
  t.db.prepare("UPDATE barrier_state SET status = 'open' WHERE id = 1").run();   // memoria e procesit është bosh
  const expected = { in: "open", out: "open" };
  assert.deepEqual((await display()).gates, expected);
  assert.deepEqual((await t.api("GET", "/api/barrier")).json.gates, expected);
});
