"use strict";

/* ============================================================
   Këshilltari: «ku të parkoj?» me përgjigje të shpjegueshme.
   Pikët i llogarit serveri (GET /api/recommend) nga katër faktorë; këtu
   shfaqen hapur, bashkë me peshat. Po këtu: parashikimi i zënies dhe
   kujtesat (koha e planifikuar po mbaron, parkingu po mbushet).
   ============================================================ */
const Advisor = (window.Advisor = {
  q: { prefer: "balanced", need: "", hours: 2 },
  FACTOR: { near: "Afër hyrjes", price: "Çmimi", room: "Vende të lira", ease: "Hapësirë anash" },
  seq: 0,

  mount(el) {
    el.innerHTML = `
      <header><h2>Ku të parkoj?</h2><p>Zgjidh çka ka rëndësi për ty. Secili vend i lirë merr pikë, dhe shihet pse.</p></header>
      <form class="adv-form" id="advForm">
        <fieldset><legend>Përparësia</legend><div class="pick">${[["balanced", "E baraspeshuar"], ["near", "Sa më afër"], ["price", "Sa më lirë"], ["easy", "Parkim i lehtë"]]
          .map(([v, t]) => `<label><input type="radio" name="prefer" value="${v}" ${v === this.q.prefer ? "checked" : ""}><span>${t}</span></label>`).join("")}</div></fieldset>
        <fieldset><legend>Lloji i vendit</legend><div class="pick">${[["", "I zakonshëm"], ["ev", "Me karikim"], ["accessible", "Aftësi të kufizuara"]]
          .map(([v, t]) => `<label><input type="radio" name="need" value="${v}" ${v === this.q.need ? "checked" : ""}><span>${t}</span></label>`).join("")}</div></fieldset>
        <label class="adv-hours"><span>Sa do të qëndrosh? <b id="advH">${this.q.hours} orë</b></span><input type="range" name="hours" min="1" max="12" value="${this.q.hours}"></label>
      </form>
      <div class="adv-out" id="advOut" aria-live="polite"><div class="skeleton"></div></div>`;
    const form = UI.$("advForm");
    form.oninput = () => {
      const f = new FormData(form);
      this.q = { prefer: f.get("prefer"), need: f.get("need") || "", hours: +f.get("hours") };
      UI.$("advH").textContent = `${this.q.hours} orë`;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.load(), 140);
    };
    form.onsubmit = (e) => e.preventDefault();
    this.load();
  },

  focus() { UI.$("advisor")?.scrollIntoView({ behavior: "smooth", block: "start" }); },

  async load() {
    const my = ++this.seq, out = UI.$("advOut");
    if (!out) return;
    const params = { prefer: this.q.prefer, hours: this.q.hours };
    if (this.q.need) params.need = this.q.need;
    let r;
    try { r = await API.recommend(params); }
    catch (e) { if (my === this.seq) out.innerHTML = `<div class="empty"><b>Rekomandimi nuk u mor.</b><p>${UI.esc(e.message)}</p><button class="btn" id="advRetry">Provo sërish</button></div>`; const b = UI.$("advRetry"); if (b) b.onclick = () => this.load(); return; }
    if (my !== this.seq || !out.isConnected) return;
    if (!r.data.length) { out.innerHTML = `<div class="empty"><b>Asnjë vend i tillë nuk është i lirë tani.</b><p>Provo një lloj tjetër vendi ose kthehu pas pak.</p></div>`; return; }
    const [best, ...rest] = r.data, lot = UI.lotOf(best.key);
    out.innerHTML = `
      <article class="best">
        <div class="best-id"><small>${lot.name} · ${ParkGeo.floorLabel(best.key)}</small><strong>${UI.esc(best.key.split("-")[1])}</strong>
          <p>${best.meters} m nga hyrja · ${UI.money(best.price_cents)} për ${r.hours} orë</p>
          <div class="hero-cta"><button class="btn btn-primary" data-go="${best.key}">Më ço atje</button><button class="btn" data-res="${best.key}">Rezervo</button></div></div>
        <dl class="why">${Object.entries(best.factors).map(([k, v]) => `<div><dt>${this.FACTOR[k]} <small>pesha ${Math.round(r.weights[k] * 100)}%</small></dt><dd><i style="--w:${v}%"></i><b>${v}</b></dd></div>`).join("")}
          <div class="why-total"><dt>Pikët gjithsej</dt><dd><b>${best.score}</b><small>nga 100</small></dd></div></dl>
      </article>
      <div class="others"><p class="muted small">${r.considered} vende të krahasuara. Edhe këto janë zgjedhje të mira:</p>${rest.map((x) => `<button type="button" data-go="${x.key}"><b class="mono">${UI.esc(x.key)}</b><span>${x.meters} m · ${UI.money(x.price_cents)}</span><em>${x.score}</em></button>`).join("")}</div>`;
    out.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => Views.showOnMap(b.dataset.go)));
    out.querySelectorAll("[data-res]").forEach((b) => (b.onclick = () => Flow.reserve(b.dataset.res)));
  },

  async forecast(el, sector) {
    if (!el) return;
    const lot = LOTS[sector];
    el.innerHTML = `<h3>12 orët e ardhshme · ${lot.name}</h3><div class="skeleton"></div>`;
    let f;
    try { f = await API.forecast(sector); } catch (e) { el.innerHTML = `<h3>12 orët e ardhshme</h3><p class="muted">${UI.esc(e.message)}</p>`; return; }
    if (!el.isConnected) return;
    if (!f.ready) {
      el.innerHTML = `<h3>12 orët e ardhshme · ${lot.name}</h3>
        <div class="empty"><b>Ende s'ka të dhëna të mjaftueshme.</b><p>Parashikimi nis pas ${f.needed_days} ditësh matjeje. Deri tani: ${f.days}.</p>
        <div class="steps-bar">${Array.from({ length: f.needed_days }, (_, i) => `<i class="${i < f.days ? "on" : ""}"></i>`).join("")}</div></div>`;
      return;
    }
    el.innerHTML = `<h3>12 orët e ardhshme · ${lot.name}</h3><p class="muted small">Më plot rreth orës ${UI.hm(f.peak.ts)}: ${f.peak.pct}%${f.simulated ? " · histori me trafik të simuluar" : ""}</p><div id="fcChart"></div>`;
    Charts.line(UI.$("fcChart"), { points: [{ ts: Date.now(), pct: f.current_pct }, ...f.data], label: "Zënia e parashikuar", dashedFrom: 1, reference: { value: 90, name: "Gati plot" } });
  },

  /* ---------- Kujtesat ---------- */
  told: new Set(),
  tell(id, text, type = "info") {
    if (this.told.has(id)) return;
    this.told.add(id);
    UI.toast(text, type, 8000);
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      navigator.serviceWorker?.ready.then((w) => w.showNotification("AutoParking", { body: I18n.t(text), tag: id, icon: "assets/icons/icon-192.png" })).catch(() => {});
    }
  },
  remind() {
    for (const p of Data.mine.parking) {
      const left = p.planned_until ? Math.round((p.planned_until - Date.now()) / 60_000) : null;
      if (left !== null && left <= 10 && left > 0) this.tell(`end-${p.key}-${p.planned_until}`, `Koha jote te ${p.key} mbaron pas ${left} min`);
      if (left !== null && left <= 0) this.tell(`over-${p.key}-${p.planned_until}`, `Koha e rezervuar te ${p.key} ka mbaruar`, "error");
    }
  },
  capacity() {
    const lot = LOTS[Views.lot];
    if (!lot || !["home", "map", "reserve"].includes(Router.current?.route)) return;
    const c = Data.lotCounts(lot.id), known = c.total - c.unknown;
    if (known && c.free / known <= 0.1 && c.free > 0) this.tell(`full-${lot.id}-${new Date().toDateString()}`, `${lot.name} është gati plot: ${c.free} vende të lira`);
  },
});
