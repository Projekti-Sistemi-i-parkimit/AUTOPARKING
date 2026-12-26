"use strict";

// Planimetria e përbashkët (frontend/shared/js/lots.js) është burimi i vetëm
// për numrin e vendeve: serveri, hartat 2D/3D dhe paneli i adminit lexojnë të
// njëjtin skedar. Këto teste ruajnë që gjeometria të mbetet e qëndrueshme.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { LOTS, ParkGeo } = require("../../frontend/shared/js/lots.js");
const { SECTORS } = require("../src/db");
const { startTestServer } = require("./helpers");

let t;
before(async () => { t = await startTestServer(); });
after(() => t.close());

test("madhësitë: maketa mbetet 6 vende; parkingjet online janë trefishuar", () => {
  assert.equal(ParkGeo.total(LOTS.A), 6);
  assert.equal(ParkGeo.total(LOTS.B), 120);
  assert.equal(ParkGeo.total(LOTS.C), 72);
  assert.equal(ParkGeo.total(LOTS.D), 192);
  assert.equal(ParkGeo.perFloor(LOTS.D), 48);
  assert.equal(LOTS.D.floors, 4);
});

test("serveri i krijon vendet nga e njëjta planimetri (asnjë numër i shkruar dy herë)", async () => {
  for (const lot of Object.values(LOTS)) {
    assert.equal(SECTORS[lot.id].spots.length, ParkGeo.total(lot));
    assert.equal(SECTORS[lot.id].hasSensor, lot.kind === "physical");
    const r = await t.api("GET", `/api/spots?sector=${lot.id}&limit=1`);
    assert.equal(r.json.total, ParkGeo.total(lot), `sektori ${lot.id}`);
  }
  const all = await t.api("GET", "/api/spots?limit=1");
  assert.equal(all.json.total, 6 + 120 + 72 + 192);

  // çelësat e planimetrisë ekzistojnë te serveri (i pari dhe i fundit i çdo parkingu)
  const state = (await t.api("GET", "/api/state")).json;
  for (const lot of Object.values(LOTS)) {
    const keys = ParkGeo.keys(lot.id);
    assert.equal(keys.length, ParkGeo.total(lot));
    for (const key of [keys[0], keys[keys.length - 1]]) assert.ok(state.spots[key], key);
    assert.equal(state.spots[`${lot.id}-P${keys.length + 1}`], undefined);
  }
  // vetëm maketa ka sensorë; parkingjet online nisin të lira
  assert.equal(state.spots["A-P1"].status, "unknown");
  assert.equal(state.spots["B-P120"].status, "free");
  assert.equal(state.spots["D-P192"].status, "free");
});

test("çdo vend ka pozicion unik, brenda kufijve të parkingut dhe ngjitur me korsinë e vet", () => {
  for (const lot of Object.values(LOTS)) {
    const d = ParkGeo.dims(lot);
    const seen = new Set();
    for (const key of ParkGeo.keys(lot.id)) {
      const p = ParkGeo.spotPos(key);
      const sig = `${p.level}|${p.x.toFixed(2)}|${p.z.toFixed(2)}`;
      assert.ok(!seen.has(sig), `pozicion i dyfishuar: ${key}`);
      seen.add(sig);
      assert.ok(Math.abs(p.x) + ParkGeo.SPOT_W / 2 < d.halfW, `${key} del jashtë në gjerësi`);
      assert.ok(Math.abs(p.z) + ParkGeo.SPOT_D / 2 < d.halfD, `${key} del jashtë në thellësi`);
      assert.ok(p.x - ParkGeo.SPOT_W / 2 > d.spineX + 3.2, `${key} shkel rrugën kryesore`);
      assert.equal(Math.abs(p.z - p.laneZ).toFixed(3), ParkGeo.ROW_OFFSET.toFixed(3));
      assert.ok(p.level >= 0 && p.level < lot.floors);
      assert.ok(p.lane >= 1 && p.lane <= lot.aisles);
      assert.equal(ParkGeo.levelOf(key), p.level);
    }
    assert.equal(seen.size, ParkGeo.total(lot));
  }
});

