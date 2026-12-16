"use strict";

// Rrjedha e re: llogaria e vizitorit (emër opsional + telefon + targë),
// "Parkova këtu" me QR, "Parkimi im" dhe verifikimi për barrierën e daljes.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");

let t;
before(async () => { t = await startTestServer(); });
after(() => t.close());

const login = (body) => t.api("POST", "/api/login", { body });

test("regjistrimi kërkon telefon + targë; emri është opsional", async () => {
  assert.equal((await login({ plate: "01-111-AA" })).status, 400, "pa telefon → 400");
  assert.equal((await login({ phone: "044 100 100" })).status, 400, "pa targë → 400");
  assert.equal((await login({ phone: "abc", plate: "01-111-AA" })).status, 400, "telefon i pavlefshëm → 400");

  const r = await login({ phone: "044 100-100", plate: "01-111-aa" });
  assert.equal(r.status, 201);
  assert.equal(r.json.created, true);
  assert.equal(r.json.name, "");
  assert.equal(r.json.phone, "044100100"); // i normalizuar
  assert.equal(r.json.plate, "01-111-AA");
  assert.ok(r.json.token.startsWith("vt_"));
});

test("i njëjti telefon = e njëjta llogari; targë tjetër refuzohet me 409", async () => {
  const again = await login({ phone: "044100100", plate: "01-111-AA", name: "Arta" });
  assert.equal(again.status, 201);
  assert.equal(again.json.created, false);
  assert.equal(again.json.name, "Arta");

  const wrong = await login({ phone: "044100100", plate: "09-999-ZZ" });
  assert.equal(wrong.status, 409);
});

test("GET/PUT /api/me: llogaria njihet nga token-i dhe targa ndryshohet", async () => {
  const { token } = (await login({ phone: "044200200", plate: "02-222-BB", name: "Beni" })).json;
  const me = await t.api("GET", "/api/me", { token });
  assert.deepEqual(me.json, { name: "Beni", phone: "044200200", plate: "02-222-BB" });

  const upd = await t.api("PUT", "/api/me", { token, body: { plate: "02-333-cc" } });
  assert.equal(upd.status, 200);
  assert.equal(upd.json.plate, "02-333-CC");

  // telefoni i një llogarie tjetër nuk merret dot
  const clash = await t.api("PUT", "/api/me", { token, body: { phone: "044100100" } });
  assert.equal(clash.status, 409);

  assert.equal((await t.api("GET", "/api/me")).status, 401);
});

test("rezervimi merr të dhënat e llogarisë; targa mund të ndryshohet për atë rezervim", async () => {
  const { token } = (await login({ phone: "044300300", plate: "03-333-CC", name: "Cena" })).json;
  const end = Date.now() + 3600_000;

  const def = await t.api("POST", "/api/reserve", { token, body: { key: "D-P1", end } });
  assert.equal(def.status, 201);
  assert.equal(def.json.plate, "03-333-CC");
  assert.equal(def.json.phone, "044300300");
  assert.equal(def.json.name, "Cena");

  const other = await t.api("POST", "/api/reserve", { token, body: { key: "D-P2", end, plate: "07-777-xx" } });
  assert.equal(other.status, 201);
  assert.equal(other.json.plate, "07-777-XX");

  const mine = await t.api("GET", "/api/my/reservations", { token });
  assert.equal(mine.json.data.length, 2);

  // paneli i adminit sheh kontaktin e rezervuesit
  const admin = await t.adminLogin();
  const list = await t.api("GET", "/api/admin/reservations", { token: admin });
  const row = list.json.data.find((r) => r.key === "D-P2");
  assert.equal(row.phone, "044300300");
  assert.equal(row.plate, "07-777-XX");
});

test("Parkova këtu (vend online): skanimi e zë vendin dhe shfaqet te parkimi im", async () => {
  const { token } = (await login({ phone: "044400400", plate: "04-444-DD" })).json;

  const scan = await t.api("POST", "/api/qr/scan", { token, body: { code: "b-p20" } });
  assert.equal(scan.status, 201);
  assert.equal(scan.json.key, "B-P20");
  assert.equal(scan.json.plate, "04-444-DD"); // targa e llogarisë, pa e shkruar
  assert.equal(scan.json.state, "parked");

  const spot = await t.api("GET", "/api/spots/B-P20");
  assert.equal(spot.json.status, "occupied");
  assert.equal(spot.json.active_session.verified, true);

  const my = await t.api("GET", "/api/my/parking", { token });
  assert.equal(my.json.data.length, 1);
  assert.equal(my.json.data[0].key, "B-P20");
  assert.ok(my.json.data[0].verified_at);

  // dikush tjetër s'mund ta marrë të njëjtin vend
  const other = (await login({ phone: "044400401", plate: "04-555-EE" })).json.token;
  assert.equal((await t.api("POST", "/api/qr/scan", { token: other, body: { code: "B-P20" } })).status, 409);

  // vetura u zhvendos: vendi i vjetër lirohet vetë
  const moved = await t.api("POST", "/api/qr/scan", { token, body: { code: "B-P21" } });
  assert.deepEqual(moved.json.moved_from, ["B-P20"]);
  assert.equal((await t.api("GET", "/api/spots/B-P20")).json.status, "free");

  // "Po largohem" liron vendin
  const leave = await t.api("POST", "/api/my/parking/B-P21/leave", { token });
  assert.equal(leave.status, 200);
  assert.equal(leave.json.freed, true);
  assert.equal((await t.api("GET", "/api/spots/B-P21")).json.status, "free");
  assert.equal((await t.api("GET", "/api/my/parking", { token })).json.data.length, 0);
});

