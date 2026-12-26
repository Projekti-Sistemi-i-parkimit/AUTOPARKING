"use strict";

// Përdorimi PA regjistrim (mysafir, vetëm me targë), rezervimet te maketa
// fizike (Parking 1) dhe gjendja e dy barrierave (hyrje + dalje).

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");

let t;
before(async () => { t = await startTestServer(); });
after(() => t.close());

const hour = 3600_000;

test("mysafiri rezervon vetëm me targë dhe e anulon me token-in e rezervimit", async () => {
  const r = await t.api("POST", "/api/reserve", { body: { key: "C-P1", open_ended: true, plate: "05-100-aa" } });
  assert.equal(r.status, 201);
  assert.equal(r.json.plate, "05-100-AA");
  assert.equal(r.json.phone, null);
  assert.equal(r.json.name, "Vizitor");
  assert.ok(r.json.token.startsWith("rt_"));

  // "Rezervimet e mia" pa llogari: sipas targës
  const mine = await t.api("GET", "/api/my/reservations?plate=05-100-AA");
  assert.equal(mine.status, 200);
  assert.equal(mine.json.data.length, 1);
  assert.equal(mine.json.data[0].key, "C-P1");
  assert.equal((await t.api("GET", "/api/my/reservations")).status, 400, "pa targë → 400");

  // DELETE kërkon llogari; mysafiri anulon me token
  assert.equal((await t.api("DELETE", "/api/reserve/C-P1")).status, 401);
  const unpaid = await t.api("POST", `/api/reservation/${r.json.token}/cancel`);
  assert.deepEqual([unpaid.status, unpaid.json.code], [402, "cancel_unpaid"], "koha ka filluar → së pari pagesa");
  const c = await t.api("POST", `/api/reservation/${r.json.token}/cancel`, { body: { method: "card" } });
  assert.equal(c.status, 200);
  assert.equal(c.json.status, "cancelled");
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/cancel`)).status, 200, "idempotent");
  assert.ok(!(await t.api("GET", "/api/state")).json.res.some((x) => x.key === "C-P1"));
});

test("mysafiri: telefoni/emri opsionalë ruhen; kufiri 3 rezervime për targë", async () => {
  const start = Date.now() + 30 * hour;
  for (let i = 0; i < 3; i++) {
    const r = await t.api("POST", "/api/reserve", {
      body: { key: `C-P${5 + i}`, start, end: start + hour, plate: "05-200-BB", phone: "044 555 666", name: "Lira" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.json.name, "Lira");
    assert.equal(r.json.phone, "044555666");
  }
  const fourth = await t.api("POST", "/api/reserve", { body: { key: "C-P9", start, end: start + hour, plate: "05-200-BB" } });
  assert.equal(fourth.status, 409);
  // targë tjetër nuk preket nga kufiri
  const other = await t.api("POST", "/api/reserve", { body: { key: "C-P9", start, end: start + hour, plate: "05-201-BB" } });
  assert.equal(other.status, 201);
});

test("mysafiri parkon, e gjen veturën dhe largohet — pa llogari", async () => {
  const scan = await t.api("POST", "/api/qr/scan", { body: { code: "B-P30", plate: "05-300-CC" } });
  assert.equal(scan.status, 201);
  assert.equal(scan.json.state, "parked");

  const my = await t.api("GET", "/api/my/parking?plate=05-300-cc");
  assert.equal(my.status, 200);
  assert.equal(my.json.data.length, 1);
  assert.equal(my.json.data[0].key, "B-P30");

  // targë e gabuar → 404; targa ime → vendi lirohet
  assert.equal((await t.api("POST", "/api/my/parking/B-P30/leave", { body: { plate: "05-999-ZZ" } })).status, 404);
  const leave = await t.api("POST", "/api/my/parking/B-P30/leave", { body: { plate: "05-300-CC" } });
  assert.equal(leave.status, 200);
  assert.equal(leave.json.freed, true);
  assert.equal((await t.api("GET", "/api/spots/B-P30")).json.status, "free");
});

test("llogaria i trashëgon rezervimet e bëra si mysafir me të njëjtën targë", async () => {
  const g = await t.api("POST", "/api/reserve", { body: { key: "C-P12", open_ended: true, plate: "05-400-DD" } });
  assert.equal(g.status, 201);
  const token = await t.visitorLogin("Mira", "05-400-DD");
  const mine = await t.api("GET", "/api/my/reservations", { token });
  assert.ok(mine.json.data.some((x) => x.key === "C-P12"));
  assert.equal((await t.api("DELETE", "/api/reserve/C-P12", { token, body: { method: "card" } })).status, 200);
});

test("Parking 1 (maketa): rezervuesi verifikohet me QR-kodin e vendit — sensori vetëm s'mjafton", async () => {
  const sensor = (spots) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots } });
  await sensor([{ key: "A-P4", status: "free", cm: 9 }]);

  const r = await t.api("POST", "/api/reserve", { body: { key: "A-P4", open_ended: true, plate: "05-500-EE", name: "Rina" } });
  assert.equal(r.status, 201);
  assert.equal(r.json.has_sensor, true);
  let state = (await t.api("GET", "/api/state")).json;
  assert.ok(state.res.some((x) => x.key === "A-P4" && x.start <= Date.now()), "shfaqet si i rezervuar tani");

  // Check-in/out me dorë nuk lejohen te maketa — bëhen me QR-në e vendit / sensorin
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/checkin`)).status, 409);
  assert.equal((await t.api("GET", "/api/spots/A-P4")).json.status, "free", "check-in s'e zë vendin fizik");

  // Fatura paguhet online (QR-ja e rezervimit) para se të vijë vetura
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/pay`)).status, 200);

  // Një veturë parkon: sensori s'e di KUSH është → rezervimi mbetet në pritje
  // dhe vendi i paverifikuar (barriera e daljes s'hapet pa skanim)
  await sensor([{ key: "A-P4", status: "occupied", cm: 2 }]);
  state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P4"].verified, false);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.status, "reserved");

  // Rezervuesi e skanon QR-kodin e vendit → rezervimi aktiv, vendi i verifikuar
  const scan = await t.api("POST", "/api/qr/scan", { body: { code: "A-P4", plate: "05-500-EE" } });
  assert.equal(scan.status, 201);
  assert.equal(scan.json.state, "parked");
  assert.equal(scan.json.reservation, "activated");
  state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P4"].verified, true);
  const info = await t.api("GET", `/api/reservation/${r.json.token}`);
  assert.equal(info.json.status, "active");
  assert.equal(info.json.has_sensor, true);
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/checkout`)).status, 409);

  // Vetura largohet → rezervimi përfundon
  await sensor([{ key: "A-P4", status: "free", cm: 9 }]);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.status, "completed");
});

