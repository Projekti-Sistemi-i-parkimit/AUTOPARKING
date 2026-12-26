"use strict";

// Fatura dhe pagesa e rezervimeve: shuma, QR-ja e faturës, pagesa online,
// pagesa kesh te admini dhe rregulli "paguhet në fund, para daljes".

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");

let t;
before(async () => { t = await startTestServer(); });
after(() => t.close());

const hour = 3600_000;
const reserve = (body) => t.api("POST", "/api/reserve", { body });
const sensor = (spots) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots } });

test("tarifa publike dhe shuma e faturës (para hyrjes: vlerësim)", async () => {
  const cfg = await t.api("GET", "/api/config");
  assert.deepEqual(cfg.json.tariff, { rate_cents: 100, currency: "EUR" });

  const open = await reserve({ key: "B-P1", open_ended: true, plate: "07-100-AA" });
  assert.equal(open.status, 201);
  assert.equal(open.json.amount_cents, 100, "pa orar: së paku 1 orë");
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
  // Koha ka filluar: 3 orët ishin vlerësim, tani paguhet vetëm ora e nisur
  assert.equal(inv.json.invoice.amount_cents, 100);
  assert.equal(inv.json.invoice.hours, 1);
  assert.equal(inv.json.invoice.running, true);
  assert.equal(inv.json.invoice.paid, false);
  assert.equal(inv.json.invoice.paid_at, null);

  const mine = await t.api("GET", "/api/my/reservations?plate=07-100-AA");
  assert.equal(mine.json.data.length, 3);
  assert.ok(mine.json.data.every((r) => r.paid === false && r.amount_cents > 0 && r.invoice_no));
});

test("pagesa online: idempotente, shënon metodën; hyrja s'kërkon pagesë", async () => {
  const r = await reserve({ key: "C-P1", open_ended: true, plate: "07-200-BB" });
  const tk = r.json.token;

  // "Parko këtu" pa paguar: rampa e hyrjes hapet, fatura mbetet për në dalje
  const park = await t.api("POST", "/api/qr/scan", { body: { code: "C-P1", plate: "07-200-BB" } });
  assert.equal(park.status, 201);
  assert.equal((await t.api("GET", "/api/spots/C-P1")).json.status, "occupied");
  assert.equal((await t.api("GET", `/api/reservation/${tk}`)).json.status, "active");

  const pay = await t.api("POST", `/api/reservation/${tk}/pay`, { body: { method: "ebanking" } });
  assert.equal(pay.status, 200);
  assert.equal(pay.json.invoice.paid, true);
  assert.equal(pay.json.invoice.method, "ebanking");
  assert.ok(pay.json.invoice.paid_at);

  // Pagesa e dytë s'ndryshon asgjë
  const again = await t.api("POST", `/api/reservation/${tk}/pay`, { body: { method: "card" } });
  assert.equal(again.status, 200);
  assert.equal(again.json.invoice.method, "ebanking");
  assert.equal(again.json.invoice.paid_at, pay.json.invoice.paid_at);

  // Tani dalja hapet
  assert.equal((await t.api("POST", `/api/reservation/${tk}/checkout`)).status, 200);

  assert.equal((await t.api("POST", "/api/reservation/rt_nukekziston12345/pay")).status, 404);
});

const stayed = (plate, hours) => t.db.prepare("UPDATE reservations SET checked_in_at = ? WHERE plate = ?").run(Date.now() - hours * hour, plate);

