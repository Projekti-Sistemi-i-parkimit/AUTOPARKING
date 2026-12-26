"use strict";

// Hyrja e parë në panelin e adminit: përdoruesi e cakton vetë emrin dhe
// fjalëkalimin — vetëm nga kompjuteri i serverit dhe vetëm një herë.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer, ADMIN } = require("./helpers");
const { resetAdmins } = require("../src/db/reset-admin");

const setup = (s, body, headers) => s.api("POST", "/api/admin/setup", { body, headers });
const login = (s, username, password) => s.api("POST", "/api/admin/login", { body: { username, password } });

test("hyrja e parë: cakton emrin dhe fjalëkalimin, pastaj kyçja bëhet me to", async () => {
  const s = await startTestServer();
  try {
    assert.deepEqual((await s.api("GET", "/api/admin/setup")).json, { needed: true });

    // validimi
    assert.equal((await setup(s, { username: "erlete", password: "shkurt" })).status, 400);
    assert.equal((await setup(s, { username: "er", password: "Fjalekalim.2026" })).status, 400);
    assert.equal((await setup(s, { username: "me hapesira", password: "Fjalekalim.2026" })).status, 400);
    assert.equal((await setup(s, { username: "erlete", password: "password" })).status, 400);
    assert.equal((await setup(s, { username: "erlete" })).status, 400);
    assert.deepEqual((await s.api("GET", "/api/admin/setup")).json, { needed: true });

    const r = await setup(s, { username: "erlete", password: "Fjalekalim.2026" });
    assert.equal(r.status, 201);
    assert.equal(r.json.username, "erlete");
    assert.equal(r.json.role, "admin");
    assert.equal(r.json.must_change_password, false);
    assert.match(r.json.token, /^at_/);
    // token-i i hyrjes së parë është sesion i plotë admini
    assert.equal((await s.api("GET", "/api/admin/users", { token: r.json.token })).status, 200);

    // vetëm një herë
    assert.deepEqual((await s.api("GET", "/api/admin/setup")).json, { needed: false });
    assert.equal((await setup(s, { username: "tjeter", password: "Fjalekalim.2027" })).status, 409);

    // kyçja e radhës: me kredencialet e caktuara (fjalëkalimi i gabuar refuzohet)
    assert.equal((await login(s, "erlete", "Fjalekalim.2026")).status, 200);
    assert.equal((await login(s, "erlete", "Fjalekalim.2027")).status, 401);
    // admini i environment-it mbetet i vlefshëm
    assert.equal((await login(s, ADMIN.username, ADMIN.password)).status, 200);

    // fjalëkalimi s'ruhet kurrë në tekst të hapur
    const row = s.db.prepare("SELECT password_hash FROM admin_users WHERE username = 'erlete'").get();
    assert.doesNotMatch(row.password_hash, /Fjalekalim/);
    assert.match(row.password_hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
  } finally { s.close(); }
});

test("hyrja e parë lejohet vetëm nga kompjuteri i serverit (jo përmes proxy / internetit)", async () => {
  const s = await startTestServer();
  try {
    const remote = { "x-forwarded-for": "203.0.113.7" };
    assert.deepEqual((await s.api("GET", "/api/admin/setup", { headers: remote })).json, { needed: false });
    const r = await setup(s, { username: "sulmues", password: "Fjalekalim.2026" }, remote);
    assert.equal(r.status, 403);
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM admin_users WHERE username = 'sulmues'").get().n, 0);
    // lokalisht mbetet e hapur
    assert.deepEqual((await s.api("GET", "/api/admin/setup")).json, { needed: true });
  } finally { s.close(); }
});

test("hyrja e parë me emrin e adminit të .env-it: s'krijohet llogari e dyfishtë", async () => {
  const s = await startTestServer();
  try {
    await login(s, ADMIN.username, ADMIN.password); // krijon rreshtin e identitetit
    const r = await setup(s, { username: ADMIN.username, password: "Krejt.Tjeter.99" });
    assert.equal(r.status, 201);
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM admin_users").get().n, 1);
    assert.equal((await login(s, ADMIN.username, "Krejt.Tjeter.99")).status, 200);
    assert.equal((await login(s, ADMIN.username, ADMIN.password)).status, 200);
  } finally { s.close(); }
});

test("pa ADMIN_PASSWORD në environment: hyrja e parë e aktivizon panelin", async () => {
  const s = await startTestServer({ adminUsername: "", adminPassword: "" });
  try {
    assert.equal((await login(s, "admin", "cfaredo-qofte")).status, 503);
    assert.deepEqual((await s.api("GET", "/api/admin/setup")).json, { needed: true });
    assert.equal((await setup(s, { username: "admin", password: "Erblin.2026" })).status, 201);
    assert.equal((await login(s, "admin", "Erblin.2026")).status, 200);
  } finally { s.close(); }
});

test("admin:reset kthen panelin te hyrja e parë pa prekur të dhënat e parkingut", async () => {
  const s = await startTestServer();
  try {
    const first = await setup(s, { username: "erlete", password: "Fjalekalim.2026" });
    const spots = s.db.prepare("SELECT COUNT(*) AS n FROM spots").get().n;
    const r = resetAdmins(s.db);
    assert.equal(r.removed, 1);
    assert.equal((await s.api("GET", "/api/admin/users", { token: first.json.token })).status, 401);
    assert.equal((await login(s, "erlete", "Fjalekalim.2026")).status, 401);
    assert.deepEqual((await s.api("GET", "/api/admin/setup")).json, { needed: true });
    assert.equal((await setup(s, { username: "erlete", password: "I.Ri.Fjalekalim.1" })).status, 201);
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM spots").get().n, spots);
  } finally { s.close(); }
});
