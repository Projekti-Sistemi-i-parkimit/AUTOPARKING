"use strict";

// Rregullat e maketës fizike (Parking 1) për QR-kodet e 6 vendeve:
//   1. vetura verifikohet VETËM me skanimin e QR-kodit të vendit;
//   2. vendi i rezervuar: rezervuesi verifikohet me skanim, kushdo tjetër
//      merr njoftimin «vendi është i rezervuar — ndërro vendin e parkimit»;
//   3. ura e Arduino-s merr nga /api/state gjithçka që i duhet për barrierën
//      e daljes dhe për LCD-në (verified / res / due) dhe ngjarjen qr_denied.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");

let t;
const events = []; // ngjarjet SSE të transmetuara nga serveri
before(async () => {
  t = await startTestServer();
  const hub = t.app.locals.hub;
  const original = hub.broadcast.bind(hub);
  hub.broadcast = (event, data, key) => { events.push({ event, data }); return original(event, data, key); };
});
after(() => t.close());

const sensor = (spots) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots } });
const scan = (code, plate, token) => t.api("POST", "/api/qr/scan", { token, body: { code, plate } });
const state = async () => (await t.api("GET", "/api/state")).json;
const occupied = (key) => ({ key, status: "occupied", cm: 2 });
const free = (key) => ({ key, status: "free", cm: 9 });

test("pa skanim vetura mbetet e paverifikuar; skanimi e verifikon; largimi e pastron", async () => {
  await sensor([free("A-P1"), free("A-P2"), free("A-P3"), free("A-P4"), free("A-P5"), free("A-P6")]);

  await sensor([occupied("A-P1")]);
  assert.equal((await state()).spots["A-P1"].verified, false, "pa QR → barriera e daljes s'hapet");

  const ok = await scan("A-P1", "10-100-AA");
  assert.equal(ok.status, 201);
  assert.equal(ok.json.state, "parked");
  assert.equal((await state()).spots["A-P1"].verified, true);
  // hartat marrin menjëherë "QR ✓" dhe ura merr komandën S1
  assert.ok(events.some((e) => e.event === "spot_update" && e.data.key === "A-P1" && e.data.verified === true));
  assert.ok(events.some((e) => e.event === "qr_scan" && e.data.key === "A-P1" && e.data.state === "parked"));

  await sensor([free("A-P1")]);
  assert.equal((await state()).spots["A-P1"].verified, false);
});