test("vendi i rezervuar nga dikush tjetër s'mund të zihet me skanim", async () => {
  const owner = (await login({ phone: "044500500", plate: "05-555-FF" })).json.token;
  const intruder = (await login({ phone: "044500501", plate: "05-666-GG" })).json.token;
  const reserved = await t.api("POST", "/api/reserve", { token: owner, body: { key: "C-P20", open_ended: true } });

  assert.equal((await t.api("POST", "/api/qr/scan", { token: intruder, body: { code: "C-P20" } })).status, 409);

  // rezervuesi vetë, por pa paguar faturën → rampa s'hapet (402)
  const unpaid = await t.api("POST", "/api/qr/scan", { token: owner, body: { code: "C-P20" } });
  assert.equal(unpaid.status, 402);
  assert.equal((await t.api("GET", "/api/spots/C-P20")).json.status, "free");
  assert.equal((await t.api("POST", `/api/reservation/${reserved.json.token}/pay`)).status, 200);

  // pas pagesës rezervuesi e zë me skanim → rezervimi bëhet aktiv
  const mine = await t.api("POST", "/api/qr/scan", { token: owner, body: { code: "C-P20" } });
  assert.equal(mine.status, 201);
  const res = await t.api("GET", "/api/my/reservations", { token: owner });
  assert.equal(res.json.data.find((r) => r.key === "C-P20").status, "active");
});

test("Parking 1 (sensorë): skanimi e VERIFIKON vendin e zënë nga sensori", async () => {
  const { token } = (await login({ phone: "044600600", plate: "06-666-HH", name: "Hana" })).json;

  // sensori raporton veturën — askush s'e ka skanuar ende QR-në
  await t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: [{ key: "A-P2", status: "occupied", cm: 2 }] } });
  let state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P2"].status, "occupied");
  assert.equal(state.spots["A-P2"].verified, false, "pa skanim → i paverifikuar (barriera s'hapet)");

  const scan = await t.api("POST", "/api/qr/scan", { token, body: { code: "A-P2" } });
  assert.equal(scan.status, 201);
  assert.equal(scan.json.state, "parked");
  assert.equal(scan.json.has_sensor, true);

  state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P2"].verified, true);
  const my = await t.api("GET", "/api/my/parking", { token });
  assert.equal(my.json.data[0].key, "A-P2");

  // një shofer tjetër s'mund ta "vjedhë" vendin e verifikuar
  const other = (await login({ phone: "044600601", plate: "06-777-II" })).json.token;
  assert.equal((await t.api("POST", "/api/qr/scan", { token: other, body: { code: "A-P2" } })).status, 409);

  // vetura largohet → qëndrimi mbyllet, verifikimi zhduket
  await t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: [{ key: "A-P2", status: "free", cm: 8 }] } });
  state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P2"].verified, false);
  assert.equal((await t.api("GET", "/api/my/parking", { token })).json.data.length, 0);
});

test("Parking 1: skanimi PARA se sensori ta shohë veturën mbetet në pritje dhe lidhet më pas", async () => {
  const { token } = (await login({ phone: "044700700", plate: "07-700-JJ" })).json;
  await t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: [{ key: "A-P5", status: "free", cm: 8 }] } });

  const scan = await t.api("POST", "/api/qr/scan", { token, body: { code: "A-P5" } });
  assert.equal(scan.json.state, "pending");
  const pending = await t.api("GET", "/api/my/parking", { token });
  assert.equal(pending.json.data.length, 0);
  assert.equal(pending.json.pending.key, "A-P5");

  await t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: [{ key: "A-P5", status: "occupied", cm: 2 }] } });
  const state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P5"].verified, true);
  const my = await t.api("GET", "/api/my/parking", { token });
  assert.equal(my.json.data[0].key, "A-P5");
  assert.equal(my.json.pending, null);
});

test("ura raporton dalje të refuzuar (denied) dhe parking plot (full)", async () => {
  const denied = await t.api("POST", "/api/events", {
    apiKey: t.bridgeKey,
    body: { type: "denied", details: "A-P3" },
  });
  assert.equal(denied.status, 201);
  assert.equal(denied.json.details, "A-P3");
  assert.equal((await t.api("POST", "/api/events", { apiKey: t.bridgeKey, body: { type: "full" } })).status, 201);

  const list = await t.api("GET", "/api/events?type=denied");
  assert.equal(list.json.total, 1);
  assert.equal(list.json.data[0].details, "A-P3");
});

test("GET /api/admin/network kërkon admin dhe kthen listë adresash", async () => {
  assert.equal((await t.api("GET", "/api/admin/network")).status, 401);
  const admin = await t.adminLogin();
  const r = await t.api("GET", "/api/admin/network", { token: admin });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.lan_urls));
});
