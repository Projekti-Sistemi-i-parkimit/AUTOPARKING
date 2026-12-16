"use strict";

// Fatura dhe pagesa e rezervimeve: shuma, QR-ja e faturës, pagesa online,
// pagesa kesh te admini dhe rregulli "pa pagesë rampa nuk hapet".

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");

let t;
before(async () => { t = await startTestServer(); });
after(() => t.close());

const hour = 3600_000;
const reserve = (body) => t.api("POST", "/api/reserve", { body });
const sensor = (spots) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots } });

test("tarifa publike dhe shuma e faturës (me orar: orë × tarifë · pa orar: fikse)", async () => {
  const cfg = await t.api("GET", "/api/config");
  assert.deepEqual(cfg.json.tariff, { rate_cents: 100, open_cents: 300, currency: "EUR" });

  const open = await reserve({ key: "B-P1", open_ended: true, plate: "07-100-AA" });
  assert.equal(open.status, 201);
  assert.equal(open.json.amount_cents, 300);
  assert.equal(open.json.paid, false);
  assert.match(open.json.invoice_no, /^F-\d{4}-\d{5}$/);

  // 2 orë e 30 min → 3 orë të faturuara
  const timed = await reserve({ key: "B-P2", end: Date.now() + 2.5 * hour, plate: "07-100-AA" });
  assert.equal(timed.json.amount_cents, 300);
  const short = await reserve({ key: "B-P3", end: Date.now() + 20 * 60_000, plate: "07-100-AA" });
  assert.equal(short.json.amount_cents, 100, "minimumi 1 orë");

  // QR-ja e rezervimit hap faturën
  const inv = await t.api("GET", `/api/reservation/${timed.json.token}`);
  assert.equal(inv.json.invoice.no, timed.json.invoice_no);
  assert.equal(inv.json.invoice.amount_cents, 300);
  assert.equal(inv.json.invoice.hours, 3);
  assert.equal(inv.json.invoice.paid, false);
  assert.equal(inv.json.invoice.paid_at, null);

  const mine = await t.api("GET", "/api/my/reservations?plate=07-100-AA");
  assert.equal(mine.json.data.length, 3);
  assert.ok(mine.json.data.every((r) => r.paid === false && r.amount_cents > 0 && r.invoice_no));
});

test("pagesa online: idempotente, shënon metodën dhe hap rampën e parkingut online", async () => {
  const r = await reserve({ key: "C-P1", open_ended: true, plate: "07-200-BB" });
  const tk = r.json.token;

  // Pa pagesë: as check-in me QR, as "Parko këtu" nuk e hapin rampën
  assert.equal((await t.api("POST", `/api/reservation/${tk}/checkin`)).status, 402);
  const park = await t.api("POST", "/api/qr/scan", { body: { code: "C-P1", plate: "07-200-BB" } });
  assert.equal(park.status, 402);
  assert.match(park.json.error, /Fatura/);
  assert.equal((await t.api("GET", "/api/spots/C-P1")).json.status, "free");
  assert.equal((await t.api("GET", "/api/state")).json.res.find((x) => x.key === "C-P1").paid, false);

  const pay = await t.api("POST", `/api/reservation/${tk}/pay`, { body: { method: "ebanking" } });
  assert.equal(pay.status, 200);
  assert.equal(pay.json.invoice.paid, true);
  assert.equal(pay.json.invoice.method, "ebanking");
  assert.ok(pay.json.invoice.paid_at);
  assert.equal((await t.api("GET", "/api/state")).json.res.find((x) => x.key === "C-P1").paid, true);

  // Pagesa e dytë s'ndryshon asgjë
  const again = await t.api("POST", `/api/reservation/${tk}/pay`, { body: { method: "card" } });
  assert.equal(again.status, 200);
  assert.equal(again.json.invoice.method, "ebanking");
  assert.equal(again.json.invoice.paid_at, pay.json.invoice.paid_at);

  // Tani rampa hapet
  const ok = await t.api("POST", "/api/qr/scan", { body: { code: "C-P1", plate: "07-200-BB" } });
  assert.equal(ok.status, 201);
  assert.equal((await t.api("GET", `/api/reservation/${tk}`)).json.status, "active");

  assert.equal((await t.api("POST", "/api/reservation/rt_nukekziston12345/pay")).status, 404);
});

