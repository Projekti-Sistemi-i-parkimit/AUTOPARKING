"use strict";

// Nis AutoParking: dy serverë në një proces, me të njëjtën databazë.
//
//   PORT        (3000)  faqja publike e shoferëve + API-ja publike
//   ADMIN_PORT  (3100)  paneli i adminit + API-ja e adminit — server më vete,
//                       që pranon lidhje vetëm nga ky kompjuter (ADMIN_BIND)
//
// Në cloud me një portë të vetme (Render) niset vetëm serveri publik; paneli
// i adminit hapet veçmas me "npm run admin" (shih src/admin-gateway.js).

const http = require("http");
const { spawn } = require("child_process");
const config = require("./config");
const { createApp } = require("./app");
const { bootstrap } = require("./db/seed");

const PUBLIC_URL = `http://localhost:${config.port}`;
const ADMIN_URL = `http://localhost:${config.adminPort}`;
const splitAdmin = config.adminPort > 0 && config.adminPort !== config.port;

// Hap një adresë në shfletuesin e paracaktuar (përdoret nga start_app.bat
// me OPEN_BROWSER=1 — faqja hapet sapo serveri është vërtet gati).
function openBrowser(url) {
  const [cmd, args] =
    process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin" ? ["open", [url]]
    : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    /* s'u hap dot — adresa është shtypur në ekran */
  }
}
const wantsBrowser = process.env.OPEN_BROWSER === "1";

// Porta e zënë: zakonisht AutoParking është tashmë i hapur në një dritare tjetër.
function onPublicPortBusy() {
  const probe = http.get(`http://127.0.0.1:${config.port}/api/health`, { timeout: 2500 }, (res) => {
    res.resume();
    if (res.statusCode === 200) {
      console.log(`\n✔ AutoParking është tashmë duke punuar: ${PUBLIC_URL}`);
      console.log("  (serveri u nis më herët në një dritare tjetër — s'ka nevojë të niset dy herë)");
      if (wantsBrowser) openBrowser(PUBLIC_URL + "/");
      process.exit(0);
    }
    fail();
  });
  probe.on("timeout", () => probe.destroy());
  probe.on("error", fail);
  function fail() {
    console.error(`\n✖ Porta ${config.port} është e zënë nga një program tjetër.`);
    console.error("  Mbylle atë program ose ndrysho PORT në skedarin .env.");
    process.exit(1);
  }
}

const app = createApp({ config, splitAdmin });

// Regjistron çelësin API të urës nga env nëse jepet (idempotent, pa sekrete
// në logje). Kredencialet e adminit NUK ruhen në databazë — verifikohen në
// kohë hyrjeje kundrejt ADMIN_USERNAME / ADMIN_PASSWORD nga environment-i.
bootstrap(app.locals.db, config);

// Sektori A (prototipi fizik): kontroll periodik — nëse Arduino nuk ka dërguar
// matje brenda pragut, vendet me sensor kalojnë në OFFLINE ("unknown").
const offlineSweep = setInterval(() => {
  try {
    app.locals.parking.sweepOfflineSensors(config.sensorOfflineS);
  } catch (e) {
    console.error("Sweep i sensorëve dështoi:", e.message);
  }
}, 15000);
offlineSweep.unref?.();

// Simulimi i trafikut: vazhdon siç e la admini; pa cilësim të ruajtur vlen
// SIMULATE_TRAFFIC. Si parazgjedhje mbetet i fikur.
try {
  const sim = app.locals.simulator.restore(config.simulateTraffic);
  if (sim.running) console.log(`  Simulimi i trafikut: aktiv (zënia e synuar ${sim.target_pct}%, ${sim.simulated} vetura të simuluara)`);
} catch (e) {
  console.error("Simulimi i trafikut s'u nis:", e.message);
}

// Mostrat e zënies çdo 5 minuta: grafikët dhe parashikimi
app.locals.intel.start();
// Njoftimet para mbarimit të kohës (punojnë edhe kur askush s'e ka faqen hapur)
app.locals.notifier.start();
app.locals.waitlist.start();

let adminServer = null;

// Lokalisht vetëm ky kompjuter; në Render (RENDER=true) porta duhet të jetë e hapur.
const publicBind = process.env.PUBLIC_BIND || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");
const server = app.listen(config.port, publicBind, () => {
  console.log("\n✔ AutoParking po punon");
  console.log(`  Faqja kryesore:     ${PUBLIC_URL}`);

  if (!splitAdmin) {
    console.log("  Paneli i adminit:   nuk niset në këtë server (një portë e vetme)");
    console.log("                      hape veçmas: API_URL=<adresa e këtij serveri> npm run admin");
    if (wantsBrowser) openBrowser(PUBLIC_URL + "/");
    return;
  }

  adminServer = app.locals.adminApp.listen(config.adminPort, config.adminBind, () => {
    const scope = ["127.0.0.1", "localhost", "::1"].includes(config.adminBind) ? "vetëm nga ky kompjuter" : `lidhje nga ${config.adminBind}`;
    console.log(`  Paneli i adminit:   ${ADMIN_URL}   (server më vete — ${scope})`);
    console.log(`  Dokumentimi i API:  ${ADMIN_URL}/api/docs`);
    if (wantsBrowser) openBrowser(PUBLIC_URL + "/");
  });
  adminServer.on("error", (e) => {
    adminServer = null;
    console.error(`  ✖ Paneli i adminit s'u nis në portën ${config.adminPort}: ${e.code === "EADDRINUSE" ? "porta është e zënë" : e.message}`);
    console.error("    Faqja kryesore punon normalisht. Ndrysho ADMIN_PORT në .env dhe nise prapë.");
    if (wantsBrowser) openBrowser(PUBLIC_URL + "/");
  });
});
server.on("error", (e) => {
  if (e.code === "EADDRINUSE") return onPublicPortBusy();
  console.error("✖ Serveri s'u nis:", e.message);
  process.exit(1);
});

function shutdown() {
  console.log("\nPo mbyllet serveri…");
  // Simulimi ndalet pa e ndryshuar cilësimin e ruajtur (vazhdon në nisjen tjetër)
  try { app.locals.simulator.stop({ persist: false }); } catch { /* s'ka rëndësi në mbyllje */ }
  app.locals.notifier.stop();
  app.locals.waitlist.stop();
  app.locals.hub.close();
  if (adminServer) adminServer.close();
  server.close(() => {
    app.locals.db.close();
    process.exit(0);
  });
  // Lidhjet e hapura (keep-alive) s'duhet ta mbajnë procesin pezull
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
