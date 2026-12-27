"use strict";

// Skedarët e faqes: ngjeshja, memoria e shfletuesit dhe mbrojtja e rrugëve.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { startTestServer } = require("./helpers");

let t;
test.before(async () => { t = await startTestServer(); });
test.after(() => t.close());
// http i thjeshtë: fetch-i i Node-it e çngjesh vetë përgjigjen dhe normalizon rrugët
const raw = (path, headers = {}) => new Promise((ok, fail) => {
  const { port } = new URL(t.base);
  http.get({ host: "localhost", port, path, headers }, (res) => {
    let size = 0;
    res.on("data", (c) => { size += c.length; }).on("end", () => ok({ status: res.statusCode, headers: res.headers, size }));
  }).on("error", fail);
});

test("teksti dërgohet i ngjeshur dhe rikontrollohet me ETag", async () => {
  const gz = await raw("/js/app.js", { "accept-encoding": "gzip" }), plain = await raw("/js/app.js");
  assert.equal(gz.headers["content-encoding"], "gzip");
  assert.equal(plain.headers["content-encoding"], undefined);
  assert.ok(gz.size < plain.size / 2.5);
  assert.equal((await raw("/js/app.js", { "accept-encoding": "gzip", "if-none-match": gz.headers.etag })).status, 304);
  assert.match((await raw("/", { "accept-encoding": "gzip" })).headers["content-type"], /text\/html/);
});

test("asnjë skedar jashtë dosjes së faqes nuk lexohet", async () => {
  for (const path of ["/../../backend/package.json", "/..%2f..%2fbackend/package.json", "/%2e%2e/%2e%2e/backend/src/config.js", "/..%5c..%5cbackend%5cpackage.json", "/js/%00app.js", "/.env"]) {
    const r = await raw(path, { "accept-encoding": "gzip" });
    assert.ok(r.status >= 400, `${path} → ${r.status}`);
  }
});
