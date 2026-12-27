"use strict";

// Paneli i adminit si server KREJT më vete (pa databazë, pa API të vetën):
// shërben faqen e panelit dhe çdo thirrje /api/* ia përcjell serverit kryesor.
//
//   API_URL=https://autoparking.onrender.com  npm run admin
//
// Përdoret kur serveri kryesor është në cloud (Render ka vetëm një portë
// publike): paneli hapet në kompjuterin e operatorit — aty ku është lidhur
// edhe Arduino me USB — ose si shërbim i dytë në cloud.
//
//   API_URL     adresa e serverit kryesor (e detyrueshme)
//   ADMIN_PORT  porta e panelit (default 3100; në Render përdoret PORT)
//   ADMIN_BIND  default 127.0.0.1 = hapet vetëm nga ky kompjuter

const { spawn } = require("child_process");
const config = require("./config");
const { createAdminGateway } = require("./sites");

if (!/^https?:\/\/.+/i.test(config.apiUrl)) {
  console.error("✖ Mungon API_URL — adresa e serverit kryesor, p.sh.:");
  console.error("    API_URL=https://autoparking.onrender.com npm run admin");
  process.exit(1);
}

const port = config.adminPort || (process.env.RENDER ? config.port : 3100);
const url = `http://localhost:${port}`;

const server = createAdminGateway({ apiUrl: config.apiUrl }).listen(port, config.adminBind, () => {
  console.log("\n✔ Paneli i adminit po punon (server më vete)");
  console.log(`  Paneli i adminit:   ${url}`);
  console.log(`  Serveri kryesor:    ${config.apiUrl}`);
  if (process.env.OPEN_BROWSER === "1" && process.platform === "win32") {
    try { spawn("cmd", ["/c", "start", "", url + "/"], { stdio: "ignore", detached: true }).unref(); } catch { /* adresa është në ekran */ }
  }
});
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE"
    ? `✖ Porta ${port} është e zënë — paneli ndoshta është tashmë i hapur: ${url}`
    : `✖ Paneli s'u nis: ${e.message}`);
  process.exit(1);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