test("rezervimi i anuluar s'ka faturë për të paguar", async () => {
  const r = await reserve({ key: "C-P2", open_ended: true, plate: "07-300-CC" });
  await t.api("POST", `/api/reservation/${r.json.token}/cancel`);
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/pay`)).status, 409);
});

test("maketa fizike: rezervim i papaguar → vetura mbetet e paverifikuar derisa paguhet", async () => {
  await sensor([{ key: "A-P1", status: "free", cm: 9 }]);
  const r = await reserve({ key: "A-P1", open_ended: true, plate: "07-400-DD" });
  assert.equal(r.status, 201);

  // Vetura parkon pa paguar → barriera e daljes NUK hapet (i paverifikuar);
  // sensori vetëm s'e aktivizon rezervimin (s'dihet kush parkoi)
  await sensor([{ key: "A-P1", status: "occupied", cm: 2 }]);
  let state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P1"].status, "occupied");
  assert.equal(state.spots["A-P1"].verified, false);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.status, "reserved");

  // Rezervuesi e skanon QR-në e vendit: njihet (rezervimi bëhet aktiv), por
  // skanimi nuk e zëvendëson pagesën → 402 dhe vendi mbetet i paverifikuar
  const scan = await t.api("POST", "/api/qr/scan", { body: { code: "A-P1", plate: "07-400-DD" } });
  assert.equal(scan.status, 402);
  assert.equal(scan.json.code, "unpaid");
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.status, "active");
  state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P1"].verified, false);
  assert.equal(state.spots["A-P1"].due, true, "ura e Arduino-s e di që pritet pagesa");

  // Një shofer tjetër s'e merr dot vendin e rezervuar: «ndërro vendin»
  const other = await t.api("POST", "/api/qr/scan", { body: { code: "A-P1", plate: "07-999-ZZ" } });
  assert.equal(other.status, 409);
  assert.equal(other.json.code, "spot_reserved");
  assert.equal((await t.api("GET", "/api/state")).json.spots["A-P1"].verified, false);

  // Pagesa e verifikon menjëherë qëndrimin → dalja hapet
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/pay`)).status, 200);
  state = (await t.api("GET", "/api/state")).json;
  assert.equal(state.spots["A-P1"].verified, true);
  assert.equal(state.spots["A-P1"].due, undefined);

  await sensor([{ key: "A-P1", status: "free", cm: 9 }]);
  const done = await t.api("GET", `/api/reservation/${r.json.token}`);
  assert.equal(done.json.status, "completed");
  assert.equal(done.json.invoice.paid, true);
});

test("admini: lista e faturave, totalet dhe pagesa kesh", async () => {
  const admin = await t.adminLogin();
  const r = await reserve({ key: "D-P1", end: Date.now() + 2 * hour, plate: "07-500-EE" });

  assert.equal((await t.api("GET", "/api/admin/invoices")).status, 401);
  const before = await t.api("GET", "/api/admin/invoices", { token: admin });
  assert.equal(before.status, 200);
  const row = before.json.data.find((x) => x.key === "D-P1");
  assert.equal(row.amount_cents, 200);
  assert.equal(row.paid, false);
  assert.equal(row.invoice_no, r.json.invoice_no);
  assert.ok(before.json.totals.due_cents >= 200);

  const list = await t.api("GET", "/api/admin/reservations", { token: admin });
  const res = list.json.data.find((x) => x.key === "D-P1");
  assert.equal(res.paid, false);

  assert.equal((await t.api("POST", `/api/admin/reservations/${res.id}/pay`)).status, 401);
  const pay = await t.api("POST", `/api/admin/reservations/${res.id}/pay`, { token: admin });
  assert.equal(pay.status, 200);
  assert.equal(pay.json.method, "cash");

  const after = await t.api("GET", "/api/admin/invoices", { token: admin });
  assert.equal(after.json.data.find((x) => x.key === "D-P1").paid, true);
  assert.equal(after.json.totals.paid_cents, before.json.totals.paid_cents + 200);
  assert.equal(after.json.totals.due_cents, before.json.totals.due_cents - 200);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.invoice.method, "cash");

  assert.equal((await t.api("POST", "/api/admin/reservations/999999/pay", { token: admin })).status, 404);
  assert.equal((await t.api("POST", "/api/admin/reservations/abc/pay", { token: admin })).status, 400);
});

test("tarifa 0 → rezervimi është falas dhe rampa hapet pa pagesë", async () => {
  const free = await startTestServer({ reservationRateCents: 0, reservationOpenCents: 0 });
  try {
    const r = await free.api("POST", "/api/reserve", { body: { key: "B-P5", open_ended: true, plate: "07-600-FF" } });
    assert.equal(r.json.amount_cents, 0);
    assert.equal(r.json.paid, true);
    assert.equal((await free.api("POST", `/api/reservation/${r.json.token}/checkin`)).status, 200);
  } finally {
    free.close();
  }
});
