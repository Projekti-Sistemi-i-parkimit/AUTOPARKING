"use strict";

/* ============================================================
   Bërthama e përbashkët e dy faqeve:
     - faqja publike   (frontend/public — shoferët)
     - paneli i adminit (frontend/admin — server më vete)

   UI    — ndihmës: toast, modal, QR, formatime, tarifa
   Theme — tema e errët / e çelët
   Data  — cache i gjendjes së parkingjeve nga backend-i
   ============================================================ */

/* ---------- Ndihmës të përbashkët ---------- */
const UI = (window.UI = {
  $: (id) => document.getElementById(id),
  esc: (t) =>
    String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  STATUS_SQ: { free: "I lirë", occupied: "I zënë", reserved: "Rezervuar", unknown: "Pa sinjal" },
  badge: (status) => `<span class="badge ${status}">${UI.STATUS_SQ[status] || UI.esc(status)}</span>`,
  fmtDur: (ms) => { const m = Math.floor(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}min` : m >= 1 ? `${m} min` : `${Math.max(0, Math.floor(ms / 1000))} s`; },
  hm: (t) => new Date(t).toTimeString().slice(0, 5),
  // Data dhe ora si "10.12, 23:37". Formatohet me dorë: Chrome nuk e njeh gjuhën
  // "sq" te Intl dhe kalonte në formatin e shfletuesit (p.sh. 12/10, 11:37 PM).
  fmtDt: (s) => {
    if (!s) return "—";
    const d = new Date(typeof s === "number" ? s : s.includes("T") ? s : s + "Z");
    if (isNaN(d)) return UI.esc(s);
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  toast(msg, type = "info", ms = 3800) {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    UI.$("toasts").appendChild(el);
    setTimeout(() => el.remove(), ms);
  },

  onModalClose: null,
  modal(html, { wide = false } = {}) {
    const box = UI.$("modalBox");
    box.className = "modal-box" + (wide ? " wide" : "");
    box.innerHTML = `<button class="modal-close" onclick="UI.closeModal()" aria-label="Mbyll">✕</button>` + html;
    UI.$("modal").hidden = false;
  },
  closeModal() {
    UI.$("modal").hidden = true;
    const fn = UI.onModalClose;
    UI.onModalClose = null;
    if (fn) fn();
  },

  qrSvg(text, cells = 3) {
    try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag(cells, 0); }
    catch { return "<small>QR s'u gjenerua</small>"; }
  },

  // Targa: shkronja/numra me vija ose hapësira, p.sh. 01-234-AB
  normPlate: (p) => String(p || "").trim().toUpperCase().replace(/\s+/g, " "),
  validPlate: (p) => /^[A-Z0-9][A-Z0-9 -]{2,14}$/.test(p),
  normPhone: (p) => String(p || "").replace(/[\s\-()./]/g, ""),
  validPhone: (p) => /^\+?\d{6,15}$/.test(p),

  // Baza e URL-ve në kodet QR, me përparësi:
  //   1) mbivendosja lokale (Admin → Cilësimet / QR, localStorage)
  //   2) PUBLIC_BASE_URL e serverit (merret nga /api/config në nisje)
  //   3) adresa aktuale e shfletuesit
  // Kështu QR-të e printuara nuk përmbajnë "localhost" (telefonat s'e hapin dot).
  serverPublicUrl: "",
  qrBase: () =>
    (localStorage.getItem("pi_public_url") || "").trim().replace(/\/+$/, "") ||
    UI.serverPublicUrl ||
    location.origin,
  // URL-ja që kodohet në QR-kodin e një vendi parkimi.
  spotUrl: (key) => `${UI.qrBase()}/#/p/${encodeURIComponent(key)}`,
  lotOf: (key) => LOTS[String(key || "").split("-")[0]] || null,

  // Tarifa e rezervimit (vjen nga /api/config) dhe formatimi i shumave
  tariff: { rate_cents: 100, currency: "EUR" },
  pricing: {},
  tariffOf: (key) => UI.pricing[String(key || "")[0]] || UI.tariff,
  // Shuma e një rezervimi: para hyrjes dihet vetëm tarifa, pastaj shuma e çastit
  // (kur koha po ecën, shuma ndryshon vetë në faqe — shih UI.tick)
  owed: (r) => (r.running ? `<span data-owed="${+r.since}" data-rate="${+(r.rate_cents ?? UI.tariffOf(r.key).rate_cents)}" data-credit="${+r.credit_cents || 0}">${UI.money(UI.runningCents(r.since, r.rate_cents ?? UI.tariffOf(r.key).rate_cents, r.credit_cents))}</span>`
    : r.status === "reserved" && !r.paid ? `${UI.money(UI.tariffOf(r.key).rate_cents)}/orë` : UI.money(r.amount_cents)),
  // Kohëmatësi i pagesës: 0:12:34 që nga rezervimi; çdo orë e nisur paguhet e plotë
  clockTxt: (since) => { const s = Math.max(0, Math.floor((Date.now() - since) / 1000)), z = (n) => String(n).padStart(2, "0"); return `${Math.floor(s / 3600)}:${z(Math.floor(s / 60) % 60)}:${z(s % 60)}`; },
  clock: (r) => `<span class="mono bill-clock" data-since="${+r.since}">${UI.clockTxt(r.since)}</span>`,
  runningCents: (since, rate, credit) => Math.max(0, Math.max(1, Math.ceil((Date.now() - since) / 3600_000)) * rate - (credit || 0)),
  tick() {
    const put = (el, txt) => { if (el.textContent !== txt) el.textContent = txt; };
    document.querySelectorAll("[data-since]").forEach((el) => put(el, UI.clockTxt(+el.dataset.since)));
    document.querySelectorAll("[data-owed]").forEach((el) => put(el, UI.money(UI.runningCents(+el.dataset.owed, +el.dataset.rate, +el.dataset.credit))));
  },
  money: (cents) => `${((cents || 0) / 100).toFixed(2)} €`,
  PAY_METHOD: { card: "kartelë bankare", ebanking: "e-banking", cash: "kesh te sporteli" },
});
setInterval(UI.tick, 1000);
UI.$("modal").addEventListener("click", (e) => { if (e.target.id === "modal") UI.closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !UI.$("modal").hidden) UI.closeModal(); });
window.addEventListener("hashchange", () => UI.closeModal());

