"use strict";

const express = require("express");
const { createDb } = require("./db");
const { ensureEnvAdmin } = require("./db/seed");
const { adminAuthStatus } = require("./config");
const { createMetrics } = require("./metrics");
const { createParkingService } = require("./services/parking");
const { createSimulator } = require("./services/simulator");
const { SseHub } = require("./realtime/sse");
const { notFound, errorHandler } = require("./middleware/errors");
const { createIntelligence } = require("./services/intelligence");
const { securityHeaders, writeLimiter } = require("./middleware/security");
const { publicInsights, adminInsights } = require("./routes/insights");
const openapi = require("./docs/openapi");
const { mountSite, mountAdminSite } = require("./sites");

const spotsRoutes = require("./routes/spots");
const bridgeRoutes = require("./routes/bridge");
const eventsRoutes = require("./routes/events");
const qrRoutes = require("./routes/qr");
const visitorRoutes = require("./routes/visitors");
const reservationRoutes = require("./routes/reservations");
const displayRoutes = require("./routes/display");
const historyRoutes = require("./routes/history");
const { createHistory } = require("./services/history");
const { createNotifier } = require("./services/notifier");
const notificationRoutes = require("./routes/notifications");
const { createWaitlist } = require("./services/waitlist");
const waitlistRoutes = require("./routes/waitlist");
const adminRoutes = require("./routes/admin");

// Faqja e Swagger UI — ngarkon asetet nga CDN për të mos shtuar varësi.
const SWAGGER_HTML = `<!DOCTYPE html>
<html lang="sq"><head><meta charset="utf-8"><title>Parkimi API — Dokumentimi</title>
<link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"></head>
<body><div id="ui"></div>
<script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url:"/api/openapi.json",dom_id:"#ui"});</script>
</body></html>`;

// Kthen aplikacionin PUBLIK (faqja e shoferëve + API-ja). Paneli i adminit
// është aplikacion tjetër — app.locals.adminApp — dhe niset në portë më vete.
//
//   splitAdmin = true   serveri publik NUK ka /api/admin/* as dokumentimin e
//                       API-së; ato i ka vetëm serveri i adminit (lokalisht, Docker)
//   splitAdmin = false  një portë e vetme (Render, testet): API-ja e adminit
//                       mbetet te serveri publik, e mbrojtur me kyçje, që paneli
//                       ta arrijë përmes admin-gateway-t. Faqja e panelit as
//                       këtu nuk shërbehet nga serveri publik.
function createApp({ db, config, splitAdmin = false }) {
  const app = express();
  const adminApp = express();
  app.disable("x-powered-by");
  adminApp.disable("x-powered-by");
  const database = db || createDb(config.dbPath);
  const hub = new SseHub();
  const parking = createParkingService(database, config, hub);
  // Simulimi i trafikut (parkingjet online) — i fikur derisa ta nisë admini
  const simulator = createSimulator(database, parking);
  const intel = createIntelligence(database, parking, hub, config);
  const notifier = createNotifier(database, config);
  const waitlist = createWaitlist(database, parking, hub, notifier, config);

  // Autentikimi i adminit: kredencialet vijnë VETËM nga environment-i.
  // Pa variabla të vlefshme, hyrja çaktivizohet me gabim të qartë (pa sekrete).
  const adminAuth = adminAuthStatus(config.adminUsername, config.adminPassword);
  if (adminAuth.enabled) {
    ensureEnvAdmin(database, config.adminUsername);
  } else {
    console.error(`⚠ Hyrja e adminit është e ÇAKTIVIZUAR: ${adminAuth.reason}`);
  }

  // Metrikat Prometheus (numërues anonimë; dështimi i tyre s'prek aplikacionin)
  const metrics = createMetrics(database);
  app.get("/metrics", metrics.handler());

  // Rrugët krijohen një herë dhe montohen te të dy aplikacionet.
  const publicApi = [
    spotsRoutes(database, parking),
    bridgeRoutes(database, parking, hub),
    eventsRoutes(database, parking),
    qrRoutes(database, config, hub, parking),
    visitorRoutes(database, parking, hub),
    reservationRoutes(database, parking, hub),
    publicInsights(intel),
    displayRoutes(database, intel, parking, config),
    historyRoutes(database, createHistory(database, parking, config), config),
    notificationRoutes(database, notifier),
    waitlistRoutes(database, waitlist, parking),
  ];
  const adminApi = [adminRoutes(database, config, hub, adminAuth, parking, simulator), adminInsights(database, intel, parking)];
  const limiter = writeLimiter({ max: config.writesPerMinute || 90 });

  function mountApi(target, { admin }) {
    target.get("/api/health", (req, res) => res.json({ ok: true, uptime_s: Math.round(process.uptime()) }));
    // Konfigurimi publik (pa sekrete) — frontend-i e merr URL-në bazë për QR.
    // "tariff" = tarifa e rezervimit (cent) që frontend-i ta tregojë çmimin para rezervimit.
    target.get("/api/config", (req, res) =>
      res.json({ public_base_url: config.publicBaseUrl || null, tariff: parking.tariff(), pricing: parking.pricing(), notify_before_ms: notifier.BEFORE_MS })
    );
    target.get("/api/realtime", hub.handler());
    if (admin) {
      target.get("/api/openapi.json", (req, res) => res.json(openapi));
      target.get("/api/docs", (req, res) => res.type("html").send(SWAGGER_HTML));
    }
    for (const routes of publicApi) target.use("/api", routes);
    if (admin) for (const routes of adminApi) target.use("/api", routes);
    target.use(notFound);
    target.use(errorHandler);
  }

  // ---- Serveri publik: faqja e shoferëve ----
  app.use(securityHeaders);
  app.use(limiter);
  app.use(metrics.middleware);
  app.use(express.json({ limit: "256kb" }));
  mountSite(app, "public");
  mountApi(app, { admin: !splitAdmin });

  // ---- Serveri i adminit: paneli + API-ja e plotë ----
  adminApp.use(securityHeaders);
  adminApp.use(limiter);
  adminApp.use(metrics.middleware);
  adminApp.use(express.json({ limit: "256kb" }));
  mountAdminSite(adminApp, {
    mode: "local",
    // Adresa e faqes publike, parë nga i njëjti kompjuter që hapi panelin
    publicUrl: (req) => config.publicBaseUrl || `${req.protocol}://${req.hostname}:${config.port || 3000}`,
  });
  mountApi(adminApp, { admin: true });

  // Ekspozohen për serverin, testet dhe mbylljen e pastër.
  app.locals.db = database;
  app.locals.hub = hub;
  app.locals.parking = parking;
  app.locals.simulator = simulator;
  app.locals.intel = intel;
  app.locals.notifier = notifier;
  app.locals.waitlist = waitlist;
  app.locals.adminApp = adminApp;
  return app;
}

module.exports = { createApp };