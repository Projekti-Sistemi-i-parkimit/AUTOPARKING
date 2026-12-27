"use strict";

// Lista e pritjes: radha, oferta e përkohshme, garat, pagesa.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer } = require("./helpers");

const MIN = 60_000, HOUR = 60 * MIN;
let t, sent, W;
test.beforeEach(async () => {
  sent = [];
  t = await startTestServer({ pushSender: async (s, p) => { sent.push({ to: s.endpoint, ...JSON.parse(p) }); } });
  W = t.app.locals.waitlist;
});
test.afterEach(() => t.close());

const api = (m, p, token, body) => t.api(m, p, { token, body });
const join = (token, sector) => api("POST", "/api/waitlist", token, { sector });
const mine = async (token) => (await api("GET", "/api/waitlist", token)).json.entry;
const accept = (token) => api("POST", "/api/waitlist/accept", token);
const set = (key, status) => t.app.locals.parking.ingest([{ key, status }], { recordReadings: false });
const keysOf = (sector) => t.db.prepare("SELECT spot_key AS k FROM spots WHERE sector = ? ORDER BY id").all(sector).map((x) => x.k);
const fill = (sector) => t.app.locals.parking.ingest(keysOf(sector).map((key) => ({ key, status: "occupied" })), { recordReadings: false });
const people = (n) => Promise.all(Array.from({ length: n }, (_, i) => t.visitorLogin(`V${i}`, `01-${300 + i}-AA`)));
const hold = () => t.db.prepare("SELECT r.*, s.spot_key FROM reservations r JOIN spots s ON s.id = r.spot_id WHERE hold = 1 AND status = 'reserved'").all();
const lapse = () => { t.db.prepare("UPDATE reservations SET until = ? WHERE hold = 1 AND status = 'reserved'").run(Date.now() - 1); W.process(); };

test("hyrja: vetëm me llogari, vetëm kur është plot, vetëm një herë", async () => {
  const [a] = await people(1);
  assert.equal((await join(undefined, "C")).status, 401);
  assert.equal((await join(a, "C")).json.code, "available");
  assert.equal((await join(a, "Z")).status, 400);
  assert.equal((await join(a, "A")).json.code, "offline", "pa sinjal s'është plot");
  fill("C");
  const r = await join(a, "C");
  assert.equal(r.status, 201);
  assert.deepEqual([r.json.entry.status, r.json.entry.position, r.json.sectors.C.full, r.json.sectors.B.full], ["waiting", 1, true, false]);
  assert.equal((await join(a, "C")).json.code, "already");
  assert.equal((await join(a)).json.code, "already");
  const pub = (await api("GET", "/api/waitlist")).json;
  assert.equal(pub.entry, null);
  assert.ok(!/visitor|plate|phone|01-300/.test(JSON.stringify(pub)), "publiku sheh vetëm numra");
});

test("radha: vendi i lirë i shkon të parit, askush tjetër s'e merr dot", async () => {
  const [a, b, c] = await people(3); fill("C");
  await t.api("POST", "/api/push/subscribe", { token: a, body: { endpoint: "https://fcm.googleapis.com/fcm/send/a", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } } });
  await join(a, "C"); await join(b, "C");
  assert.equal((await mine(b)).position, 2);
  set("C-P5", "free");
  const e = await mine(a);
  assert.deepEqual([e.status, e.offer.key], ["offered", "C-P5"]);
  assert.ok(Math.abs(e.offer.until - Date.now() - 10 * MIN) < 5000);
  assert.deepEqual([(await mine(b)).status, (await mine(b)).position], ["waiting", 1]);
  await W.process(); await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sent.map((x) => [x.kind, x.key]), [["waitlist_offer", "C-P5"]]);
  for (const start of [undefined, Date.now() + 2 * HOUR]) assert.equal((await api("POST", "/api/reserve", c, { key: "C-P5", open_ended: true, start })).status, 409);
  assert.equal((await api("POST", "/api/qr/scan", c, { code: "C-P5" })).status, 409);
  assert.equal((await accept(b)).json.code, "offer_gone");
  assert.equal((await api("GET", "/api/state")).json.res.filter((r) => r.key === "C-P5").length, 1, "harta e tregon të rezervuar");
});

