"use strict";

/* ============================================================
   Paneli i adminit — korniza e aplikacionit.

   Ky aplikacion shërbehet nga një server MË VETE (porta ADMIN_PORT ose
   admin-gateway), jo nga faqja publike e shoferëve. Pa u kyçur shihet
   vetëm faqja e hyrjes.

   Adresat (hash):  #/overview  #/spots  #/visitors  #/reservations  #/qr
                    #/sensors   #/arduino  #/gate  #/users  #/keys
                    #/audit     #/settings

   Seksionet janë te admin.js, ura USB e Arduino-s te serial.js.
   ============================================================ */

/* ---------- SSE: përditësimet në kohë reale ---------- */
const Live = (window.Live = {
  es: null, timer: null,

  connect() {
    if (this.es) return;
    this.es = new EventSource("/api/realtime"); // rilidhje automatike nga shfletuesi
    let lost = false;
    this.es.onopen = () => { this.setStatus(true); if (lost) this.push(); lost = false; };
    this.es.onerror = () => { lost = true; this.setStatus(false); };
    const on = (name, fn) => this.es.addEventListener(name, (e) => { let d = null; try { d = JSON.parse(e.data); } catch { /* bosh */ } fn(d || {}); });

    on("spot_update", (d) => {
      if (d.key) Data.state.spots[d.key] = { status: d.status, cm: d.cm, verified: !!d.verified };
      this.push();
    });
    on("stats", (d) => { Data.stats = d; this.push(); });
    // Ura USB: skanimet, rezervimet dhe pagesat shkojnë menjëherë te Arduino
    on("reservation", (d) => { SerialBridge.onServerEvent("reservation", d); this.push(); });
    on("qr_scan", (d) => { SerialBridge.onServerEvent("qr_scan", d); this.push(); });
    // Skanim i refuzuar në një vend të rezervuar → LCD-ja e maketës njofton shoferin
    on("qr_denied", (d) => { SerialBridge.onServerEvent("qr_denied", d); });
    on("gate_event", (d) => {
      // details: "A-P3", "A-P3 · faturë e papaguar" (rezervim pa pagesë) ose
      // "A-P3 · vend i rezervuar — skanim i refuzuar"
      const spotKey = String(d.details || "").split(" ")[0];
      const unpaid = /papaguar/.test(d.details || "");
      const reserved = d.reason === "reserved" || /rezervuar/.test(d.details || "");
      const spot = spotKey ? ` (${spotKey})` : "";
      const MSG = {
        entry: ["Hyrje në parking", "info"],
        exit: [`Dalje nga parkingu${spot}`, "info"],
        denied: [reserved
          ? `Skanim i refuzuar${spot}: vendi është i rezervuar — shoferi u njoftua të ndërrojë vend`
          : unpaid
          ? `Dalja u refuzua${spot}: fatura e rezervimit s'është paguar`
          : `Dalja u refuzua${spot}: QR-kodi i vendit s'është skanuar`, "error"],
        full: ["Parkingu 1 është plot — barriera e hyrjes mbetet e mbyllur", "error"],
      }[d.type];
      if (MSG && Shell.entered) UI.toast(MSG[0], MSG[1], d.type === "denied" ? 6000 : 3800);
      this.push();
    });
    on("barrier_update", (d) => {
      SerialBridge.onServerEvent("barrier_update", d);
      const gates = d.gates || { in: d.status, out: d.status };
      const which = d.gate === "in" ? "Barriera e hyrjes" : d.gate === "out" ? "Barriera e daljes" : "Barrierat";
      const st = d.gate ? gates[d.gate] : d.status;
      if (Shell.entered) UI.toast(`${which}: ${st === "open" ? "u hap" : st === "closed" ? "u mbyll" : "gabim"}`, st === "error" ? "error" : "ok");
      this.push();
    });
  },

  setStatus(on) {
    UI.$("liveChip").classList.toggle("on", on);
    UI.$("liveText").textContent = on ? "Live" : "Offline";
  },

  // Rifreskim i buferuar — shmang render-e të shumëfishta për breshëri ngjarjesh.
  push() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => Router.liveUpdate(), 160);
  },
});

