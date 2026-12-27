"use strict";

// Njoftimet para mbarimit, "+1 orë" dhe pajtimet Web Push.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { startTestServer } = require("./helpers");

const MIN = 60_000, HOUR = 60 * MIN;
let t, sent, fail;
test.beforeEach(async () => {
  sent = []; fail = null;
  t = await startTestServer({ pushSender: async (sub, payload, ttl) => { if (fail) throw fail; sent.push({ to: sub.endpoint, ttl, ...JSON.parse(payload) }); } });
});
test.afterEach(() => t.close());

const post = (p, body, token) => t.api("POST", p, { body, token });
const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };
const ep = (n) => `https://fcm.googleapis.com/fcm/send/${n}`;
const subscribe = (n, extra = {}, token) => post("/api/push/subscribe", { endpoint: ep(n), keys, ...extra }, token);
const tick = (now) => t.app.locals.notifier.tick(now);
const row = (key) => t.db.prepare("SELECT r.* FROM reservations r JOIN spots s ON s.id = r.spot_id WHERE s.spot_key = ? ORDER BY r.id DESC").get(key);
// Rezervim me orar daljeje, me veturën brenda
async function parked(key, { token, plate, mins = 60 } = {}) {
  const end = Date.now() + mins * MIN;
  const r = (await post("/api/reserve", { key, end, ...(plate ? { plate } : {}) }, token)).json;
  assert.equal((await post(`/api/reservation/${r.token}/checkin`)).status, 200);
  return { ...r, until: end };
}

test("njoftimi: rreth 10 min para mbarimit, një herë, vetëm te pronari", async () => {
  const me = await t.visitorLogin("A", "01-200-AA"), other = await t.visitorLogin("B", "01-201-AA");
  await subscribe("me", { lang: "en" }, me); await subscribe("other", {}, other);
  const r = await parked("B-P1", { token: me });
  await tick(r.until - 11 * MIN); assert.equal(sent.length, 0, "ende herët");
  await tick(r.until - 9 * MIN); await tick(r.until - 8 * MIN);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].to, sent[0].kind, sent[0].key, sent[0].until, sent[0].lang, sent[0].ttl], [ep("me"), "expiring", "B-P1", r.until, "en", 9 * 60]);
  await tick(r.until + MIN); await tick(r.until + 2 * MIN);
  assert.deepEqual(sent.map((x) => x.kind), ["expiring", "expired"]);
  assert.ok(!/plate|name|phone|01-200/.test(JSON.stringify(sent)), "pa të dhëna personale");
});

test("pa orar daljeje, në pritje ose i dalë: asnjë njoftim", async () => {
  const me = await t.visitorLogin("A", "01-202-AA");
  await subscribe("me", {}, me);
  await post("/api/reserve", { key: "B-P2", open_ended: true }, me); await post("/api/qr/scan", { code: "B-P2" }, me);
  await post("/api/reserve", { key: "B-P3", end: Date.now() + 5 * MIN }, me);
  const r = await parked("B-P4", { token: me, mins: 5 });
  await post(`/api/reservation/${r.token}/pay`, {}); await post(`/api/reservation/${r.token}/checkout`, {});
  await tick();
  assert.equal(sent.length, 0);
});

test("mysafiri merr njoftim vetëm me token-in e rezervimit", async () => {
  const r = await parked("C-P1", { plate: "01-203-AA", mins: 5 });
  await subscribe("spy", { tokens: ["rt_gabim"], plate: "01-203-AA" });
  await subscribe("guest", { tokens: [r.token] });
  await tick();
  assert.deepEqual(sent.map((x) => x.to), [ep("guest")]);
});

test("dështimi provohet sërish deri 3 herë; pajtimi i vdekur fshihet", async () => {
  const me = await t.visitorLogin("A", "01-204-AA");
  await subscribe("me", {}, me); await parked("B-P5", { token: me, mins: 5 });
  const log = console.error; console.error = () => {};
  try { fail = Object.assign(new Error("x"), { statusCode: 500 }); for (let i = 0; i < 5; i++) await tick(); } finally { console.error = log; }
  assert.deepEqual(t.db.prepare("SELECT push_state, attempts FROM notifications").get(), { push_state: "failed", attempts: 3 });
  await parked("B-P6", { token: me, mins: 5 });
  fail = Object.assign(new Error("gone"), { statusCode: 410 }); await tick();
  assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").get().n, 0);
});

test("+1 orë: lëviz vetëm until, pa pagesë; klikimi i dyfishtë s'shton dy orë", async () => {
  const me = await t.visitorLogin("A", "01-205-AA");
  await subscribe("me", {}, me);
  const r = await parked("B-P7", { token: me, mins: 8 }), before = row("B-P7");
  await tick();
  const hit = () => post("/api/my/reservations/B-P7/extend", { until: r.until }, me);
  const both = await Promise.all([hit(), hit()]);
  assert.deepEqual(both.map((x) => [x.status, x.json.until]), [[200, r.until + HOUR], [200, r.until + HOUR]]);
  const { until, ...after } = row("B-P7"), { until: _, ...was } = before;
  assert.equal(until, r.until + HOUR);
  assert.deepEqual(after, was, "asnjë kolonë tjetër (shuma, pagesa) s'ndryshon");
  assert.equal(t.db.prepare("SELECT planned_until AS u FROM parking_sessions WHERE ended_at IS NULL").get().u, until);
  assert.deepEqual(t.db.prepare("SELECT from_until, to_until FROM reservation_extensions").all(), [{ from_until: r.until, to_until: until }]);
  await tick(until - 5 * MIN);
  assert.deepEqual(sent.map((x) => x.until), [r.until, until], "afati i ri ka njoftimin e vet");
  // Çmimi mbetet koha reale
  t.db.prepare("UPDATE reservations SET billed_from = billed_from - ?, checked_in_at = checked_in_at - ?").run(1.5 * HOUR, 1.5 * HOUR);
  assert.equal((await t.api("GET", `/api/reservation/${r.token}`)).json.invoice.amount_cents, 200);
});