test("numërimi nis te korsia më afër hyrjes dhe katet ndahen saktë", () => {
  for (const lot of Object.values(LOTS)) {
    const first = ParkGeo.spotPos(`${lot.id}-P1`);
    assert.equal(first.lane, 1, `${lot.id}-P1 duhet të jetë te Korsia 1`);
    assert.equal(first.level, 0);
    // Korsia 1 është ajo me z më të madhe (hyrja është te z = +entryZ)
    for (const key of ParkGeo.keys(lot.id, 0)) {
      assert.ok(ParkGeo.spotPos(key).laneZ <= first.laneZ + 1e-9);
    }
    // tabela e korsisë: P1 … P(2 × kolona) i përkasin Korsisë 1
    const r = ParkGeo.laneRange(lot, lot.aisles - 1, 0);
    assert.deepEqual(r, { from: 1, to: lot.cols * 2 });
    for (let n = r.from; n <= r.to; n++) assert.equal(ParkGeo.spotPos(`${lot.id}-P${n}`).lane, 1);
  }
  // Maketa: P1–P3 në njërën anë të rrugës, P4–P6 përballë (si në model)
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => ParkGeo.spotPos(`A-P${n}`).side), [-1, -1, -1, 1, 1, 1]);
  // Ndërtesa: 48 vende për kat
  assert.equal(ParkGeo.levelOf("D-P48"), 0);
  assert.equal(ParkGeo.levelOf("D-P49"), 1);
  assert.equal(ParkGeo.levelOf("D-P192"), 3);
  assert.equal(ParkGeo.floorLabel("D-P97"), "Kati 3");
  assert.deepEqual(ParkGeo.keys("D", 3).slice(0, 1).concat(ParkGeo.keys("D", 3).slice(-1)), ["D-P145", "D-P192"]);
});

test("rruga e navigimit nis te hyrja, ndjek rrugët dhe mbaron te vendi", () => {
  for (const lot of Object.values(LOTS)) {
    const d = ParkGeo.dims(lot);
    for (const key of ParkGeo.keys(lot.id)) {
      const p = ParkGeo.spotPos(key);
      const pts = ParkGeo.route(key);
      assert.deepEqual(pts[0], [d.spineX, 0, d.entryZ + 5], `${key}: nis te hyrja`);
      const end = pts[pts.length - 1];
      assert.ok(Math.abs(end[0] - p.x) < 1e-9 && Math.abs(end[1] - p.y) < 1e-9, `${key}: mbaron te vendi`);
      assert.ok(Math.abs(end[2] - p.z) <= 1.6 + 1e-9);
      // çdo segment lëviz vetëm në një bosht (rrugë me kënde të drejta)
      for (let i = 1; i < pts.length; i++) {
        const moved = [0, 1, 2].filter((a) => Math.abs(pts[i][a] - pts[i - 1][a]) > 1e-9).length;
        assert.ok(moved <= 1, `${key}: segmenti ${i} është diagonal`);
      }
      assert.ok(ParkGeo.routeLength(pts) > 5);
      const steps = ParkGeo.directions(key);
      assert.ok(steps.length >= 3 && steps.at(-1).includes(key));
    }
  }
  // Vendi më i largët është dukshëm më larg se më i afërti — prandaj duhet navigimi
  const lens = ParkGeo.keys("B").map((k) => ParkGeo.routeLength(ParkGeo.route(k)));
  assert.ok(Math.max(...lens) > 3 * Math.min(...lens));
});

