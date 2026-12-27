"use strict";

// Parashikimi publik (ballina): përgjigjja e API-së dhe çfarë vizatohet prej saj.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { startTestServer } = require("./helpers");
const { LOTS, ParkGeo } = require("../../frontend/shared/js/lots.js");

const HOUR = 3600_000, DAY = 24 * HOUR;
let t;
test.beforeEach(async () => { t = await startTestServer(); });
test.afterEach(() => t.close());
const get = async (s = "B") => (await t.api("GET", `/api/forecast?sector=${s}`)).json;
function history(days, { pct = 50, sim = 0 } = {}) {
  const known = ParkGeo.total(LOTS.B);
  const put = t.db.prepare("INSERT OR REPLACE INTO occupancy_samples (ts, sector, occupied, reserved, known, simulated) VALUES (?, 'B', ?, 0, ?, ?)");
  const h = Math.floor(Date.now() / HOUR) * HOUR;
  t.db.transaction(() => { for (let ts = h - days * DAY; ts < h; ts += HOUR) put.run(ts, Math.round((known * pct) / 100), known, sim); })();
}

// Ekzekuton forecast.js me aq faqe sa i duhet për të lexuar HTML-në që prodhon
function painted(data) {
  const nodes = {};
  const window = {};
  const el = () => ({ innerHTML: "", classList: { add() {}, remove() {} } });
  const UI = { $: (id) => (nodes[id] = nodes[id] || el()), hm: (ts) => new Date(ts).toTimeString().slice(0, 5), esc: String };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../frontend/public/js/forecast.js"), "utf8"),
    { window, UI, API: {}, Router: {}, ResizeObserver: class { observe() {} disconnect() {} } });
  window.Forecast.paint(data);
  return { body: nodes.fcBody.innerHTML, badge: nodes.fcSim.innerHTML, chart(W = 700) {
    const host = { innerHTML: "", querySelector: () => ({ children: [{}, {}], setAttribute() {}, toggleAttribute() {} }) };
    window.Forecast.chart(host, data, W);
    return host.innerHTML;
  } };
}

test("nën 3 ditë: ready=false dhe faqja tregon sa ditë janë mbledhur", async () => {
  history(1);
  const f = await get();
  assert.equal(f.ready, false);
  assert.deepEqual(f.data, []);
  assert.equal(f.needed_days, 3);
  const { body } = painted(f);
  assert.ok(body.includes(`Po mblidhen të dhëna (${f.days}/3 ditë)`), body);
  assert.ok(!body.includes("fcPlot"), "pa histori s'vizatohet grafik");
});

test("me histori: përqindjet, vendet e lira dhe gabimi i matur vijnë nga të dhënat", async () => {
  history(8);
  const f = await get(), total = ParkGeo.total(LOTS.B);
  assert.equal(f.ready, true);
  assert.equal(f.capacity, total);
  assert.equal(f.current_free, total);
  for (const d of f.data) { assert.ok(d.pct >= 0 && d.pct <= 100); assert.ok(Math.abs(d.free - total * (1 - d.pct / 100)) <= total * 0.005 + 0.5); }
  assert.ok(f.accuracy.samples > 0 && f.accuracy.mae >= 0);
  assert.equal(f.simulated, false);
  const p = painted(f);
  assert.ok(p.body.includes(`zënia pritet të arrijë ${f.peak.pct}%`));
  assert.equal(p.badge, "");
  assert.ok(!/NaN|undefined|Infinity/.test(p.body + p.chart()));
});

test("historia e simuluar shënohet", async () => {
  history(5, { sim: 40 });
  const f = await get();
  assert.equal(f.simulated, true);
  assert.ok(painted(f).badge.includes("Përfshin të dhëna të simuluara"));
});

test("orë pa mostra: vija ndërpritet në vend që të lidhet", () => {
  const now = Math.floor(Date.now() / HOUR) * HOUR, d = (h, pct) => ({ ts: now + h * HOUR, pct, free: 1 });
  const data = [d(1, 40), d(2, 50), d(6, 60), d(7, 55)];
  const svg = painted({ ready: true, sector: "B", current_pct: 30, current_free: 5, data, peak: data[2], days: 5, needed_days: 3 }).chart();
  assert.equal((svg.match(/class="fc-line"/g) || []).length, 2);
});

test("maketa pa sinjal: histori ka, por s'ka parashikim të rremë; parking i panjohur → 404", async () => {
  const body = painted({ ready: false, days: 5, needed_days: 3, current_pct: null, data: [] }).body;
  assert.ok(body.includes("Sensorët s'po dërgojnë sinjal"));
  assert.equal((await t.api("GET", "/api/forecast?sector=Z")).status, 404);
});