test("pranimi: rezervim i zakonshëm, koha e pagesës nis tani", async () => {
  const [a] = await people(1); fill("C"); await join(a, "C"); set("C-P9", "free");
  assert.deepEqual((await api("GET", "/api/my/reservations", a)).json.data, [], "oferta s'është ende rezervim");
  const admin = await t.adminLogin();
  assert.equal((await api("GET", "/api/admin/invoices", admin)).json.totals.due_count, 0, "oferta s'është borxh");
  const r = await accept(a);
  assert.equal(r.status, 201);
  assert.deepEqual([r.json.key, r.json.end, r.json.amount_cents, r.json.running], ["C-P9", null, 100, true]);
  assert.equal((await accept(a)).status, 409);
  const v = (await t.api("GET", `/api/reservation/${r.json.token}`)).json;
  assert.deepEqual([v.status, v.until, v.invoice.no, v.invoice.running], ["reserved", null, r.json.invoice_no, true]);
  assert.equal(await mine(a), null);
  assert.equal((await t.api("POST", `/api/reservation/${r.json.token}/checkin`)).status, 200);
  assert.equal((await api("POST", "/api/my/parking/C-P9/leave", a)).status, 402, "s'del pa paguar");
});

test("oferta skadon pa pagesë dhe i kalon tjetrit", async () => {
  const [a, b] = await people(2); fill("C"); await join(a, "C"); await join(b, "C"); set("C-P2", "free");
  lapse();
  assert.equal((await mine(a)).status, "expired");
  assert.deepEqual([(await mine(b)).status, (await mine(b)).offer.key], ["offered", "C-P2"]);
  assert.deepEqual((await api("GET", "/api/my/history", a)).json.data, []);
  assert.equal((await api("GET", "/api/my/history/stats", a)).json.due_cents, 0);
  assert.equal((await accept(a)).status, 409);
  assert.equal((await accept(b)).status, 201);
  assert.equal((await join(a, "C")).status, 201, "mund të presë sërish");
});

test("anulimi dhe refuzimi; tjetri vjen menjëherë në radhë", async () => {
  const [a, b, c] = await people(3); fill("C"); for (const x of [a, b, c]) await join(x, "C");
  await api("DELETE", "/api/waitlist", b);
  assert.equal(await mine(b), null);
  assert.equal((await mine(c)).position, 2);
  set("C-P3", "free");
  assert.equal((await api("DELETE", "/api/waitlist", a)).status, 200);
  assert.equal((await mine(c)).offer.key, "C-P3");
  assert.equal((await api("DELETE", "/api/waitlist", a)).status, 404);
});

test("garat: një vend, shumë kërkesa → një fitues i vetëm", async () => {
  const all = await people(6); fill("C");
  await Promise.all(all.map((x) => join(x, "C")));
  await Promise.all([...Array(5)].map(async () => set("C-P9", "free")).concat(all.map((x) => api("GET", "/api/waitlist", x))));
  assert.equal(hold().length, 1);
  const res = await Promise.all([...all, ...all].map((x) => accept(x)));
  assert.equal(res.filter((r) => r.status === 201).length, 1);
  assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE status = 'reserved'").get().n, 1);
  // Mbrojtja e fundit është te vetë databaza
  const spot = t.db.prepare("SELECT id FROM spots WHERE spot_key = 'C-P10'").get().id;
  const raw = () => t.db.prepare("INSERT INTO reservations (spot_id, visitor_name, plate, created_at, starts_at, hold) VALUES (?, 'x', 'x', 1, 1, 1)").run(spot);
  raw(); assert.throws(raw, /UNIQUE/);
});

