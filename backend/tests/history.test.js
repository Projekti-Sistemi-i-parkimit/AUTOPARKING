"use strict";

// Historiku im dhe faturat PDF: pronësia, shumat, filtrat, migrimi.
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { startTestServer } = require("./helpers");
const { createDb } = require("../src/db");

const HOUR = 3600_000;
let t;
test.beforeEach(async () => { t = await startTestServer({ timeZone: "Europe/Belgrade" }); });
test.afterEach(() => t.close());

const get = (p, token) => t.api("GET", `/api/my/history${p}`, { token });
const list = async (token, q = "") => (await get(q, token)).json.data;
const scan = (key, token, plate) => t.api("POST", "/api/qr/scan", { token, body: { code: key, ...(plate ? { plate } : {}) } });
const pay = (key, token) => t.api("POST", `/api/my/parking/${key}/pay`, { token, body: { method: "card" } });
const leave = (key, token) => t.api("POST", `/api/my/parking/${key}/leave`, { token });
const age = (key, hours) => t.db.prepare("UPDATE parking_sessions SET started_at = started_at - ? WHERE ended_at IS NULL AND spot_id = (SELECT id FROM spots WHERE spot_key = ?)").run(hours * HOUR, key);
const pdf = async (id, token, lang = "sq") => {
  const r = await fetch(`${t.base}/api/my/history/${id}/invoice.pdf?lang=${lang}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
};
// Teksti i PDF-së: rrjedhat e hapura, vargjet hex të TJ-së në WinAnsi.
// (Jo TextDecoder: disa versione të Node 22 e lexojnë windows-1252 si latin1, pa €.)
function pdfText(buf) {
  const raw = buf.toString("latin1");
  let out = "";
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let s; try { s = zlib.inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"); } catch { continue; }
    for (const tj of s.matchAll(/\[(.*?)\] TJ/g)) out += Buffer.from([...tj[1].matchAll(/<([0-9a-f]*)>/g)].map((x) => x[1]).join(""), "hex").toString("latin1").replace(/\x80/g, "€") + "\n";
  }
  return out;
}

test("kërkon llogari: targa nuk mjafton, as token-i i adminit", async () => {
  for (const p of ["", "/stats", "/s1", "/s1/invoice.pdf", "?plate=01-100-AA"]) assert.equal((await get(p)).status, 401, p);
  assert.equal((await get("", await t.adminLogin())).status, 401);
});

test("qëndrim pa rezervim: aktiv → i paguar; totalet dhe fatura", async () => {
  const me = await t.visitorLogin("Zana Çela", "01-100-AA");
  await scan("B-P1", me); age("B-P1", 2.5);
  let [x] = await list(me);
  assert.deepEqual([x.status, x.payment_status, x.due_cents, x.paid_cents, x.invoice_no], ["active", "unpaid", 300, 0, null]);
  assert.equal((await pdf(x.id, me)).status, 409, "parkimi aktiv s'ka faturë");
  await pay("B-P1", me); assert.equal((await leave("B-P1", me)).status, 200);
  [x] = await list(me);
  assert.deepEqual([x.status, x.payment_status, x.amount_cents, x.due_cents, x.hours, x.unit_cents], ["completed", "paid", 300, 0, 3, 100]);
  assert.match(x.invoice_no, /^S-\d{4}-\d{5}$/);
  const s = (await get("/stats", me)).json;
  assert.deepEqual([s.sessions, s.active, s.completed, s.spent_cents, s.due_cents], [1, 0, 1, 300, 0]);
  assert.ok(Math.abs(s.total_duration_ms - 2.5 * HOUR) < 10_000);

  const f = await pdf(x.id, me);
  assert.equal(f.status, 200);
  assert.equal(f.headers.get("content-type"), "application/pdf");
  assert.match(f.headers.get("cache-control"), /no-store/);
  assert.equal(f.buf.subarray(0, 5).toString(), "%PDF-");
  const text = pdfText(f.buf);
  for (const w of [x.invoice_no, "Zana Çela", "01-100-AA", "B-P1", x.id.toUpperCase(), "3.00 €", "1.00 €", "E PAGUAR", "simulim", "Nuk është faturë fiskale"]) assert.ok(text.includes(w), `${w}\n${text}`);
  assert.ok(!text.includes("E PAPAGUAR"));
  const en = pdfText((await pdf(x.id, me, "en")).buf);
  assert.ok(en.includes("PAID") && en.includes("Indoor garage"));
});

test("fatura e papaguar nuk thotë kurrë «e paguar»", async () => {
  const me = await t.visitorLogin("Test", "01-101-AA");
  await scan("C-P1", me); age("C-P1", 1.5);
  await t.api("POST", "/api/admin/spots/C-P1/status", { token: await t.adminLogin(), body: { status: "free" } });  // iku pa paguar
  const [x] = await list(me);
  assert.deepEqual([x.payment_status, x.due_cents, x.paid_cents, x.paid_at], ["unpaid", 200, 0, null]);
  const text = pdfText((await pdf(x.id, me)).buf);
  assert.ok(text.includes("E PAPAGUAR") && text.includes("Për të paguar: 2.00 €"));
  assert.ok(!/^E PAGUAR|Paguar më/m.test(text));
  assert.equal((await get("/stats", me)).json.spent_cents, 0);
});

test("rezervimi: një rresht i vetëm, me shumën dhe numrin e faturës së tij", async () => {
  const me = await t.visitorLogin("Test", "01-102-AA");
  const r = (await t.api("POST", "/api/reserve", { token: me, body: { key: "D-P1", open_ended: true } })).json;
  assert.equal((await list(me)).length, 0, "rezervimi në pritje s'është parkim");
  await scan("D-P1", me);
  t.db.prepare("UPDATE reservations SET billed_from = billed_from - ?").run(1.2 * HOUR);
  assert.equal((await list(me))[0].due_cents, 200);
  await pay("D-P1", me); await leave("D-P1", me);
  const rows = await list(me);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].kind, rows[0].payment_status, rows[0].paid_cents, rows[0].invoice_no], ["session", "paid", 200, r.invoice_no]);
  assert.equal((await get("/stats", me)).json.spent_cents, 200, "nuk numërohet dy herë");
});

test("anulimi i paguar dhe mosardhja dalin te shpenzimet; anulimi falas jo", async () => {
  const me = await t.visitorLogin("Test", "01-103-AA");
  const reserve = (key, extra = {}) => t.api("POST", "/api/reserve", { token: me, body: { key, open_ended: true, ...extra } });
  await reserve("B-P5"); await t.api("DELETE", "/api/reserve/B-P5", { token: me, body: { method: "card" } });
  await reserve("B-P6", { start: Date.now() + 5 * HOUR }); assert.equal((await t.api("DELETE", "/api/reserve/B-P6", { token: me })).status, 200);
  await reserve("B-P7");
  t.db.prepare("UPDATE reservations SET starts_at = starts_at - ?, billed_from = billed_from - ? WHERE status = 'reserved'").run(3 * HOUR, 3 * HOUR);
  const rows = Object.fromEntries((await list(me)).map((x) => [x.key, x]));
  assert.deepEqual(Object.keys(rows).sort(), ["B-P5", "B-P7"]);
  assert.deepEqual([rows["B-P5"].status, rows["B-P5"].payment_status, rows["B-P5"].paid_cents], ["cancelled", "paid", 100]);
  assert.deepEqual([rows["B-P7"].status, rows["B-P7"].payment_status, rows["B-P7"].due_cents], ["expired", "unpaid", 200]);
  const s = (await get("/stats", me)).json;
  assert.deepEqual([s.sessions, s.spent_cents, s.due_cents], [0, 100, 200]);
  assert.ok(pdfText((await pdf(rows["B-P7"].id, me)).buf).includes("Rezervim i papërdorur"));
});

test("IDOR: parkimi dhe fatura e tjetrit janë 404, njësoj si ID-ja që s'ekziston", async () => {
  const a = await t.visitorLogin("A", "01-104-AA"), b = await t.visitorLogin("B", "01-105-AA");
  await scan("B-P10", a); age("B-P10", 1.5); await pay("B-P10", a); await leave("B-P10", a);
  const [x] = await list(a);
  assert.deepEqual(await list(b), []);
  for (const id of [x.id, "s99999", "r1", "x1", "s1%20OR%201=1"]) {
    assert.deepEqual((await get(`/${id}`, b)).json, { error: "Parkimi nuk u gjet" }, id);
    assert.equal((await pdf(id, b)).status, 404, id);
  }
  assert.deepEqual(await list(b, "?visitor_id=1&plate=01-104-AA"), []);
  assert.equal((await get("/stats", b)).json.spent_cents, 0);
});

test("llogari me targën e tjetrit: as rezervimet e mysafirit, as shumat e tyre", async () => {
  const plate = "01-106-AA";
  await t.api("POST", "/api/reserve", { body: { key: "C-P8", plate, open_ended: true } });
  const other = await t.visitorLogin("Tjetri", plate, "044555666");
  assert.deepEqual(await list(other), []);
  await scan("C-P8", other);                    // e njëjta targë e aktivizon rezervimin e mysafirit
  const [x] = await list(other);
  assert.deepEqual([x.payment_status, x.amount_cents, x.due_cents, x.invoice_no], ["separate", null, null, null]);
});

test("filtrat, faqëzimi dhe vlerat e pavlefshme", async () => {
  const me = await t.visitorLogin("Test", "01-107-AA");
  for (const [k, h] of [["B-P20", 50], ["C-P20", 30], ["D-P20", 0]]) {
    await scan(k, me);
    if (h) { age(k, 1.5); await pay(k, me); await leave(k, me); t.db.prepare("UPDATE parking_sessions SET started_at = started_at - ?, ended_at = ended_at - ? WHERE spot_id = (SELECT id FROM spots WHERE spot_key = ?)").run(h * HOUR, h * HOUR, k); }
  }
  const keys = async (q) => (await list(me, q)).map((x) => x.key);
  assert.deepEqual(await keys(""), ["D-P20", "C-P20", "B-P20"]);
  assert.deepEqual(await keys("?sector=C"), ["C-P20"]);
  assert.deepEqual(await keys("?status=active"), ["D-P20"]);
  assert.deepEqual(await keys("?payment=paid&sector="), ["C-P20", "B-P20"]);
  assert.deepEqual(await keys(`?from=${Date.now() - 40 * HOUR}&to=${Date.now() - 10 * HOUR}`), ["C-P20"]);
  const p2 = (await get("?limit=2&page=2", me)).json;
  assert.deepEqual([p2.total, p2.total_pages, p2.data.length], [3, 2, 1]);
  for (const q of ["?from=abc", "?sector=Z", "?status=x", "?payment=x"]) assert.equal((await get(q, me)).status, 400, q);
});

test("maketa: skanimi pas sensorit e lidh rezervimin me qëndrimin", async () => {
  const me = await t.visitorLogin("Test", "01-108-AA");
  const sense = (cm) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: [{ key: "A-P2", cm }] } });
  await sense(7);
  const r = (await t.api("POST", "/api/reserve", { token: me, body: { key: "A-P2", open_ended: true } })).json;
  await sense(2); assert.equal((await scan("A-P2", me)).status, 402);
  await t.api("POST", `/api/reservation/${r.token}/pay`); await sense(7);
  const rows = await list(me);
  assert.deepEqual(rows.map((x) => [x.kind, x.status, x.payment_status, x.invoice_no]), [["session", "completed", "paid", r.invoice_no]]);
});

test("maketa: humbja e çastit e sensorit nuk e bën një parkim dy", async () => {
  const me = await t.visitorLogin("Test", "01-109-AA");
  const sense = (cm) => t.api("POST", "/api/sensor", { apiKey: t.bridgeKey, body: { spots: [{ key: "A-P3", cm }] } });
  await sense(7);
  const r = (await t.api("POST", "/api/reserve", { token: me, body: { key: "A-P3", open_ended: true } })).json;
  await sense(2); await scan("A-P3", me);
  await t.api("POST", `/api/reservation/${r.token}/pay`); await scan("A-P3", me);
  await sense(7); await sense(2);
  let rows = await list(me);
  assert.deepEqual(rows.map((x) => [x.status, x.payment_status, x.invoice_no]), [["active", "paid", null]]);
  await sense(7);
  rows = await list(me);
  assert.deepEqual(rows.map((x) => [x.status, x.amount_cents, x.invoice_no]), [["completed", 100, r.invoice_no]]);
  assert.equal((await get("/stats", me)).json.sessions, 1);
  assert.ok(rows[0].exit_at >= rows[0].entry_at);
  // Kthim i vërtetë, pas më shumë se 45 sekondash: parkim tjetër
  t.db.prepare("UPDATE parking_sessions SET started_at = started_at - 60000, ended_at = ended_at - 60000").run();
  await sense(2); await scan("A-P3", me);
  assert.equal((await list(me)).length, 2);
});

test("emër jashtë WinAnsi: PDF-ja del e lexueshme", async () => {
  const me = await t.visitorLogin("Đorđe Petrović", "01-109-AA");
  await scan("B-P30", me); age("B-P30", 1.5); await pay("B-P30", me); await leave("B-P30", me);
  assert.ok(pdfText((await pdf((await list(me))[0].id, me)).buf).includes("Dorde Petrovic"));
});

test("migrimi: databaza e vjetër merr kolonën, lidhjen dhe i ruan rreshtat", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "parkimi-hist-")), "p.db");
  let db = createDb(file);
  const spot = db.prepare("SELECT id FROM spots WHERE spot_key = 'B-P1'").get().id;
  const ses = db.prepare("INSERT INTO parking_sessions (spot_id, plate, started_at, ended_at, visitor_id) VALUES (?, 'X', ?, ?, 1)");
  ses.run(spot, 1000, 2000); ses.run(spot, 3000, 4000); ses.run(spot, 5000, null);
  const res = db.prepare("INSERT INTO reservations (spot_id, visitor_name, plate, created_at, starts_at, checked_in_at, status) VALUES (?, 'V', 'X', 1, 1, ?, 'completed')");
  res.run(spot, 3000); res.run(spot, 5200);
  db.exec("DROP INDEX idx_sessions_visitor_all; ALTER TABLE parking_sessions DROP COLUMN reservation_id");
  db.close();
  const links = () => db.prepare("SELECT reservation_id AS r FROM parking_sessions ORDER BY id").all().map((x) => x.r);
  db = createDb(file);
  assert.deepEqual(links(), [null, 1, 2]);
  db.prepare("UPDATE parking_sessions SET reservation_id = NULL WHERE id = 2").run(); db.close();
  db = createDb(file);
  assert.deepEqual(links(), [null, null, 2], "nisja e dytë nuk e përsërit lidhjen");
  db.close();
});