test("koha reale: orari i planifikuar s'e ndryshon shumën; pas 15 minutash paguhen vetëm orët shtesë", async () => {
  const amount = async (tk) => (await t.api("GET", `/api/reservation/${tk}`)).json.invoice;
  // planifikoi 2 orë, ndenji 4 orë e gjysmë → 5 orë
  const long = (await reserve({ key: "C-P10", end: Date.now() + 2 * hour, plate: "07-240-LL" })).json;
  await t.api("POST", `/api/reservation/${long.token}/checkin`);
  stayed("07-240-LL", 4.5);
  assert.deepEqual([(await amount(long.token)).amount_cents, (await amount(long.token)).hours], [500, 5]);
  // planifikoi 5 orë, ndenji 40 minuta → 1 orë
  const short = (await reserve({ key: "C-P11", end: Date.now() + 5 * hour, plate: "07-240-SS" })).json;
  await t.api("POST", `/api/reservation/${short.token}/checkin`);
  stayed("07-240-SS", 40 / 60);
  assert.equal((await t.api("POST", `/api/reservation/${short.token}/pay`)).json.invoice.amount_cents, 100);
  assert.equal((await t.api("POST", `/api/reservation/${short.token}/checkout`)).status, 200);

  // pagoi 5 orë, por s'doli: pas dy orësh ka edhe orët shtesë
  await t.api("POST", `/api/reservation/${long.token}/pay`);
  assert.equal((await amount(long.token)).paid, true);
  t.db.prepare("UPDATE reservations SET checked_in_at = checked_in_at - ?, paid_at = paid_at - ? WHERE plate = '07-240-LL'").run(2 * hour, 2 * hour);
  const out = await t.api("POST", `/api/reservation/${long.token}/checkout`);
  assert.deepEqual([out.status, out.json.amount_cents], [402, 200]);
  await t.api("POST", `/api/reservation/${long.token}/pay`);
  assert.equal((await t.api("POST", `/api/reservation/${long.token}/checkout`)).status, 200);
  assert.equal((await amount(long.token)).amount_cents, 700, "fatura mban totalin");
});

test("«Po largohem» me rezervim: paguhet shuma e faturës, një herë, pastaj vendi lirohet", async () => {
  const plate = "07-210-BC", key = "C-P3";
  const tk = (await reserve({ key, open_ended: true, plate })).json.token;
  assert.equal((await t.api("POST", `/api/reservation/${tk}/checkin`)).status, 200);
  stayed(plate, 2.5);
  const mine = (await t.api("GET", `/api/my/parking?plate=${plate}`)).json.data[0];
  assert.deepEqual([mine.fee.covered, mine.fee.cents], [true, 300]);

  const blocked = await t.api("POST", `/api/my/parking/${key}/leave`, { body: { plate } });
  assert.deepEqual([blocked.status, blocked.json.code, blocked.json.amount_cents], [402, "session_unpaid", 300]);
  assert.equal((await t.api("GET", `/api/spots/${key}`)).json.status, "occupied");

  const pay = await t.api("POST", `/api/my/parking/${key}/pay`, { body: { plate, method: "ebanking" } });
  assert.equal(pay.json.paid_cents, 300);
  assert.equal((await t.api("POST", `/api/my/parking/${key}/pay`, { body: { plate } })).json.paid_cents, 0, "s'paguhet dy herë");
  assert.equal((await t.api("POST", `/api/my/parking/${key}/leave`, { body: { plate } })).status, 200);
  const done = (await t.api("GET", `/api/reservation/${tk}`)).json;
  assert.deepEqual([done.status, done.invoice.paid, done.invoice.method], ["completed", true, "ebanking"]);
  assert.equal((await t.api("GET", `/api/spots/${key}`)).json.status, "free");
});

test("pa pagesë s'ka dalje: as anulim, as check-out, as zhvendosje te një vend tjetër", async () => {
  const plate = "07-230-BE", key = "C-P5";
  const tk = (await reserve({ key, open_ended: true, plate })).json.token;
  await t.api("POST", `/api/reservation/${tk}/checkin`);
  assert.equal((await t.api("POST", `/api/reservation/${tk}/cancel`)).status, 409);
  assert.equal((await t.api("POST", `/api/reservation/${tk}/checkout`)).status, 402);
  const move = await t.api("POST", "/api/qr/scan", { body: { code: "C-P6", plate } });
  assert.deepEqual([move.status, move.json.code, move.json.key], [402, "session_unpaid", key]);
  assert.equal((await t.api("GET", `/api/reservation/${tk}`)).json.status, "active");
  assert.equal((await t.api("GET", "/api/spots/C-P6")).json.status, "free");

  assert.equal((await t.api("POST", `/api/reservation/${tk}/pay`)).status, 200);
  const ok = await t.api("POST", "/api/qr/scan", { body: { code: "C-P6", plate } });
  assert.deepEqual([ok.status, ok.json.moved_from], [201, [key]]);
});