/* ---------- Tema ---------- */
const Theme = (window.Theme = {
  set(name) {
    document.documentElement.setAttribute("data-theme", name);
    localStorage.setItem("pi_theme", name);
    UI.$("themeGlass").classList.toggle("on", name === "glass");
    UI.$("themeDark").classList.toggle("on", name === "dark");
  },
  init() {
    this.set(localStorage.getItem("pi_theme") || "dark");
    UI.$("themeGlass").onclick = () => this.set("glass");
    UI.$("themeDark").onclick = () => this.set("dark");
  },
});

/* ---------- Cache i të dhënave nga backend-i ---------- */
const Data = (window.Data = {
  state: { spots: {}, res: [], sessions: [] },
  stats: null,
  // Të shoferit të kësaj pajisjeje — me llogari OSE vetëm me targë (mysafir)
  // unpaid = rezervime që s'u përdorën (skaduan) dhe kanë mbetur pa paguar
  mine: { parking: [], pending: null, reservations: [], unpaid: [] },

  // Kërkesat mund të kthehen jo sipas radhës (rrjet i ngadaltë, shumë ngjarje
  // njëherësh): një përgjigje më e vjetër nuk e mbishkruan kurrë një më të re.
  asked: { state: 0, mine: 0 }, shown: { state: 0, mine: 0 },

  async refreshState() {
    const n = ++this.asked.state;
    const state = await API.state();
    if (n < this.shown.state) return;
    this.shown.state = n;
    this.state = state;
  },
  async refreshStats() { this.stats = await API.stats(); },
  async refreshMine() {
    const empty = { parking: [], pending: null, reservations: [], unpaid: [] };
    const n = ++this.asked.mine;
    if (!API.identity()) { this.shown.mine = n; this.mine = empty; return; }
    try {
      const [p, r] = await Promise.all([API.myParking(), API.myReservations()]);
      if (n < this.shown.mine) return;
      this.shown.mine = n;
      this.mine = {
        parking: p.data || [],
        pending: p.pending || null,
        reservations: (r.data || []).filter((x) => ["reserved", "active"].includes(x.status)),
        unpaid: (r.data || []).filter((x) => x.status === "expired" && x.paid === false && x.billed_from != null),
      };
    } catch {
      if (!API.identity()) this.mine = empty;
    }
  },

  reservationOf(key) {
    const now = Date.now();
    return this.state.res.find((r) => r.key === key && (!r.start || r.start <= now)) || null;
  },
  // Statusi vizual: "reserved" kur vendi është i lirë por ka rezervim aktiv.
  displayStatus(key) {
    const st = this.state.spots[key]?.status || "unknown";
    return st === "free" && this.reservationOf(key) ? "reserved" : st;
  },
  isMine(key) { return this.mine.parking.some((p) => p.key === key); },
  myReservation(key) { return this.mine.reservations.find((r) => r.key === key && r.status === "reserved") || null; },
  // Rezervimi im (në pritje ose me veturën brenda) me faturë ende TË PAPAGUAR
  myDue(key) { return this.mine.reservations.find((r) => r.key === key && r.paid === false && r.amount_cents > 0) || null; },

  // Fatura ime për këtë vend, kur koha e pagesës po ecën
  myRunning(key) { const r = this.myDue(key); return r?.running ? r : null; },

  lotCounts(lotId) {
    const c = { total: ParkGeo.total(LOTS[lotId]), free: 0, occupied: 0, reserved: 0, unknown: 0 };
    for (let n = 1; n <= c.total; n++) c[this.displayStatus(`${lotId}-P${n}`)]++;
    return c;
  },
});
