"use strict";

// Simulimi i trafikut te parkingjet online (Parking 2–4): mbush vendet me
// vetura të simuluara që hyjnë e dalin vetë. Këto teste ruajnë premtimin
// kryesor — simulimi s'prek kurrë maketën, rezervimet apo veturat e vërteta.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { LOTS, ParkGeo } = require("../../frontend/shared/js/lots.js");
const { createSimulator, SIM_NAME } = require("../src/services/simulator");
const { startTestServer } = require("./helpers");

const ONLINE = ParkGeo.total(LOTS.B) + ParkGeo.total(LOTS.C) + ParkGeo.total(LOTS.D); // 384
const REAL = { key: "C-P5", plate: "01-234-AB" };
const RESERVED_NOW = "B-P1";
const RESERVED_LATER = "D-P100";

// Gjenerues i përsëritshëm (që testet të mos varen nga fati)
function seeded(seed = 7) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

let t, sim, token;
const state = async () => (await t.staffState()).json;
const online = (st) => Object.entries(st.spots).filter(([k]) => !k.startsWith("A-"));
const simSessions = (st) => st.sessions.filter((s) => !s.end && s.name === SIM_NAME);

before(async () => {
  t = await startTestServer();
  sim = t.app.locals.simulator;
  token = await t.adminLogin();
  // një veturë e vërtetë dhe dy rezervime (njëri tani, tjetri për më vonë)
  let r = await t.api("POST", "/api/qr/scan", { body: { code: REAL.key, plate: REAL.plate } });
  assert.equal(r.status, 201);
  r = await t.api("POST", "/api/reserve", { body: { key: RESERVED_NOW, plate: "02-111-RZ", open_ended: true } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const later = Date.now() + 3 * 3600_000;
  r = await t.api("POST", "/api/reserve", { body: { key: RESERVED_LATER, plate: "03-222-RZ", start: later, end: later + 3600_000 } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
});
after(() => t.close());

// Çfarë s'duhet të ndryshojë kurrë, çfarëdo që bën simulimi
async function assertRealDataUntouched(st) {
  st = st || (await state());
  for (let n = 1; n <= 6; n++) assert.equal(st.spots[`A-P${n}`].status, "unknown", `A-P${n}: maketa s'preket`);
  assert.ok(!st.sessions.some((s) => s.key.startsWith("A-")), "asnjë qëndrim te maketa");
  const real = st.sessions.find((s) => s.key === REAL.key && !s.end);
  assert.ok(real && real.plate === REAL.plate, "vetura e vërtetë mbetet në vendin e vet");
  assert.equal(st.spots[RESERVED_NOW].status, "free", "vendi i rezervuar s'zihet");
  assert.equal(st.spots[RESERVED_LATER].status, "free", "vendi me rezervim të ardhshëm s'zihet");
  assert.equal(st.res.filter((r) => [RESERVED_NOW, RESERVED_LATER].includes(r.key)).length, 2);
}

test("si parazgjedhje simulimi është i fikur", async () => {
  const s = sim.status();
  assert.equal(s.running, false);
  assert.equal(s.simulated, 0);
  assert.deepEqual(s.online, { total: ONLINE, occupied: 1, free: ONLINE - 1 });
});

test("rrugët e simulimit kërkojnë kyçjen e adminit dhe validojnë hyrjen", async () => {
  assert.equal((await t.api("GET", "/api/admin/simulator")).status, 401);
  assert.equal((await t.api("POST", "/api/admin/simulator", { body: { action: "start" } })).status, 401);
  assert.equal((await t.api("POST", "/api/admin/simulator", { token, body: { action: "boom" } })).status, 400);
  for (const target_pct of [5, 99, "shumë"]) {
    const r = await t.api("POST", "/api/admin/simulator", { token, body: { action: "start", target_pct } });
    assert.equal(r.status, 400, `target_pct=${target_pct}`);
  }
  assert.equal((await t.api("GET", "/api/admin/simulator", { token })).json.running, false);
});

test("nisja i mbush parkingjet online deri te zënia e synuar — pa prekur asgjë reale", async () => {
  const r = await t.api("POST", "/api/admin/simulator", { token, body: { action: "start", target_pct: 70 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const want = Math.round(0.7 * ONLINE);
  assert.equal(r.json.running, true);
  assert.equal(r.json.target_pct, 70);
  assert.equal(r.json.online.occupied, want);
  assert.equal(r.json.simulated, want - 1, "vetura e vërtetë numërohet te zënia, jo te simulimi");
  assert.equal(r.json.occupancy_pct, 70);

  const st = await state();
  assert.equal(online(st).filter(([, s]) => s.status === "occupied").length, want);
  await assertRealDataUntouched(st);

  // veturat e simuluara: targa unike me kod rajoni që s'ekziston (08/09), të gjitha të verifikuara
  const cars = simSessions(st);
  assert.equal(cars.length, want - 1);
  assert.equal(new Set(cars.map((s) => s.plate)).size, cars.length);
  assert.ok(cars.every((s) => /^0[89]-\d{3}-[A-Z]{2}$/.test(s.plate)), "targa e simuluar");
  assert.ok(cars.every((s) => !s.key.startsWith("A-")));

  // çdo parking online ka marrë vetura, dhe vendet afër hyrjes mbushen më parë
  for (const id of ["B", "C", "D"]) assert.ok(cars.some((s) => s.key.startsWith(id + "-")), `Parking ${id}`);
  const dist = (key) => ParkGeo.routeLength(ParkGeo.driveRoute(key));
  const avg = (list) => list.reduce((n, x) => n + x, 0) / list.length;
  const taken = online(st).filter(([, s]) => s.status === "occupied").map(([k]) => dist(k));
  const empty = online(st).filter(([, s]) => s.status === "free").map(([k]) => dist(k));
  assert.ok(avg(taken) < avg(empty), "vendet e zëna janë mesatarisht më afër hyrjes");

  const audit = (await t.api("GET", "/api/admin/audit-log?limit=5", { token })).json.data;
  assert.ok(audit.some((a) => a.action === "simulator_start"));
});

test("një shofer i vërtetë s'mund ta marrë vendin e një veture të simuluar, por gjen vend të lirë", async () => {
  const st = await state();
  const busy = simSessions(st)[0].key;
  let r = await t.api("POST", "/api/qr/scan", { body: { code: busy, plate: "04-555-KS" } });
  assert.equal(r.status, 409);
  const free = online(st).find(([k, s]) => s.status === "free" && ![RESERVED_NOW, RESERVED_LATER].includes(k))[0];
  r = await t.api("POST", "/api/qr/scan", { body: { code: free, plate: "04-555-KS" } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  r = await t.api("POST", `/api/my/parking/${free}/leave`, { body: { plate: "04-555-KS" } });
  assert.equal(r.status, 200);
});

test("lëvizja: veturat vijnë e shkojnë rreth zënies së synuar, gjithmonë brenda rregullave", async () => {
  // i njëjti shërbim, por me gjenerues të përsëritshëm
  const local = createSimulator(t.db, t.app.locals.parking, { random: seeded(11) });
  let parked = 0, left = 0;
  for (let i = 0; i < 300; i++) {
    const step = local.tick();
    parked += step.parked; left += step.left;
  }
  assert.ok(parked > 60 && left > 60, `duhet lëvizje në të dy drejtimet (hynë ${parked}, dolën ${left})`);
  const s = sim.status();
  assert.ok(Math.abs(s.occupancy_pct - local.status().target_pct) <= 8, `zënia ${s.occupancy_pct}% rreth synimit`);
  const st = await state();
  await assertRealDataUntouched(st);
  // historiku i simulimit s'e mbush listën: qëndrimet aktive janë të gjitha aty
  assert.equal(st.sessions.filter((x) => !x.end).length, s.online.occupied);
});

test("ndryshimi i synimit: më i ulët largon vetëm vetura të simuluara", async () => {
  const r = await t.api("POST", "/api/admin/simulator", { token, body: { action: "start", target_pct: 40 } });
  assert.equal(r.status, 200);
  assert.equal(r.json.online.occupied, Math.round(0.4 * ONLINE));
  assert.equal(r.json.target_pct, 40);
  await assertRealDataUntouched();
});

test("ndalimi i lë veturat në vend; pastrimi i largon të gjitha (dhe vetëm ato)", async () => {
  let r = await t.api("POST", "/api/admin/simulator", { token, body: { action: "stop" } });
  assert.equal(r.json.running, false);
  assert.ok(r.json.simulated > 100, "veturat mbeten pas ndalimit");

  r = await t.api("POST", "/api/admin/simulator", { token, body: { action: "clear" } });
  assert.equal(r.status, 200);
  assert.deepEqual(
    { running: r.json.running, simulated: r.json.simulated, occupied: r.json.online.occupied },
    { running: false, simulated: 0, occupied: 1 }
  );
  const st = await state();
  await assertRealDataUntouched(st);
  assert.ok(!st.sessions.some((s) => s.name === SIM_NAME), "as historiku s'mban vetura të simuluara");
  assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM parking_sessions WHERE phone = 'sim'").get().n, 0);
  assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM qr_scans WHERE plate LIKE '08-%' OR plate LIKE '09-%'").get().n, 0);
});

test("gjendja ruhet: pas rinisjes simulimi vazhdon siç e la admini; SIMULATE_TRAFFIC vlen vetëm pa cilësim", async () => {
  const fresh = await startTestServer();
  try {
    const parking = fresh.app.locals.parking;
    const boot = () => createSimulator(fresh.db, parking, { random: seeded(3) });

    // pa cilësim të ruajtur: environment-i vendos
    let s = boot();
    assert.equal(s.restore("off").running, false);
    assert.equal(s.restore("").running, false);
    const env = s.restore("60");
    assert.deepEqual([env.running, env.target_pct, env.online.occupied], [true, 60, Math.round(0.6 * ONLINE)]);
    s.stop({ persist: false });

    // admini e nis me 50 % → pas "rinisjes" vazhdon me 50 %, pavarësisht environment-it
    s = boot();
    s.start({ targetPct: 50 });
    s.stop({ persist: false }); // mbyllja e serverit s'e ndryshon cilësimin
    s = boot();
    const again = s.restore("90");
    assert.deepEqual([again.running, again.target_pct], [true, 50]);

    // admini e ndal → mbetet i ndalur edhe pas rinisjes
    s.stop();
    s = boot();
    assert.equal(s.restore("90").running, false);
    assert.equal(s.status().target_pct, 50);
    s.clear();
  } finally {
    fresh.close();
  }
});