/* ---------- Router-i (hash) ---------- */
const Router = (window.Router = {
  seq: 0,

  // "#/spots" → "spots" (pranohet edhe forma e vjetër "#/admin/spots")
  section() {
    const m = (location.hash || "").match(/^#\/(?:admin\/?)?([a-z-]*)/);
    return (m && m[1]) || "";
  },

  async render() {
    if (!Shell.entered) return;
    const seq = ++this.seq;
    const ok = await Admin.render(UI.$("view"), this.section());
    if (seq !== this.seq) return;
    if (!ok) { Shell.leave(API.store.admin ? "" : "Sesioni skadoi — kyçu përsëri."); return; }
    Shell.paintNav();
  },

  async go() {
    UI.closeModal();
    Shell.closeMenu();
    await this.render();
    window.scrollTo(0, 0);
  },

  // Ngjarje live: rifreskohen vetëm faqet pa formularë/log (p.sh. jo "Lidhja
  // Arduino", që të mos fshihet log-u serial, dhe jo kur ka dritare të hapur).
  // Seksionet me fusha kërkimi/filtra (Vendet, Vizitorët) rifreskojnë vetëm
  // të dhënat përmes Admin.onLive — fusha ku po shkruhet nuk preket.
  LIVE: ["overview", "reservations", "sensors", "gate"],
  liveUpdate() {
    if (!Shell.entered || !UI.$("modal").hidden) return;
    if (Admin.onLive) Admin.onLive();
    else if (this.LIVE.includes(Admin.section)) this.render();
  },
});
window.addEventListener("hashchange", () => Router.go());

/* ---------- Korniza: hyrja ⇄ paneli, menyja anësore ---------- */
const Shell = (window.Shell = {
  entered: false,

  // Pas kyçjes: shfaq panelin dhe hap seksionin nga adresa
  enter() {
    const me = API.store.admin;
    if (!me || me.must_change_password) return this.leave();
    this.entered = true;
    UI.$("loginScreen").hidden = true;
    UI.$("loginScreen").innerHTML = "";
    UI.$("adminShell").hidden = false;
    UI.$("adminUser").innerHTML = `
      <span class="avatar">${UI.esc(me.username[0].toUpperCase())}</span>
      <span style="min-width:0"><b>${UI.esc(me.username)}</b><small>${UI.esc(me.role)}</small></span>`;
    this.paintNav();
    Live.connect();
    Router.go();
  },

  // Pa sesion: shihet vetëm faqja e hyrjes
  leave(message) {
    this.entered = false;
    UI.closeModal();
    UI.$("view").innerHTML = "";
    Admin.showLogin(message);
  },

  paintNav() {
    const me = API.store.admin;
    if (!me) return;
    UI.$("navLinks").innerHTML = Admin.navFor(me.role).map((n) =>
      n.sep ? `<div class="side-sep"></div>` :
      `<a href="#/${n.id}" class="${n.id === Admin.section ? "on" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true">${n.icon}</svg><span>${n.label}</span></a>`
    ).join("");
    const title = Admin.labelOf(Admin.section);
    UI.$("adminTitle").textContent = title;
    document.title = `${title} — AutoParking Admin`;
  },

  closeMenu() {
    UI.$("side").classList.remove("open");
    UI.$("sideScrim").hidden = true;
    UI.$("hamburger").setAttribute("aria-expanded", "false");
  },

  init() {
    UI.$("hamburger").onclick = () => {
      const open = UI.$("side").classList.toggle("open");
      UI.$("sideScrim").hidden = !open;
      UI.$("hamburger").setAttribute("aria-expanded", String(open));
    };
    UI.$("sideScrim").onclick = () => this.closeMenu();
    UI.$("adminLogout").onclick = () => Admin.logout();
  },
});

/* ---------- Nisja ---------- */
// Kyçje / çkyçje / ndryshim fjalëkalimi
document.addEventListener("admin:changed", () => (API.store.admin ? Shell.enter() : Shell.leave()));
document.addEventListener("admin:expired", () => Shell.leave("Sesioni skadoi — kyçu përsëri."));

// Treguesi i modalitetit DEMO (matje të simuluara) — i dukshëm në çdo seksion.
SerialBridge.onModeChange = () => { UI.$("demoChip").hidden = !SerialBridge.isDemo(); };

// Mbyllja e skedës me urën USB të lidhur do ta linte Parking 1 pa sensorë
window.addEventListener("beforeunload", (e) => {
  if (SerialBridge.isConnected()) { e.preventDefault(); e.returnValue = ""; }
});

Theme.init();
Shell.init();

// Adresa e faqes publike: për lidhjen "Hap faqen publike" dhe për kodet QR
// (QR-të duhet të hapin faqen e shoferëve, jo këtë server administrimi).
(async () => {
  let site = {}, cfg = {};
  try { site = await (await fetch("/admin-site.json")).json(); } catch { /* s'ka */ }
  if (site && site.mode) Admin.site = site;
  // Faqja e hyrjes e di tani me cilin server është lidhur
  if (API.store.admin) Shell.enter();
  else Shell.leave();
  try { cfg = await API.config(); } catch { /* serveri s'u arrit — provohet prapë në kyçje */ }
  const pub = String(cfg?.public_base_url || site?.public_url || "").replace(/\/+$/, "");
  UI.serverPublicUrl = pub;
  if (pub) UI.$("publicLink").href = pub + "/";
  else UI.$("publicLink").hidden = true;
  if (cfg?.pricing) UI.pricing = cfg.pricing;
  if (cfg?.tariff && Number.isFinite(cfg.tariff.rate_cents)) UI.tariff = cfg.tariff;
  // Paneli i lidhur me një server tjetër (cloud): trego qartë me cilin
  if (site?.mode === "gateway" && pub) {
    const info = UI.$("serverInfo");
    info.hidden = false;
    info.innerHTML = `<br>Serveri: <b>${UI.esc(pub.replace(/^https?:\/\//, ""))}</b>`;
  }
  if (Shell.entered && Admin.section === "qr") Router.render();
})();