test("dy barrierat: gjendja për hyrjen dhe daljen veç e veç", async () => {
  const post = (body) => t.api("POST", "/api/barrier", { apiKey: t.bridgeKey, body });
  let b = await post({ status: "open", gate: "in" });
  assert.equal(b.status, 200);
  assert.deepEqual(b.json.gates, { in: "open", out: "closed" });
  assert.equal(b.json.status, "open");

  b = await post({ status: "open", gate: "out" });
  assert.deepEqual(b.json.gates, { in: "open", out: "open" });
  assert.equal(b.json.changed, true, "ndryshimi i një barriere njoftohet edhe kur përmbledhja s'ndryshon");

  b = await post({ status: "closed", gate: "in" });
  assert.equal(b.json.status, "open", "dalja është ende e hapur");
  b = await post({ status: "closed", gate: "out" });
  assert.equal(b.json.status, "closed");

  const g = await t.api("GET", "/api/barrier");
  assert.equal(g.json.status, "closed");
  assert.deepEqual(g.json.gates, { in: "closed", out: "closed" });

  assert.equal((await post({ status: "open", gate: "anash" })).status, 400);

  // Admini i hap të dyja
  const admin = await t.adminLogin();
  await t.api("POST", "/api/admin/barrier", { token: admin, body: { status: "open" } });
  assert.deepEqual((await t.api("GET", "/api/barrier")).json.gates, { in: "open", out: "open" });
  await t.api("POST", "/api/admin/barrier", { token: admin, body: { status: "closed" } });
});