test("rruga e veturës: nga hyrja, nëpër rampat e ndërtesës, deri te çdo vend", () => {
  const H = ParkGeo.LEVEL_H;
  for (const lot of Object.values(LOTS)) {
    const d = ParkGeo.dims(lot);
    for (const key of ParkGeo.keys(lot.id)) {
      const p = ParkGeo.spotPos(key);
      const pts = ParkGeo.driveRoute(key);
      assert.deepEqual(pts[0], [d.spineX, 0, d.entryZ + 5], `${key}: nis te hyrja`);
      const end = pts[pts.length - 1];
      assert.ok(Math.abs(end[0] - p.x) < 1e-9 && Math.abs(end[1] - p.y) < 1e-9, `${key}: mbaron te vendi`);
      for (let i = 1; i < pts.length; i++) {
        const [dx, dy, dz] = [0, 1, 2].map((a) => Math.abs(pts[i][a] - pts[i - 1][a]));
        assert.ok(pts[i][1] >= pts[i - 1][1] - 1e-9, `${key}: vetura vetëm ngjitet`);
        // në kat: rrugë me kënde të drejta; ndryshe: pjesë e rampës (me ngjitje)
        if (dy < 1e-9) assert.ok(dx < 1e-9 || dz < 1e-9, `${key}: segmenti ${i} është diagonal`);
        assert.ok(dx + dy + dz > 0.01, `${key}: pikë e dyfishtë`);
      }
      // çdo kat i ndërmjetëm arrihet me rampë: gjatësia rritet me katin
      if (p.level > 0) assert.ok(ParkGeo.routeLength(pts) > p.level * Math.PI * ParkGeo.ramp(lot).r);
    }
  }

  // Parking 4: rampë gjysmërrethore jashtë anës së djathtë, me pjerrësi të butë
  const r = ParkGeo.ramp(LOTS.D);
  assert.ok(r && r.cx > ParkGeo.dims(LOTS.D).halfW);
  assert.ok(H / (Math.PI * r.r) < 0.2, "pjerrësia nën 20 %");
  const round = (pt) => pt.map((v) => +v.toFixed(6));
  assert.deepEqual(round(ParkGeo.rampPoint(LOTS.D, 0, 0)), round([r.cx, 0, r.zIn]));
  assert.deepEqual(round(ParkGeo.rampPoint(LOTS.D, 2, 1)), round([r.cx, 3 * H, r.zOut]));
  for (const id of ["A", "B", "C"]) assert.equal(ParkGeo.ramp(LOTS[id]), null, `${id}: pa rampë`);
  // në katet e sipërme korsia e fundit përshkohet DREJT rrugës kryesore
  assert.equal(ParkGeo.laneDir(LOTS.D, 0, 1), -1);
  assert.equal(ParkGeo.laneDir(LOTS.D, 0, 0), 1);
  assert.equal(ParkGeo.laneDir(LOTS.D, 1, 2), 1);

  // Nga një pozicion çfarëdo: rruga nis te vetura dhe mbetet në atë kat
  const from = [10, H, ParkGeo.aisleZ(LOTS.D, 0)];
  const same = ParkGeo.driveRoute("D-P60", from);
  assert.ok(same[0].every((v, i) => Math.abs(v - from[i]) < 1e-6));
  assert.ok(same.every((pt) => Math.abs(pt[1] - H) < 1e-9));
  // vetura e dalë nga rruga (p.sh. brenda një vendi) kthehet së pari te rruga
  const off = ParkGeo.spotPos("B-P1");
  const back = ParkGeo.driveRoute("B-P120", [off.x, 0, off.z]);
  assert.deepEqual(back[0], [off.x, 0, off.z]);
  assert.ok(Math.abs(back[1][2] - off.laneZ) < 1e-9, "pika e dytë është në korsi");
  // i njëjti vend, nga e njëjta korsi: rrugë e drejtpërdrejtë (pa u kthyer te rruga kryesore)
  const near = ParkGeo.spotPos("B-P3");
  const direct = ParkGeo.driveRoute("B-P3", [near.x + 8, 0, near.laneZ]);
  assert.ok(ParkGeo.routeLength(direct) < 8 + ParkGeo.SPOT_D);
});

test("parking i madh: gjendja përmban TË GJITHA qëndrimet aktive, jo vetëm të fundit", async () => {
  // 340 vetura në parkingjet online (më shumë se 300, sa ktheheshin më parë)
  const keys = [...ParkGeo.keys("B"), ...ParkGeo.keys("C"), ...ParkGeo.keys("D")].slice(0, 340);
  const plateOf = (i) => `09-${String(i).padStart(3, "0")}-ZZ`;
  for (const [i, key] of keys.entries()) {
    const r = await t.api("POST", "/api/qr/scan", { body: { code: key, plate: plateOf(i) } });
    assert.equal(r.status, 201, `${key}: ${JSON.stringify(r.json)}`);
  }
  // tri prej tyre largohen → kalojnë te historiku
  for (const i of [0, 150, 339]) {
    const r = await t.api("POST", `/api/my/parking/${keys[i]}/leave`, { body: { plate: plateOf(i) } });
    assert.equal(r.status, 200, `${keys[i]}: ${JSON.stringify(r.json)}`);
  }

  const state = (await t.api("GET", "/api/state")).json;
  const open = state.sessions.filter((s) => !s.end);
  assert.equal(open.length, 337);
  assert.equal(new Set(open.map((s) => s.key)).size, 337, "një qëndrim aktiv për vend");
  assert.equal(state.sessions.filter((s) => s.end).length, 3);
  assert.ok(!("id" in state.sessions[0]), "numri i brendshëm i qëndrimit s'del jashtë");
  // më të rejat të parat (vendi i fundit i parkuar ende aktiv është keys[338])
  assert.equal(open[0].key, keys[338]);
  assert.equal(open.at(-1).key, keys[1]);
  // çdo vend i zënë e ka veturën e vet te gjendja — paneli i adminit i gjen të gjitha
  const occupied = Object.keys(state.spots).filter((k) => state.spots[k].status === "occupied");
  assert.equal(occupied.length, 337);
  const parked = new Set(open.map((s) => s.key));
  assert.ok(occupied.every((k) => parked.has(k)));

  // vendet merren me faqe nga 200: dy faqe i mbulojnë të 390
  const p1 = (await t.api("GET", "/api/spots?limit=200&page=1")).json;
  const p2 = (await t.api("GET", "/api/spots?limit=200&page=2")).json;
  assert.equal(p1.total_pages, 2);
  assert.equal(new Set([...p1.data, ...p2.data].map((s) => s.spot_key)).size, 390);
});
