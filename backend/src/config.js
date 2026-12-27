"use strict";

const path = require("path");
const fs = require("fs");

// Burimi i VETËM i konfigurimit: .env në rrënjën e repo-s (Node 20.12+ e ka
// të integruar; nuk mbishkruan variablat e vendosura tashmë në environment).
// Docker Compose dhe Render i japin variablat direkt — .env është për zhvillim lokal.
const envFile = path.join(__dirname, "..", "..", ".env");
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

// Porta e panelit të adminit (server më vete). Lokalisht/Docker: 3100.
// "off" (ose 0) = ky proces s'e nis panelin. Në Render ka vetëm një portë
// publike, prandaj atje paneli s'niset pa ADMIN_PORT të vendosur enkas.
function adminPort() {
  const raw = String(process.env.ADMIN_PORT || "").trim().toLowerCase();
  if (["off", "0", "false", "no", "none"].includes(raw)) return 0;
  if (raw) return parseInt(raw, 10) || 0;
  return process.env.RENDER ? 0 : 3100;
}

// Orët në faturat PDF. Serverët në cloud punojnë me UTC, prandaj zona jepet enkas.
function timeZone() {
  const zone = (process.env.TIME_ZONE || "").trim() || "Europe/Belgrade";
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return zone; }
  catch { console.error(`⚠ TIME_ZONE="${zone}" nuk njihet — përdoret Europe/Belgrade`); return "Europe/Belgrade"; }
}

const config = {
  port: parseInt(process.env.PORT || "3000", 10),
  // Paneli i adminit hapet në një server tjetër nga faqja publike:
  //   ADMIN_PORT  porta e tij (default 3100)
  //   ADMIN_BIND  nga ku pranon lidhje — default vetëm nga ky kompjuter
  //   API_URL     vetëm për "npm run admin": serveri kryesor ku përcillet API-ja
  adminPort: adminPort(),
  adminBind: (process.env.ADMIN_BIND || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1")).trim(),
  apiUrl: (process.env.API_URL || "").trim().replace(/\/+$/, ""),
  dbPath: process.env.DB_PATH || path.join(__dirname, "..", "data", "parking.db"),
  adminUsername: process.env.ADMIN_USERNAME || "",
  adminPassword: process.env.ADMIN_PASSWORD || "",
  bridgeApiKey: process.env.BRIDGE_API_KEY || "",
  sessionTtlHours: parseFloat(process.env.SESSION_TTL_HOURS || "12"),
  // URL-ja publike e faqes (p.sh. https://autoparkoje.onrender.com) — përdoret
  // në kodet QR që ato të hapen nga telefonat, jo "localhost". Bosh në zhvillim
  // lokal: frontend-i atëherë përdor adresën aktuale të shfletuesit.
  // Në Render mjafton RENDER_EXTERNAL_URL (e vendos vetë platforma).
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, ""),
  timeZone: timeZone(),
  // Sa minuta para daljes së planifikuar dërgohet njoftimi
  notifyBeforeMin: Math.min(120, Math.max(1, parseInt(process.env.NOTIFY_BEFORE_MIN || "10", 10) || 10)),
  // Sa minuta mbahet vendi për të parin në listën e pritjes
  waitlistOfferMin: Math.min(60, Math.max(1, parseInt(process.env.WAITLIST_OFFER_MIN || "10", 10) || 10)),
  // Çelësat Web Push. Bosh = krijohen vetë një herë dhe ruhen në databazë.
  vapidPublicKey: (process.env.VAPID_PUBLIC_KEY || "").trim(),
  vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY || "").trim(),
  // Tarifa për orë (në cent). Paguhet koha reale e qëndrimit; 0 = falas.
  reservationRateCents: parseInt(process.env.RESERVATION_RATE_CENTS || "100", 10),
  // Pragjet e klasifikimit të distancës (shih README: ≤3cm = e zënë, ≤10cm = e lirë)
  occThresholdCm: parseFloat(process.env.OCC_THRESHOLD_CM || "3"),
  maxRangeCm: parseFloat(process.env.MAX_RANGE_CM || "10"),
  // Pas sa sekondash heshtjeje të Arduino-s vendet me sensor shënohen OFFLINE
  sensorOfflineS: parseFloat(process.env.SENSOR_OFFLINE_S || "45"),
  // Simulimi i trafikut te parkingjet online (Parking 2–4): bosh/0/off = i
  // fikur; një numër (p.sh. 70) = nis vetë me atë përqindje zënieje. Admini e
  // ndez/fik edhe nga paneli — zgjedhja e tij ruhet në databazë dhe ka përparësi.
  simulateTraffic: (process.env.SIMULATE_TRAFFIC || "").trim(),
};

// Validimi i kredencialeve të adminit nga environment-i — i NJËJTI mekanizëm
// lokalisht, në Docker dhe në Render (process.env). Placeholder-ët refuzohen
// GJITHMONË; pa variabla të vlefshme, autentikimi i adminit çaktivizohet.
const PLACEHOLDER_PASSWORDS = new Set([
  "ndrysho-kete-fjalekalim",
  "ndrysho-ketë-password",
  "ndrysho-kete-password",
  "changeme",
  "password",
  "admin",
  "12345678",
]);

function adminAuthStatus(username, password) {
  if (!username || !password) {
    return { enabled: false, reason: "ADMIN_USERNAME / ADMIN_PASSWORD mungojnë në environment" };
  }
  if (PLACEHOLDER_PASSWORDS.has(String(password).trim().toLowerCase())) {
    return { enabled: false, reason: "ADMIN_PASSWORD është placeholder — vendos një fjalëkalim real" };
  }
  if (String(password).length < 8) {
    return { enabled: false, reason: "ADMIN_PASSWORD është shumë i shkurtër (min. 8 karaktere)" };
  }
  return { enabled: true, reason: null };
}

module.exports = config;
module.exports.adminAuthStatus = adminAuthStatus;