test("vend i rezervuar: skanimi i një shoferi tjetër refuzohet me «ndërro vendin e parkimit»", async () => {
  const r = await t.api("POST", "/api/reserve", { body: { key: "A-P2", open_ended: true, plate: "10-200-BB" } });
  assert.equal(r.status, 201);
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/pay`)).status, 200);

  // Dikush tjetër parkon në vendin e rezervuar…
  await sensor([occupied("A-P2")]);
  let s = await state();
  assert.equal(s.spots["A-P2"].verified, false);
  assert.ok(s.res.some((x) => x.key === "A-P2" && x.paid === true), "rezervimi mbetet në pritje të rezervuesit");

  // …dhe e skanon QR-kodin: NUK verifikohet, merr njoftimin
  events.length = 0;
  const no = await scan("A-P2", "10-299-ZZ");
  assert.equal(no.status, 409);
  assert.equal(no.json.code, "spot_reserved");
  assert.equal(no.json.key, "A-P2");
  assert.match(no.json.error, /rezervuar/);
  assert.match(no.json.error, /ndërro vendin/);
  assert.ok(Array.isArray(no.json.free), "kthehen vendet e lira ku mund të shkojë");
  assert.ok(no.json.free.includes("A-P3") && !no.json.free.includes("A-P2"));
  assert.ok(no.json.free.every((k) => k.startsWith("A-")), "vetëm vende të të njëjtit parking");

  s = await state();
  assert.equal(s.spots["A-P2"].verified, false, "skanimi i refuzuar s'e verifikon vendin");
  const spot = (await t.api("GET", "/api/spots/A-P2")).json;
  assert.equal(spot.active_session.plate, "-", "qëndrimi s'lidhet me shoferin e refuzuar");
  assert.equal((await t.api("GET", "/api/qr/find?plate=10-299-ZZ")).status, 404, "asnjë skanim s'u regjistrua");

  // Ura e Arduino-s njoftohet (LCD: «P2 I REZERVUAR / Ndrro vendin!») dhe
  // refuzimi shfaqet te ngjarjet e adminit — pa targë (lista është publike)
  assert.ok(events.some((e) => e.event === "qr_denied" && e.data.key === "A-P2" && e.data.reason === "reserved"));
  const denied = await t.api("GET", "/api/events?type=denied");
  const row = denied.json.data.find((e) => /A-P2/.test(e.details || ""));
  assert.ok(row && /rezervuar/.test(row.details));
  assert.equal(row.plate, null);

  // I njëjti refuzim i përsëritur menjëherë nuk e mbush listën e ngjarjeve
  await scan("A-P2", "10-299-ZZ");
  const again = await t.api("GET", "/api/events?type=denied");
  assert.equal(again.json.total, denied.json.total);

  // Shoferi zhvendoset te një vend i lirë dhe e skanon atë → verifikohet
  await sensor([free("A-P2"), occupied("A-P3")]);
  const moved = await scan("A-P3", "10-299-ZZ");
  assert.equal(moved.status, 201);
  assert.equal((await state()).spots["A-P3"].verified, true);
  await sensor([free("A-P3")]);

  // Rezervuesi vjen, parkon dhe skanon → rezervimi aktivizohet
  await sensor([occupied("A-P2")]);
  const mine = await scan("A-P2", "10-200-BB");
  assert.equal(mine.status, 201);
  assert.equal(mine.json.reservation, "activated");
  assert.equal((await state()).spots["A-P2"].verified, true);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.status, "active");

  // Edhe tani një i tretë s'e merr dot vendin
  assert.equal((await scan("A-P2", "10-298-YY")).json.code, "spot_reserved");
  await sensor([free("A-P2")]);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.status, "completed");
});

test("rezervuesi me llogari njihet nga llogaria, edhe kur rezervimi ka targë tjetër", async () => {
  const token = await t.visitorLogin("Arta", "10-300-CC");
  const r = await t.api("POST", "/api/reserve", { token, body: { key: "A-P3", open_ended: true, plate: "10-301-CC" } });
  assert.equal(r.status, 201);
  await t.api("POST", `/api/reservation/${r.json.token}/pay`);

  await sensor([occupied("A-P3")]);
  // mysafir me targë tjetër → refuzohet; llogaria e rezervuesit → pranohet
  assert.equal((await scan("A-P3", "10-399-ZZ")).status, 409);
  const ok = await t.api("POST", "/api/qr/scan", { token, body: { code: "A-P3" } });
  assert.equal(ok.status, 201);
  assert.equal((await state()).spots["A-P3"].verified, true);
  await sensor([free("A-P3")]);
});

test("skanimi PARA parkimit: rezervuesi mbetet në pritje dhe verifikohet kur sensori sheh veturën", async () => {
  const r = await t.api("POST", "/api/reserve", { body: { key: "A-P4", open_ended: true, plate: "10-400-DD" } });
  await t.api("POST", `/api/reservation/${r.json.token}/pay`);

  // Një i huaj s'mund ta "rezervojë" me para-skanim vendin e rezervuar
  const stranger = await scan("A-P4", "10-499-ZZ");
  assert.equal(stranger.status, 409);
  assert.equal(stranger.json.code, "spot_reserved");

  const pre = await scan("A-P4", "10-400-DD");
  assert.equal(pre.status, 201);
  assert.equal(pre.json.state, "pending");

  await sensor([occupied("A-P4")]);
  assert.equal((await state()).spots["A-P4"].verified, true);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.status, "active");
  await sensor([free("A-P4")]);
});

test("rezervim i PAPAGUAR: rezervuesi njihet me skanim, por dalja pret pagesën (due)", async () => {
  const r = await t.api("POST", "/api/reserve", { body: { key: "A-P5", open_ended: true, plate: "10-500-EE" } });
  assert.equal(r.json.paid, false);

  // pa pagesë, para-skanimi nuk mbahet në pritje
  const pre = await scan("A-P5", "10-500-EE");
  assert.equal(pre.status, 402);
  assert.equal(pre.json.code, "unpaid");

  await sensor([occupied("A-P5")]);
  let s = await state();
  assert.equal(s.spots["A-P5"].verified, false);
  assert.equal(s.spots["A-P5"].due, undefined, "ende s'dihet a është rezervuesi");
  assert.ok(s.res.some((x) => x.key === "A-P5" && x.paid === false));

  const mine = await scan("A-P5", "10-500-EE");
  assert.equal(mine.status, 402);
  s = await state();
  assert.equal(s.spots["A-P5"].verified, false);
  assert.equal(s.spots["A-P5"].due, true);
  assert.ok(!s.res.some((x) => x.key === "A-P5"), "rezervimi u aktivizua (s'është më në pritje)");

  events.length = 0;
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/pay`)).status, 200);
  s = await state();
  assert.equal(s.spots["A-P5"].verified, true);
  assert.equal(s.spots["A-P5"].due, undefined);
  assert.ok(events.some((e) => e.event === "reservation" && e.data.key === "A-P5" && e.data.action === "paid"));
  await sensor([free("A-P5")]);
});

