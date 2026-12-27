"use strict";

/* ============================================================
   Shërbimi i centralizuar i API-së (pjesa publike — e përbashkët).
   Thirrjet e adminit dhe të urës së Arduino-s janë te admin/js/api-admin.js
   dhe ngarkohen VETËM nga paneli i adminit.
   - Një pikë e vetme për URL-në bazë, gabimet HTTP, JSON dhe autentikimin.
   - Token-ët: admini dhe vizitori (localStorage). Llogaria e vizitorit
     (emër opsional + telefon + targë) regjistrohet një herë — pajisja e mban
     token-in dhe përdoruesi njihet automatikisht në çdo vizitë.
   - REGJISTRIMI NUK ËSHTË I DETYRUESHËM: pa llogari, pajisja mban mend vetëm
     targën ("mysafir" — store.guest) dhe çdo veprim (rezervim, parkim,
     gjetje e veturës) bëhet me të. API.identity() kthen kush është shoferi.
   - Asnjë kredencial apo çelës nuk është i koduar në këtë skedar.
   ============================================================ */

const API = (() => {
  // E njëjta origjinë — serveri që shërben faqen shërben (ose përcjell) edhe API-në.
  const BASE = "";

  const store = {
    get adminToken() { return localStorage.getItem("pi_admin_token"); },
    set adminToken(v) { v ? localStorage.setItem("pi_admin_token", v) : localStorage.removeItem("pi_admin_token"); },
    get admin() { try { return JSON.parse(localStorage.getItem("pi_admin") || "null"); } catch { return null; } },
    set admin(v) { v ? localStorage.setItem("pi_admin", JSON.stringify(v)) : localStorage.removeItem("pi_admin"); },
    get visitor() { try { return JSON.parse(localStorage.getItem("pi_visitor") || "null"); } catch { return null; } },
    set visitor(v) {
      v ? localStorage.setItem("pi_visitor", JSON.stringify(v)) : localStorage.removeItem("pi_visitor");
      document.dispatchEvent(new CustomEvent("visitor:changed"));
    },
    // Mysafiri: vetura e ruajtur në këtë pajisje pa llogari { plate, phone?, name? }
    get guest() { try { return JSON.parse(localStorage.getItem("pi_guest") || "null"); } catch { return null; } },
    set guest(v) {
      v ? localStorage.setItem("pi_guest", JSON.stringify(v)) : localStorage.removeItem("pi_guest");
      document.dispatchEvent(new CustomEvent("visitor:changed"));
    },
    get bridgeKey() { return localStorage.getItem("pi_bridge_key") || ""; },
    set bridgeKey(v) { v ? localStorage.setItem("pi_bridge_key", v) : localStorage.removeItem("pi_bridge_key"); },
    get rememberedUser() { return localStorage.getItem("pi_remember_user") || ""; },
    set rememberedUser(v) { v ? localStorage.setItem("pi_remember_user", v) : localStorage.removeItem("pi_remember_user"); },
    // Token-ët e QR-ve të rezervimeve TË MIA — vetëm në këtë pajisje.
    // Serveri mban vetëm hash-e, prandaj lista jeton këtu.
    get myReservations() { try { return JSON.parse(localStorage.getItem("pi_my_res") || "[]"); } catch { return []; } },
    set myReservations(v) { localStorage.setItem("pi_my_res", JSON.stringify((v || []).slice(-10))); },
  };

  // status = kodi HTTP; data = trupi i përgjigjes së serverit (kur ka);
  // code = kodi i gabimit për logjikën e faqes, p.sh. "spot_reserved" | "unpaid".
  class ApiError extends Error {
    constructor(status, message, data) {
      super(message);
      this.status = status;
      this.data = data && typeof data === "object" ? data : null;
      this.code = this.data?.code || null;
    }
  }

  // Thirrja bazë: kthen JSON ose hedh ApiError me mesazhin e serverit.
  // blob: true → skedar (p.sh. fatura PDF); gabimet mbeten JSON.
  async function request(method, path, { body, auth, apiKey, blob } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth === "admin" && store.adminToken) headers["Authorization"] = `Bearer ${store.adminToken}`;
    if (auth === "visitor" && store.visitor?.token) headers["Authorization"] = `Bearer ${store.visitor.token}`;
    if (apiKey) headers["x-api-key"] = apiKey;

    let res;
    try {
      res = await fetch(BASE + path, {
        method, headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(0, "S'ka lidhje me serverin — kontrollo që backend-i është duke punuar");
    }
    if (blob && res.ok) return res.blob();
    let json = null;
    try { json = await res.json(); } catch { /* trup bosh */ }
    if (!res.ok) {
      // Token admini i skaduar/i pavlefshëm → pastro sesionin dhe njofto UI-në.
      if (res.status === 401 && auth === "admin" && store.adminToken) {
        store.adminToken = null; store.admin = null;
        document.dispatchEvent(new CustomEvent("admin:expired"));
      }
      if (res.status === 401 && auth === "visitor" && store.visitor) {
        // Token i vjetër: pajisja vazhdon ta njohë veturën si mysafir
        const old = store.visitor;
        if (old.plate) localStorage.setItem("pi_guest", JSON.stringify({ plate: old.plate, phone: old.phone || "", name: old.name || "" }));
        store.visitor = null;
      }
      throw new ApiError(res.status, json?.error || `Gabim ${res.status}`, json);
    }
    return json;
  }

  const get = (p, o) => request("GET", p, o);
  const post = (p, body, o = {}) => request("POST", p, { ...o, body });
  const put = (p, body, o = {}) => request("PUT", p, { ...o, body });
  const del = (p, o) => request("DELETE", p, o);

  // Kush është shoferi në këtë pajisje: llogaria, mysafiri ose askush (null).
  const identity = () => {
    const v = store.visitor;
    if (v?.token) return { plate: v.plate, phone: v.phone || "", name: v.name || "", account: true };
    const g = store.guest;
    return g?.plate ? { plate: g.plate, phone: g.phone || "", name: g.name || "", account: false } : null;
  };
  const asMe = () => (store.visitor?.token ? { auth: "visitor" } : {});
  const guestQuery = () => (store.visitor?.token ? "" : `?plate=${encodeURIComponent(store.guest?.plate || "")}`);
  // start = fillimi i rezervimit, kur i njëjti vend është rezervuar disa herë
  const tokenOf = (key, start) => [...store.myReservations].reverse().find((x) => x.key === key && (start == null || x.start === start))?.token || null;

  return {
    ApiError, store, identity, reservationTokenOf: tokenOf,
    // Thirrjet bazë — i përdor edhe admin/js/api-admin.js (paneli i adminit)
    http: { get, post, put, del },

    // Publike / lexim
    health: () => get("/api/health"),
    config: () => get("/api/config"),
    state: () => get("/api/state"),
    stats: (sector) => get(`/api/stats${sector ? `?sector=${encodeURIComponent(sector)}` : ""}`),
    spots: (params = {}) => get(`/api/spots?${new URLSearchParams(params)}`),
    spot: (key) => get(`/api/spots/${encodeURIComponent(key)}`),
    readings: (key, params = {}) => get(`/api/spots/${encodeURIComponent(key)}/readings?${new URLSearchParams(params)}`),
    sensors: () => get("/api/sensors"),
    forecast: (sector) => get(`/api/forecast?sector=${encodeURIComponent(sector)}`),
    display: () => get("/api/display"),
    gateEvents: (params = {}) => get(`/api/events?${new URLSearchParams(params)}`),
    barrier: () => get("/api/barrier"),
    barrierEvents: (params = {}) => get(`/api/barrier/events?${new URLSearchParams(params)}`),

    // QR
    qrInfo: (key) => get(`/api/qr/${encodeURIComponent(key)}`),
    // "Parkova këtu": me llogari targa merret vetë (plate vetëm kur ndryshon);
    // mysafiri dërgon targën e ruajtur në pajisje
    qrScan: (code, plate) => {
      const p = plate || (store.visitor?.token ? "" : store.guest?.plate || "");
      return post("/api/qr/scan", p ? { code, plate: p } : { code }, asMe());
    },
    qrFind: (plate) => get(`/api/qr/find?plate=${encodeURIComponent(plate)}`),

    // Vizitorët — llogaria: telefon + targë (+ emër opsional)
    visitorLogin: async ({ phone, plate, name }) => {
      const r = await post("/api/login", { phone, plate, name: name || "" });
      localStorage.removeItem("pi_guest");
      store.visitor = { token: r.token, name: r.name, phone: r.phone, plate: r.plate };
      return r;
    },
    // "Harro këtë pajisje": fshihet edhe llogaria e kyçur, edhe mysafiri
    visitorLogout: () => { localStorage.removeItem("pi_guest"); store.visitor = null; },
    me: () => get("/api/me", { auth: "visitor" }),
    updateMe: async (body) => {
      const r = await put("/api/me", body, { auth: "visitor" });
      if (store.visitor) store.visitor = { ...store.visitor, ...r };
      return r;
    },
    myParking: () => get(`/api/my/parking${guestQuery()}`, asMe()),
    leaveParking: (key) =>
      post(`/api/my/parking/${encodeURIComponent(key)}/leave`,
        store.visitor?.token ? undefined : { plate: store.guest?.plate || "" }, asMe()),
    // Pagesa e qëndrimit pa rezervim (demo)
    payParking: (key, method) =>
      post(`/api/my/parking/${encodeURIComponent(key)}/pay`,
        { method, ...(store.visitor?.token ? {} : { plate: store.guest?.plate || "" }) }, asMe()),
    // Rezervimi: Mënyra A { key, start?, end } ose Mënyra B { key, start?, open_ended }.
    // Token-i i QR-së kthehet vetëm një herë — ruhet lokalisht te myReservations.
    reserve: async (key, opts = {}) => {
      const body = typeof opts === "number" ? { key, end: opts } : { key, ...opts };
      if (!store.visitor?.token) {
        // Pa llogari: mjafton targa (telefoni/emri vetëm nëse i ka dhënë)
        const g = store.guest || {};
        if (!body.plate) body.plate = g.plate;
        if (!body.phone && g.phone) body.phone = g.phone;
        if (body.name == null && g.name) body.name = g.name;
      }
      const r = await post("/api/reserve", body, asMe());
      if (r.token) {
        store.myReservations = [...store.myReservations.filter((x) => x.token !== r.token),
          { token: r.token, key: r.key, start: r.start }];
      }
      return r;
    },
    // Anulimi: me llogari sipas vendit; pa llogari me token-in e rezervimit
    // që e mban kjo pajisje. method = paguaj dhe anulo (kur koha ka filluar).
    cancelReserve: async (key, method) => {
      const tk = tokenOf(key), body = method ? { method } : {};
      if (store.visitor?.token) {
        try { return await del(`/api/reserve/${encodeURIComponent(key)}`, { auth: "visitor", body }); }
        catch (e) { if (!tk || !store.visitor || e.code === "cancel_unpaid") throw e; }
      }
      if (!tk) throw new ApiError(403, "Ky rezervim u bë nga një pajisje tjetër — hape me QR-kodin e rezervimit për ta anuluar");
      return post(`/api/reservation/${encodeURIComponent(tk)}/cancel`, body);
    },
    reservationCancel: (token, method) => post(`/api/reservation/${encodeURIComponent(token)}/cancel`, method ? { method } : {}),
    // Pagesa online e faturës së rezervimit (demo: simulohet, pa të dhëna kartele)
    reservationPay: (token, method) => post(`/api/reservation/${encodeURIComponent(token)}/pay`, { method }),
    myReservations: () => get(`/api/my/reservations${guestQuery()}`, asMe()),
    // "+1 orë": me llogari, ose me token-in e rezervimit që e mban pajisja.
    // until = ora që sheh shoferi, që klikimi i dyfishtë të mos shtojë dy orë
    extend: async (key, until, start) => {
      const tk = tokenOf(key, start);
      return tk ? post(`/api/reservation/${encodeURIComponent(tk)}/extend`, { until })
        : post(`/api/my/reservations/${encodeURIComponent(key)}/extend`, { until }, { auth: "visitor" });
    },
    // Lista e pritjes (hyrja kërkon llogari)
    waitlist: () => get("/api/waitlist", asMe()),
    waitlistJoin: (sector) => post("/api/waitlist", { sector }, { auth: "visitor" }),
    waitlistLeave: () => del("/api/waitlist", { auth: "visitor" }),
    waitlistAccept: async () => {
      const r = await post("/api/waitlist/accept", {}, { auth: "visitor" });
      store.myReservations = [...store.myReservations, { token: r.token, key: r.key, start: r.start }];
      return r;
    },
    // Njoftimet në pajisje (Web Push)
    pushKey: () => get("/api/push/key"),
    pushSubscribe: (body) => post("/api/push/subscribe", body, asMe()),
    // Historiku im: vetëm me llogari
    history: (params = {}) => get(`/api/my/history?${new URLSearchParams(params)}`, { auth: "visitor" }),
    historyStats: () => get("/api/my/history/stats", { auth: "visitor" }),
    historyInvoice: (id, lang) => get(`/api/my/history/${encodeURIComponent(id)}/invoice.pdf?lang=${lang}`, { auth: "visitor", blob: true }),
    reservation: (token) => get(`/api/reservation/${encodeURIComponent(token)}`),
    reservationCheckin: (token) => post(`/api/reservation/${encodeURIComponent(token)}/checkin`),
    reservationExtend: (token, until) => post(`/api/reservation/${encodeURIComponent(token)}/extend`, { until }),
    reservationCheckout: (token) => post(`/api/reservation/${encodeURIComponent(token)}/checkout`),
  };
})();