"use strict";

// Faqja publike dhe paneli i adminit janë dy serverë të ndarë:
// asnjë skedar i panelit nuk shërbehet nga serveri publik.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/app");
const { createDb } = require("../src/db");
const { createAdminGateway } = require("../src/sites");
const { ADMIN } = require("./helpers");

const CONFIG = {
  dbPath: ":memory:", occThresholdCm: 3, maxRangeCm: 10, sessionTtlHours: 1,
  adminUsername: ADMIN.username, adminPassword: ADMIN.password,
};

const listen = (app) => new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
const baseOf = (server) => `http://127.0.0.1:${server.address().port}`;

async function start({ splitAdmin = false, config = {} } = {}) {
  const db = createDb(":memory:");
  const app = createApp({ db, config: { ...CONFIG, ...config }, splitAdmin });
  const pub = await listen(app);
  const adm = await listen(app.locals.adminApp);
  return {
    pub: baseOf(pub), adm: baseOf(adm),
    close() { app.locals.hub.close(); pub.close(); adm.close(); db.close(); },
  };
}

const text = async (url) => { const r = await fetch(url); return { status: r.status, body: await r.text(), headers: r.headers }; };
const login = (base) => fetch(base + "/api/admin/login", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ADMIN),
});

test("faqja publike nuk ka asnjë gjurmë të panelit të adminit", async () => {
  const s = await start();
  try {
    const home = await text(s.pub + "/");
    assert.equal(home.status, 200);
    assert.match(home.body, /AutoParking/);
    assert.doesNotMatch(home.body, /admin/i);
    assert.doesNotMatch(home.body, /api\/docs/);

    // skedarët e faqes publike dhe ata të përbashkët shërbehen…
    for (const f of ["/js/app.js", "/js/map2d.js", "/js/core.js", "/js/api.js", "/css/parksmart.css", "/vendor/qrcode.min.js"]) {
      assert.equal((await text(s.pub + f)).status, 200, f);
    }
    // …ata të panelit të adminit jo
    for (const f of ["/js/admin.js", "/js/serial.js", "/js/api-admin.js", "/js/main.js", "/css/admin.css", "/admin/index.html", "/admin-site.json"]) {
      assert.equal((await text(s.pub + f)).status, 404, f);
    }
    // kodi i faqes publike nuk i përmend thirrjet e adminit
    for (const f of ["/js/app.js", "/js/api.js", "/js/core.js"]) {
      assert.doesNotMatch((await text(s.pub + f)).body, /api\/admin/, f);
    }
  } finally { s.close(); }
});

test("serveri i adminit shërben panelin dhe API-në e plotë", async () => {
  const s = await start({ config: { port: 3000 } });
  try {
    const home = await text(s.adm + "/");
    assert.equal(home.status, 200);
    assert.match(home.body, /Paneli i adminit/);
    assert.equal(home.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(home.headers.get("x-frame-options"), "DENY");

    for (const f of ["/js/admin.js", "/js/serial.js", "/js/api-admin.js", "/js/main.js", "/css/admin.css", "/js/core.js", "/css/styles.css"]) {
      assert.equal((await text(s.adm + f)).status, 200, f);
    }
    // faqja e shoferëve nuk shërbehet nga serveri i adminit
    assert.equal((await text(s.adm + "/js/app.js")).status, 404);

    assert.equal((await login(s.adm)).status, 200);
    assert.equal((await text(s.adm + "/api/state")).status, 200);
    assert.equal((await text(s.adm + "/api/docs")).status, 200);

    // adresa e faqes publike: e njëjta makinë, porta publike
    const site = await (await fetch(s.adm + "/admin-site.json")).json();
    assert.equal(site.mode, "local");
    assert.equal(site.public_url, "http://127.0.0.1:3000");
  } finally { s.close(); }
});

test("me PUBLIC_BASE_URL paneli e njeh adresën publike të faqes", async () => {
  const s = await start({ config: { publicBaseUrl: "https://parkimi.shembull.com" } });
  try {
    const site = await (await fetch(s.adm + "/admin-site.json")).json();
    assert.equal(site.public_url, "https://parkimi.shembull.com");
  } finally { s.close(); }
});

test("me serverë të ndarë, porta publike nuk e ka API-në e adminit", async () => {
  const s = await start({ splitAdmin: true });
  try {
    assert.equal((await login(s.pub)).status, 404);
    assert.equal((await text(s.pub + "/api/admin/me")).status, 404);
    assert.equal((await text(s.pub + "/api/docs")).status, 404);
    assert.equal((await text(s.pub + "/api/openapi.json")).status, 404);
    // API-ja publike punon normalisht
    assert.equal((await text(s.pub + "/api/state")).status, 200);
    assert.equal((await text(s.pub + "/api/config")).status, 200);
    assert.equal((await text(s.pub + "/api/health")).status, 200);
    // kyçja bëhet vetëm te serveri i adminit — e njëjta databazë
    const r = await login(s.adm);
    assert.equal(r.status, 200);
    const { token } = await r.json();
    const me = await fetch(s.adm + "/api/admin/me", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(me.status, 200);
  } finally { s.close(); }
});

test("admin gateway: paneli më vete, API-ja përcillet te serveri kryesor", async () => {
  const s = await start(); // serveri kryesor me një portë (si në cloud)
  const gw = await listen(createAdminGateway({ apiUrl: s.pub }));
  const g = baseOf(gw);
  try {
    assert.match((await text(g + "/")).body, /Paneli i adminit/);
    assert.equal((await text(g + "/js/admin.js")).status, 200);
    const site = await (await fetch(g + "/admin-site.json")).json();
    assert.deepEqual(site, { mode: "gateway", public_url: s.pub });

    // GET, POST me trup JSON, gabimet dhe autorizimi kalojnë të pandryshuara
    assert.equal((await (await fetch(g + "/api/health")).json()).ok, true);
    const bad = await fetch(g + "/api/admin/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: ADMIN.username, password: "gabim-fare" }),
    });
    assert.equal(bad.status, 401);
    const ok = await login(g);
    assert.equal(ok.status, 200);
    const { token } = await ok.json();
    const users = await fetch(g + "/api/admin/users", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(users.status, 200);
    assert.equal((await fetch(g + "/api/admin/users")).status, 401);

    // rrjedha SSE kalon përmes gateway-t
    const ac = new AbortController();
    const sse = await fetch(g + "/api/realtime", { signal: ac.signal });
    assert.equal(sse.status, 200);
    assert.match(sse.headers.get("content-type"), /text\/event-stream/);
    ac.abort();
  } finally { gw.close(); s.close(); }
});

test("admin gateway: serveri kryesor i paarritshëm → 502 me mesazh të qartë", async () => {
  const dead = await listen(require("express")());
  const url = baseOf(dead);
  await new Promise((r) => dead.close(r));
  const gw = await listen(createAdminGateway({ apiUrl: url }));
  try {
    const r = await fetch(baseOf(gw) + "/api/health");
    assert.equal(r.status, 502);
    assert.match((await r.json()).error, /Serveri kryesor nuk u arrit/);
  } finally { gw.close(); }
});