test("+1 orë: konflikti me rezervimin pasues refuzohet; ngjitur lejohet", async () => {
  const r = await parked("B-P8", { plate: "01-206-AA", mins: 30 });
  const next = (start) => post("/api/reserve", { key: "B-P8", plate: "01-207-AA", start, end: start + HOUR });
  assert.equal((await next(r.until + HOUR)).status, 201);
  const ok = await post(`/api/reservation/${r.token}/extend`, { until: r.until });
  assert.deepEqual([ok.status, ok.json.until], [200, r.until + HOUR]);
  const no = await post(`/api/reservation/${r.token}/extend`, { until: r.until + HOUR });
  assert.deepEqual([no.status, no.json.code, no.json.starts_at], [409, "extend_conflict", r.until + HOUR]);
  assert.equal(t.db.prepare("SELECT until FROM reservations WHERE id = 1").get().until, r.until + HOUR);
});

test("+1 orë: vetëm pronari dhe vetëm parkimi aktiv me orar", async () => {
  const me = await t.visitorLogin("A", "01-208-AA"), other = await t.visitorLogin("B", "01-208-AA", "044999888");
  const r = await parked("B-P9", { token: me });
  const url = "/api/my/reservations/B-P9/extend", body = { until: r.until };
  assert.equal((await post(url, { ...body, plate: "01-208-AA" })).status, 401, "targa nuk mjafton");
  assert.equal((await post(url, body, other)).status, 404, "e njëjta targë, llogari tjetër");
  assert.equal((await post("/api/reservation/rt_aaaaaaaaaaaaaaaa/extend", body)).status, 404);
  assert.equal((await post(url, {}, me)).status, 400);
  assert.equal((await post(url, { until: r.until + 1 }, me)).json.code, "stale");
  t.db.prepare("UPDATE reservations SET until = ?").run(Date.now() - MIN);
  assert.equal((await post(url, { until: row("B-P9").until }, me)).json.code, "ended");
  t.db.prepare("UPDATE reservations SET until = NULL").run();
  assert.equal((await post(url, body, me)).json.code, "open_ended");
  const w = (await post("/api/reserve", { key: "B-P10", end: Date.now() + HOUR }, me)).json;
  assert.equal((await post(`/api/reservation/${w.token}/extend`, { until: w.end })).json.code, "not_active");
});

test("pajtimi: vetëm shërbimet e njohura të push-it (SSRF)", async () => {
  for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/x", "https://fcm.googleapis.com.evil.com/x", "https://evil.com/fcm.googleapis.com", "https://fcm.googleapis.com:8080/x", "https://a@fcm.googleapis.com/x", "", null]) {
    assert.equal((await post("/api/push/subscribe", { endpoint: bad, keys })).status, 400, String(bad));
  }
  assert.equal((await post("/api/push/subscribe", { endpoint: ep(1), keys: { p256dh: "x", auth: "y" } })).status, 400);
  for (const good of ["https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.equal((await post("/api/push/subscribe", { endpoint: good, keys })).status, 201, good);
});

test("dalja nga llogaria e shkëput pajisjen; çelësi VAPID mbetet i njëjti", async () => {
  const me = await t.visitorLogin("A", "01-209-AA");
  await subscribe("me", {}, me); await subscribe("me", {});
  await parked("B-P11", { token: me, mins: 5 }); await tick();
  assert.equal(sent.length, 0);
  const k = (await t.api("GET", "/api/push/key")).json;
  assert.deepEqual(Object.keys(k), ["key"]);
  assert.equal(Buffer.from(k.key, "base64url").length, 65);
  assert.deepEqual((await t.api("GET", "/api/push/key")).json, k);
});

test("web-push i vërtetë: enkripton dhe nënshkruan me çelësat e krijuar", async () => {
  await t.api("GET", "/api/push/key");
  const vapid = JSON.parse(t.db.prepare("SELECT value FROM settings WHERE key = 'vapid'").get().value);
  const lib = await import("web-push"), ec = crypto.createECDH("prime256v1"); ec.generateKeys();
  const d = await (lib.default || lib).generateRequestDetails(
    { endpoint: ep(1), keys: { p256dh: ec.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") } },
    "sekret-B-P1", { TTL: 5, vapidDetails: { subject: "mailto:webpush@example.com", ...vapid } });
  assert.match(d.headers.Authorization, /^vapid t=/);
  assert.ok(!d.body.toString("latin1").includes("sekret"));
});