test("vendi i liruar nga admini: fatura mbetet e papaguar, pa u numëruar dy herë", async () => {
  const token = await t.adminLogin(), plate = "07-220-BD";
  const tk = (await reserve({ key: "C-P4", open_ended: true, plate })).json.token;
  await t.api("POST", `/api/reservation/${tk}/checkin`);
  stayed(plate, 1.5);
  const due = async () => (await t.api("GET", "/api/admin/invoices", { token })).json.totals.due_cents;
  const before = await due();
  await t.api("POST", "/api/admin/spots/C-P4/status", { token, body: { status: "free" } });
  assert.equal(await due(), before);
  assert.equal(t.db.prepare("SELECT amount_cents FROM parking_sessions WHERE plate = ?").get(plate).amount_cents, null);
  assert.equal((await t.api("POST", `/api/reservation/${tk}/pay`)).status, 200, "paguhet edhe më vonë");
});

test("rezervimi i anuluar s'ka faturë për të paguar", async () => {
  const r = await reserve({ key: "C-P2", start: Date.now() + 5 * hour, open_ended: true, plate: "07-300-CC" });
  await t.api("POST", `/api/reservation/${r.json.token}/cancel`);
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/pay`)).status, 409);
});

// Zhvendos rezervimin prapa në kohë, sikur të ishte bërë para disa orësh
const reservedAgo = (plate, hours) => t.db.prepare("UPDATE reservations SET starts_at = starts_at - @d, billed_from = billed_from - @d WHERE plate = @plate").run({ d: Math.round(hours * hour), plate });

test("koha e pagesës fillon prej rezervimit, jo prej hyrjes", async () => {
  const plate = "07-310-KA", key = "C-P20";
  const r = (await reserve({ key, open_ended: true, plate })).json;
  assert.equal(r.running, true);
  reservedAgo(plate, 1.5);
  const inv = async () => (await t.api("GET", `/api/reservation/${r.token}`)).json.invoice;
  assert.deepEqual([(await inv()).amount_cents, (await inv()).hours, (await inv()).running], [200, 2, true], "ende pa mbërritur");
  await t.api("POST", `/api/reservation/${r.token}/checkin`);
  assert.equal((await inv()).amount_cents, 200, "hyrja s'e rinis kohën");
  const out = await t.api("POST", `/api/reservation/${r.token}/checkout`);
  assert.deepEqual([out.status, out.json.amount_cents], [402, 200]);
  await t.api("POST", `/api/reservation/${r.token}/pay`);
  assert.equal((await inv()).running, false);
  assert.equal((await t.api("POST", `/api/reservation/${r.token}/checkout`)).status, 200);
});

test("anulimi: pas fillimit vetëm me pagesë; para orës së rezervimit falas", async () => {
  const plate = "07-320-AN", key = "C-P21";
  const r = (await reserve({ key, open_ended: true, plate })).json;
  reservedAgo(plate, 1.2);
  const no = await t.api("POST", `/api/reservation/${r.token}/cancel`);
  assert.deepEqual([no.status, no.json.code, no.json.amount_cents], [402, "cancel_unpaid", 200]);
  assert.equal((await t.api("GET", `/api/reservation/${r.token}`)).json.status, "reserved", "vendi mbahet ende");
  const yes = await t.api("POST", `/api/reservation/${r.token}/cancel`, { body: { method: "ebanking" } });
  assert.deepEqual([yes.status, yes.json.status, yes.json.invoice.paid, yes.json.invoice.amount_cents, yes.json.invoice.method], [200, "cancelled", true, 200, "ebanking"]);

  const later = (await reserve({ key, start: Date.now() + 20 * hour, open_ended: true, plate })).json;
  assert.equal(later.running, false);
  const free = await t.api("POST", `/api/reservation/${later.token}/cancel`);
  assert.deepEqual([free.status, free.json.status, free.json.invoice.paid_at], [200, "cancelled", null]);
});

test("kush s'vjen fare: rezervimi skadon, fatura e kohës së mbajtur mbetet dhe s'rritet më", async () => {
  const plate = "07-330-SK", token = await t.adminLogin();
  const r = (await reserve({ key: "C-P22", open_ended: true, plate })).json;
  reservedAgo(plate, 9);
  const s = (await t.api("GET", `/api/reservation/${r.token}`)).json;
  assert.deepEqual([s.status, s.invoice.paid, s.invoice.amount_cents, s.invoice.running], ["expired", false, 200, false]);
  const due = async () => (await t.api("GET", "/api/admin/invoices", { token })).json.totals.due_cents;
  const before = await due();
  const paid = await t.api("POST", `/api/reservation/${r.token}/pay`);
  assert.deepEqual([paid.status, paid.json.invoice.paid, paid.json.invoice.amount_cents], [200, true, 200]);
  assert.equal(await due(), before - 200);
  // Rezervimet e bëra para këtij rregulli nuk ngarkohen prapa
  const old = (await reserve({ key: "C-P23", open_ended: true, plate: "07-331-SK" })).json;
  t.db.prepare("UPDATE reservations SET billed_from = NULL, starts_at = starts_at - ? WHERE plate = '07-331-SK'").run(9 * hour);
  assert.equal((await t.api("POST", `/api/reservation/${old.token}/pay`)).status, 409);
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
  assert.equal(row.amount_cents, 100, "ora e nisur, jo orari i planifikuar");
  assert.equal(row.paid, false);
  assert.equal(row.invoice_no, r.json.invoice_no);
  assert.ok(before.json.totals.due_cents >= 100);

  const list = await t.api("GET", "/api/admin/reservations", { token: admin });
  const res = list.json.data.find((x) => x.key === "D-P1");
  assert.equal(res.paid, false);

  assert.equal((await t.api("POST", `/api/admin/reservations/${res.id}/pay`)).status, 401);
  const pay = await t.api("POST", `/api/admin/reservations/${res.id}/pay`, { token: admin });
  assert.equal(pay.status, 200);
  assert.equal(pay.json.method, "cash");

  const after = await t.api("GET", "/api/admin/invoices", { token: admin });
  assert.equal(after.json.data.find((x) => x.key === "D-P1").paid, true);
  assert.equal(after.json.totals.paid_cents, before.json.totals.paid_cents + 100);
  assert.equal(after.json.totals.due_cents, before.json.totals.due_cents - 100);
  assert.equal((await t.api("GET", `/api/reservation/${r.json.token}`)).json.invoice.method, "cash");

  assert.equal((await t.api("POST", "/api/admin/reservations/999999/pay", { token: admin })).status, 404);
  assert.equal((await t.api("POST", "/api/admin/reservations/abc/pay", { token: admin })).status, 400);
});

test("tarifa 0 → rezervimi është falas dhe rampa hapet pa pagesë", async () => {
  const free = await startTestServer({ reservationRateCents: 0 });
  try {
    const r = await free.api("POST", "/api/reserve", { body: { key: "B-P5", open_ended: true, plate: "07-600-FF" } });
    assert.equal(r.json.amount_cents, 0);
    assert.equal(r.json.paid, true);
    assert.equal((await free.api("POST", `/api/reservation/${r.json.token}/checkin`)).status, 200);
  } finally {
    free.close();
  }
});