test("vetura e verifikuar PARA fillimit të një rezervimi s'trajtohet si ndërhyrëse", async () => {
  await sensor([occupied("A-P6")]);
  assert.equal((await scan("A-P6", "10-600-FF")).status, 201);

  // Rezervimi i dikujt tjetër bëhet aktual ndërsa vetura është ende aty
  // (futet drejt në databazë: API-ja s'lejon rezervim "tani" mbi vend të zënë)
  const spotId = t.db.prepare("SELECT id FROM spots WHERE spot_key = 'A-P6'").get().id;
  const now = Date.now();
  t.db.prepare(
    `INSERT INTO reservations (spot_id, visitor_name, plate, created_at, starts_at, until, status, amount_cents, paid_at)
     VALUES (?, 'Tjetri', '10-699-ZZ', ?, ?, ?, 'reserved', 100, ?)`
  ).run(spotId, now - 5000, now - 1000, now + 3600_000, now - 4000);

  // i njëjti shofer e rihap QR-në → pranohet; vendi mbetet i verifikuar
  const again = await scan("A-P6", "10-600-FF");
  assert.equal(again.status, 201);
  assert.equal((await state()).spots["A-P6"].verified, true);

  // sensori "e humb" veturën për një çast → verifikimi vazhdon
  await sensor([free("A-P6")]);
  await sensor([occupied("A-P6")]);
  assert.equal((await state()).spots["A-P6"].verified, true);

  // një i tretë refuzohet si zakonisht
  assert.equal((await scan("A-P6", "10-698-YY")).json.code, "spot_reserved");
  await sensor([free("A-P6")]);
});

test("telefon i panjohur (pa targë): te vendi i rezervuar njoftimi del menjëherë, përndryshe kërkohet targa", async () => {
  const anon = (code) => t.api("POST", "/api/qr/scan", { body: { code } });

  // vend pa rezervim → pa targë s'ka çfarë të ruhet
  assert.equal((await anon("A-P1")).status, 400);

  const r = await t.api("POST", "/api/reserve", { body: { key: "A-P1", open_ended: true, plate: "10-800-HH" } });
  assert.equal(r.status, 201);
  await sensor([occupied("A-P1")]);

  events.length = 0;
  const before = (await t.api("GET", "/api/events?type=denied")).json.total;
  const no = await anon("A-P1");
  assert.equal(no.status, 409);
  assert.equal(no.json.code, "spot_reserved");
  assert.match(no.json.error, /ndërro vendin/);
  assert.ok(Array.isArray(no.json.free) && no.json.free.length > 0 && !no.json.free.includes("A-P1"));
  assert.ok(events.some((e) => e.event === "qr_denied" && e.data.key === "A-P1" && e.data.reason === "reserved"));
  assert.equal((await t.api("GET", "/api/events?type=denied")).json.total, before + 1);
  assert.equal((await state()).spots["A-P1"].verified, false, "asgjë s'u verifikua");

  // rezervuesi e hap të njëjtën QR dhe shkruan targën e vet → pranohet
  await t.api("POST", `/api/reservation/${r.json.token}/pay`);
  const mine = await scan("A-P1", "10-800-HH");
  assert.equal(mine.status, 201);
  assert.equal((await state()).spots["A-P1"].verified, true);
  await sensor([free("A-P1")]);

  // kod i panjohur pa targë → 400 si më parë; parkingjet online s'kanë QR vendi
  assert.equal((await anon("ZZ-P9")).status, 400);
  await t.api("POST", "/api/reserve", { body: { key: "B-P101", open_ended: true, plate: "10-801-HH" } });
  assert.equal((await anon("B-P101")).status, 400);
});

test("parkingjet online: vendi i rezervuar nga dikush tjetër kthen të njëjtin kod gabimi", async () => {
  await t.api("POST", "/api/reserve", { body: { key: "B-P100", open_ended: true, plate: "10-700-GG" } });
  const no = await scan("B-P100", "10-799-ZZ");
  assert.equal(no.status, 409);
  assert.equal(no.json.code, "spot_reserved");
  assert.equal((await t.api("GET", "/api/spots/B-P100")).json.status, "free");
});
