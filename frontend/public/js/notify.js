"use strict";

/* ============================================================
   Njoftimet: shiriti në faqe ("edhe 10 min" · "+1 orë") dhe njoftimet në
   pajisje (Web Push, sw.js) që vijnë edhe me faqen e mbyllur.

   Shiriti del nga rezervimet e mia (Data.mine) dhe ora e pajisjes, pa kërkesa
   shtesë. Rezervimet pa orar daljeje s'kanë çfarë t'u mbarojë: kapërcehen.
   Leja kërkohet VETËM pas një klikimi, kurrë në hapje të faqes.
   ============================================================ */
const Notify = (window.Notify = {
  before: 10 * 60_000,         // vjen nga /api/config
  LATE: 3600_000,
  sig: "",

  init() {
    this.el = Object.assign(document.createElement("div"), { className: "notices", id: "notices" });
    this.el.setAttribute("role", "status");
    document.body.append(this.el);
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-extend],[data-push],[data-hide],[data-wl-accept]");
      if (!b) return;
      if (b.dataset.extend) this.extend(b);
      else if (b.dataset.wlAccept) Waitlist.act("accept");
      else if (b.dataset.hide) { this.hide(b.dataset.hide); this.paint(); }
      else this.enable(b);
    });
    if (API.identity()) Data.refreshMine().then(() => this.paint());
    setInterval(() => this.paint(), 5000);
    if (this.on) this.sync();
  },

  /* ----- Shiriti në faqe ----- */
  hidden: () => { try { return JSON.parse(localStorage.getItem("pi_notice_off") || "[]"); } catch { return []; } },
  hide(id) { localStorage.setItem("pi_notice_off", JSON.stringify([...this.hidden(), id].slice(-30))); },

  // A mund ta zgjas unë? Llogaria që e bëri, ose pajisja që mban token-in
  can: (r) => r.status === "active" && r.until != null && r.until > Date.now() && (r.own || !!API.reservationTokenOf(r.key, r.starts_at)),
  btn(r) {
    return this.can(r) ? `<button type="button" class="btn btn-sm" data-extend="${UI.esc(r.key)}" data-until="${+r.until}" data-start="${+r.starts_at}" title="Zgjat orën e daljes me 1 orë. Nuk paguan asgjë tani.">+1 orë</button>` : "";
  },

  items() {
    const now = Date.now(), off = this.hidden(), out = [];
    for (const r of Data.mine.reservations) {
      if (r.status !== "active" || r.until == null) continue;
      const left = r.until - now, kind = left > 0 ? "expiring" : "expired", id = `${kind}:${r.key}:${r.until}`;
      if (left > this.before || left < -this.LATE || off.includes(id)) continue;
      out.push({ id, html: kind === "expiring"
        ? `<span class="nt-text"><b>Edhe ${Math.max(1, Math.ceil(left / 60_000))} min parkim</b><small><b class="mono">${UI.esc(r.key)}</b> · deri në orën ${UI.hm(r.until)}</small></span>${this.btn(r)}`
        : `<span class="nt-text"><b>Koha e planifikuar mbaroi</b><small><b class="mono">${UI.esc(r.key)}</b> · pagesa vazhdon sipas kohës reale derisa të dalësh</small></span>` });
    }
    const offer = Waitlist.notice();
    if (offer && !off.includes(offer.id)) out.unshift(offer);
    return out;
  },
  paint() {
    const items = this.items(), sig = JSON.stringify(items);
    if (sig === this.sig) return;
    this.sig = sig;
    this.el.innerHTML = items.map((x) => `<div class="notice">${x.html}<button type="button" class="nt-x" data-hide="${UI.esc(x.id)}" aria-label="Mbyll">✕</button></div>`).join("");
  },

  async extend(b) {
    const { extend: key, until, start } = b.dataset;
    b.disabled = true;
    try {
      const r = await API.extend(key, +until, +start);
      UI.toast(`Parkimi te ${key} u zgjat deri në orën ${UI.hm(r.until)}. Paguan kohën reale kur të dalësh.`, "ok", 5000);
    } catch (e) {
      UI.toast(e.code === "extend_conflict" ? `Nuk zgjatet dot: vendi ${key} është i rezervuar nga dikush tjetër prej orës ${UI.hm(e.data.starts_at)}` : e.message, "error", 6500);
    }
    b.disabled = false;
    await Live.refreshAnd(true);
    this.paint();
  },

  /* ----- Njoftimet në pajisje ----- */
  get supported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; },
  get on() { return this.supported && Notification.permission === "granted" && localStorage.getItem("pi_push") === "1"; },
  pushBtn() {
    if (!this.supported) return `<p class="hint">Kjo pajisje s'i pranon njoftimet nga shfletuesi. Në iPhone shtoje më parë AutoParking në ekranin kryesor.</p>`;
    if (this.on) return `<p class="hint">✓ Njoftimet janë aktive në këtë pajisje</p>`;
    if (Notification.permission === "denied") return `<p class="hint">Njoftimet janë të bllokuara te cilësimet e shfletuesit për këtë faqe.</p>`;
    return `<button type="button" class="btn btn-sm" data-push="1">Më njofto në këtë pajisje</button>`;
  },

  async enable(b) {
    b.disabled = true;
    try {
      if ((await Notification.requestPermission()) === "granted") {
        await this.subscribe();
        localStorage.setItem("pi_push", "1");
        UI.toast("Njoftimet u aktivizuan në këtë pajisje", "ok");
      }
    } catch (e) {
      console.warn("Push:", e.message);
      UI.toast("Njoftimet s'u aktivizuan. Provo përsëri më vonë.", "error");
    }
    b.disabled = false;
    document.querySelectorAll("[data-push]").forEach((x) => { x.outerHTML = this.pushBtn(); });
  },

  async subscribe() {
    const reg = await navigator.serviceWorker.ready;
    const { key } = await API.pushKey();
    let sub = await reg.pushManager.getSubscription();
    // Databazë e re në server = çelës i ri: pajtimi i vjetër s'vlen më
    const have = sub?.options?.applicationServerKey;
    if (have && btoa(String.fromCharCode(...new Uint8Array(have))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") !== key) { await sub.unsubscribe(); sub = null; }
    sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint, keys } = sub.toJSON();
    await API.pushSubscribe({ endpoint, keys, lang: I18n.lang, tokens: API.store.myReservations.slice(-20).map((x) => x.token) });
  },
  // Pas rezervimit të ri, kyçjes ose daljes: serveri mëson kujt i takon pajisja
  sync() { if (this.on) return this.subscribe().catch((e) => console.warn("Push:", e.message)); },
});
