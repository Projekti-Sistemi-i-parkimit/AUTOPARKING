"use strict";

/* ============================================================
   API-ja e panelit të adminit dhe e urës së Arduino-s.
   Ngarkohet VETËM nga paneli i adminit (frontend/admin) — faqja publike
   nuk e ka këtë skedar. Zgjeron objektin API nga shared/js/api.js.
   Asnjë kredencial apo çelës nuk është i koduar këtu.
   ============================================================ */

(() => {
  const { get, post, put, del } = API.http;

  Object.assign(API, {
    // Ura (çelësi jepet nga operatori në pajisjen me Arduino — s'ka çelës të koduar)
    pushSensor: (spots, apiKey) => post("/api/sensor", { spots }, { apiKey }),
    bridgeEvent: (type, apiKey, details) => post("/api/events", details ? { type, details } : { type }, { apiKey }),
    bridgeBarrier: (status, apiKey, reason, gate) =>
      post("/api/barrier", { status, ...(reason ? { reason } : {}), ...(gate ? { gate } : {}) }, { apiKey }),

    // Hyrja e parë: llogaria e adminit caktohet nga vetë përdoruesi (vetëm lokalisht)
    adminSetupStatus: () => get("/api/admin/setup"),
    adminSetup: async (username, password) => {
      const r = await post("/api/admin/setup", { username, password });
      API.store.adminToken = r.token;
      API.store.admin = { username: r.username, role: r.role, expires_at: r.expires_at, must_change_password: false };
      return r;
    },

    // Stafi e merr gjendjen me emra dhe targa (publiku i ka të maskuara)
    state: () => get("/api/state", { auth: "admin" }),
    spot: (key) => get(`/api/spots/${encodeURIComponent(key)}`, { auth: "admin" }),
    gateEvents: (params = {}) => get(`/api/events?${new URLSearchParams(params)}`, { auth: "admin" }),
    adminAlerts: () => get("/api/admin/alerts", { auth: "admin" }),
    adminHealth: () => get("/api/admin/health", { auth: "admin" }),
    adminAnalytics: (days) => get(`/api/admin/analytics?days=${days}`, { auth: "admin" }),
    adminHeat: () => get("/api/admin/heat", { auth: "admin" }),
    adminForecast: (sector) => get(`/api/admin/forecast?sector=${sector}`, { auth: "admin" }),
    adminReplay: (sector, minutes) => get(`/api/admin/replay?sector=${sector}&minutes=${minutes}`, { auth: "admin" }),
    adminPricing: () => get("/api/admin/pricing", { auth: "admin" }),
    adminSetPricing: (sector, body) => put(`/api/admin/pricing/${sector}`, body, { auth: "admin" }),
    adminSpotKind: (key, kind) => post(`/api/admin/spots/${encodeURIComponent(key)}/kind`, { kind }, { auth: "admin" }),

    // Admin
    adminLogin: async (username, password) => {
      const r = await post("/api/admin/login", { username, password });
      API.store.adminToken = r.token;
      API.store.admin = {
        username: r.username,
        role: r.role,
        expires_at: r.expires_at,
        must_change_password: !!r.must_change_password,
      };
      return r;
    },
    adminChangePassword: async (currentPassword, newPassword) => {
      const r = await post(
        "/api/admin/password",
        { current_password: currentPassword, new_password: newPassword },
        { auth: "admin" }
      );
      const a = API.store.admin;
      if (a) API.store.admin = { ...a, must_change_password: false };
      return r;
    },
    adminLogout: async () => {
      try { await post("/api/admin/logout", undefined, { auth: "admin" }); } catch { /* sesioni mund të ketë skaduar */ }
      API.store.adminToken = null; API.store.admin = null;
    },
    adminMe: () => get("/api/admin/me", { auth: "admin" }),
    adminUsers: () => get("/api/admin/users", { auth: "admin" }),
    adminApiKeys: () => get("/api/admin/api-keys", { auth: "admin" }),
    adminCreateApiKey: (body) => post("/api/admin/api-keys", body, { auth: "admin" }),
    adminRevokeApiKey: (id) => del(`/api/admin/api-keys/${id}`, { auth: "admin" }),
    adminAudit: (params = {}) => get(`/api/admin/audit-log?${new URLSearchParams(params)}`, { auth: "admin" }),
    adminBarrier: (status, reason) => post("/api/admin/barrier", { status, reason }, { auth: "admin" }),
    adminNetwork: () => get("/api/admin/network", { auth: "admin" }),
    adminVisitors: () => get("/api/admin/visitors", { auth: "admin" }),
    adminReservations: () => get("/api/admin/reservations", { auth: "admin" }),
    adminInvoices: () => get("/api/admin/invoices", { auth: "admin" }),
    adminPayReservation: (id) => post(`/api/admin/reservations/${id}/pay`, undefined, { auth: "admin" }),
    adminSetSpotStatus: (key, status) => post(`/api/admin/spots/${encodeURIComponent(key)}/status`, { status }, { auth: "admin" }),
    // Simulimi i trafikut te parkingjet online (Parking 2–4)
    adminSimulator: () => get("/api/admin/simulator", { auth: "admin" }),
    adminSimulatorAction: (action, targetPct) =>
      post("/api/admin/simulator", { action, ...(targetPct != null ? { target_pct: targetPct } : {}) }, { auth: "admin" }),
  });
})();