test("disa vende njëherësh, preferencat e parkingut dhe vendet e posaçme", async () => {
  const [a, b, c] = await people(3); for (const s of ["B", "C", "D"]) fill(s);
  assert.equal((await join(a)).status, 201, "cilido: të gjitha me sinjal janë plot");
  await join(b, "D"); await join(c, "C");
  t.db.prepare("INSERT OR REPLACE INTO spot_features (spot_id, kind) SELECT id, 'accessible' FROM spots WHERE spot_key = 'C-P1'").run();
  set("C-P1", "free"); assert.equal(hold().length, 0, "vendi për aftësi të kufizuara s'ofrohet vetë");
  t.app.locals.parking.ingest([{ key: "C-P20", status: "free" }, { key: "C-P21", status: "free" }], { recordReadings: false });
  assert.equal((await mine(a)).offer.sector, "C"); assert.equal((await mine(c)).offer.sector, "C");
  assert.equal((await mine(b)).status, "waiting");
});

test("anulimi dhe skadimi i rezervimit të tjetrit e zgjojnë radhën", async () => {
  const [a, b, c] = await people(3);
  const r = (await api("POST", "/api/reserve", c, { key: "C-P30", open_ended: true, start: Date.now() + 1000 })).json;
  const r2 = (await api("POST", "/api/reserve", c, { key: "C-P31", open_ended: true })).json;
  t.db.prepare("UPDATE reservations SET starts_at = starts_at - 1000 WHERE starts_at > ?").run(Date.now());
  t.app.locals.parking.ingest(keysOf("C").filter((k) => !["C-P30", "C-P31"].includes(k)).map((key) => ({ key, status: "occupied" })), { recordReadings: false });
  assert.equal((await join(a, "C")).status, 201); assert.equal((await join(b, "C")).status, 201);
  assert.equal((await t.api("POST", `/api/reservation/${r.token}/cancel`, { body: { method: "card" } })).status, 200);
  assert.equal(hold()[0].spot_key, "C-P30");
  t.db.prepare("UPDATE reservations SET starts_at = 1 WHERE invoice_no = ?").run(r2.invoice_no);
  assert.equal((await api("POST", "/api/reserve", c, { key: "C-P31", open_ended: true })).status, 409, "radha e para");
  assert.equal((await mine(b)).offer.key, "C-P31");
});

test("hyrja direkt te vendi i mbajtur nuk i shpëton pagesës", async () => {
  const [a] = await people(1); fill("C"); await join(a, "C"); set("C-P4", "free");
  assert.equal((await api("POST", "/api/qr/scan", a, { code: "C-P4" })).status, 201);
  W.process();
  const r = t.db.prepare("SELECT status, until, hold, amount_cents, invoice_no FROM reservations").get();
  assert.deepEqual([r.status, r.until, r.hold, r.amount_cents], ["active", null, 0, 100]);
  assert.ok(r.invoice_no);
  assert.equal(await mine(a), null);
  assert.equal((await api("POST", "/api/my/parking/C-P4/leave", a)).status, 402);
});

test("maketa: tjetri parkon te vendi i mbajtur → kthehet në radhë me të njëjtin vend", async () => {
  const [a, b] = await people(2);
  const sense = (cm, only) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: (only || [1, 2, 3, 4, 5, 6]).map((i) => ({ key: `A-P${i}`, cm })) } });
  await sense(2); await join(a, "A"); await join(b, "A"); await sense(7, [3]);
  assert.equal((await mine(a)).offer.key, "A-P3");
  await sense(2, [3]);
  assert.deepEqual([(await mine(a)).status, (await mine(a)).position, hold().length], ["waiting", 1, 0]);
});

test("pritja shumë e vjetër skadon; oferta e mban edhe simulimin larg", async () => {
  const [a, b] = await people(2); fill("C"); await join(a, "C");
  t.db.prepare("UPDATE waitlist SET created_at = created_at - ?").run(13 * HOUR); W.process();
  assert.equal((await mine(a)).status, "expired");
  await join(b, "C"); set("C-P6", "free");
  t.app.locals.simulator.start({ targetPct: 95, persist: false });
  assert.equal(t.db.prepare("SELECT status FROM spot_status JOIN spots ON id = spot_id WHERE spot_key = 'C-P6'").get().status, "free");
});
