/* ============================================================
   Kontrollet brenda pamjes 3D: pamjet e gatshme, zmadhimi, drita, ekrani i
   plotë, etiketa nën kursor dhe kartela e vendit të zgjedhur.
   Vetëm ndërfaqe: gjendjen dhe veprimet (rezervim, parkim…) i jep app.js.
   Stilet: shared/css/view3d.css
   ============================================================ */
const G = window.ParkGeo;
const STATUS = { free: "I lirë", occupied: "I zënë", reserved: "Rezervuar", unknown: "Pa sinjal" };
const LIGHTS = ["day", "dusk", "night"];
const LIGHT_NAME = { day: "Ditë", dusk: "Muzg", night: "Natë" };
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  home: svg('<path d="M12 3 3.500 7.500v9L12 21l8.500-4.500v-9z"/><path d="M3.500 7.500 12 12l8.500-4.500M12 12v9"/>'),
  top: svg('<rect x="4" y="4" width="16" height="16" rx="2.500"/><path d="M9.300 4v16M14.700 4v16"/>'),
  lane: svg('<path d="M8.500 4 4 20M15.500 4 20 20M12 5v3M12 11v3M12 17v3"/>'),
  whole: svg('<path d="M4 20h16M6 20V5h12v15M6 10h12M6 15h12"/>'),
  tour: svg('<circle cx="12" cy="12" r="8.500"/><path d="m10 8.500 5.500 3.500-5.500 3.500z"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'), minus: svg('<path d="M5 12h14"/>'),
  full: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), exit: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  day: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/>'),
  dusk: svg('<path d="M3 18h18M6 14a6 6 0 0 1 12 0M12 4v2M4.500 7.500 6 9M19.500 7.500 18 9"/>'),
  night: svg('<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>'),
  close: svg('<path d="m6 6 12 12M18 6 6 18"/>'), aim: svg('<circle cx="12" cy="12" r="6"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>'),
};
const themeLight = () => (document.documentElement.dataset.theme === "glass" ? "day" : "night");
function savedLight() { try { const v = localStorage.getItem("pi_3d_light"); return LIGHTS.includes(v) ? v : null; } catch { return null; } }
export const firstLight = () => savedLight() || themeLight();

export class StageUI {
  constructor(s) {
    this.s = s;
    this.host = s.el.closest(".viewer") || s.el;
    const make = (cls, html) => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; s.el.append(d); return d; };
    const view = (id, name) => `<button type="button" data-view="${id}">${ICON[id]}<span>${name}</span></button>`;
    this.views = make("v3x-views", view("home", "Përgjithshme") + (s.lot.floors > 1 ? view("whole", "Ndërtesa") : "")
      + view("top", "Nga lart") + view("lane", "Në korsi") + view("tour", "Turne"));
    this.side = make("v3x-side", `<button type="button" data-do="full" title="Ekran i plotë" aria-label="Ekran i plotë">${ICON.full}</button>
      <button type="button" data-do="light"></button>
      <span class="v3x-zoom"><button type="button" data-do="in" title="Zmadho" aria-label="Zmadho">${ICON.plus}</button>
      <button type="button" data-do="out" title="Zvogëlo" aria-label="Zvogëlo">${ICON.minus}</button></span>`);
    this.tip = make("v3x-tip", ""); this.tip.hidden = true;
    this.card = make("v3x-card", ""); this.card.hidden = true;
    this.card.setAttribute("role", "status");

    this.views.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => s.showView(b.dataset.view)));
    const act = { full: () => this.fullscreen(!this.full), light: () => this.nextLight(), in: () => s.zoomBy(0.72), out: () => s.zoomBy(1.38) };
    this.side.querySelectorAll("[data-do]").forEach((b) => (b.onclick = () => act[b.dataset.do]()));
    this.paintLight();

    // tema e faqes ndërrohet → ndërron edhe drita, përveç kur e ka zgjedhur vetë përdoruesi
    this.theme = new MutationObserver(() => { if (!savedLight()) { s.setPhase(themeLight()); this.paintLight(); } });
    this.theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    this.onFull = () => { if (!document.fullscreenElement && this.full && this.native) this.fullscreen(false); };
    this.onEsc = (e) => { if (e.key === "Escape" && this.full && document.getElementById("modal")?.hidden !== false) this.fullscreen(false); };
    document.addEventListener("fullscreenchange", this.onFull);
    document.addEventListener("keydown", this.onEsc);
  }

  setView(id) { this.views.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === id)); }

  nextLight() {
    const id = LIGHTS[(LIGHTS.indexOf(this.s.phase) + 1) % 3];
    try { localStorage.setItem("pi_3d_light", id); } catch { /* pa ruajtje */ }
    this.s.setPhase(id);
    this.paintLight();
  }
  paintLight() {
    const b = this.side.querySelector('[data-do="light"]'), id = this.s.phase || firstLight();
    b.innerHTML = ICON[id];
    b.title = `Drita: ${LIGHT_NAME[id]}`;
    b.setAttribute("aria-label", `Drita: ${LIGHT_NAME[id]}`);
  }

  // Korniza zë gjithë dritaren (punon edhe në iPhone); ku mundet, edhe shfletuesi.
  // Hapet i gjithë dokumenti, që dritaret e rezervimit/pagesës të shihen sipër.
  fullscreen(on) {
    this.full = on;
    this.host.classList.toggle("v3d-full", on);
    document.documentElement.classList.toggle("v3d-lock", on);
    const b = this.side.querySelector('[data-do="full"]'), name = on ? "Dil nga ekrani i plotë" : "Ekran i plotë";
    b.innerHTML = on ? ICON.exit : ICON.full; b.title = name; b.setAttribute("aria-label", name);
    if (on) { this.native = false; document.documentElement.requestFullscreen?.().then(() => { this.native = true; }, () => {}); }
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }

  hover(key, x, y) {
    if (key === this.s.selected && !this.card.hidden) key = null;         // kartela e tregon tashmë
    this.tip.hidden = !key;
    if (!key) return;
    const s = this.s.spots.get(key), st = s.state.mine ? "mine" : s.state.status;
    if (this.tipKey !== key + st) { this.tipKey = key + st; this.tip.innerHTML = `<i class="${st}"></i><b>${key}</b><span>${s.state.mine ? "Vetura ime" : STATUS[st]}</span>`; }
    const w = this.s.el.clientWidth;
    this.tip.style.transform = `translate(${Math.min(x + 14, w - this.tip.offsetWidth - 8)}px, ${Math.max(6, y - 38)}px)`;
  }

  /* ---------- Kartela e vendit ---------- */
  refresh() { clearTimeout(this.timer); this.timer = setTimeout(() => this.paint(), 0); }   // pas panelit anësor

  paint() {
    const s = this.s, sp = s.spots.get(s.selected);
    if (s.disposed) return;
    const show = !!sp && !s.drive?.on && !s.touring;
    this.card.hidden = !show;
    s.el.classList.toggle("has-card", show);
    if (!show) { this.sig = ""; return; }
    const st = sp.state.mine ? "mine" : sp.state.status, lot = s.lot;
    const acts = s.opts.actions?.(sp.key) || [];
    const where = [lot.aisles > 1 ? `Korsia ${sp.pos.lane}` : "", G.floorLabel(sp.key)].filter(Boolean).join(" · ");
    const meters = Math.round(G.routeLength(G.route(sp.key)));
    const sig = JSON.stringify([sp.key, st, acts, sp.cm, sp.state.verified]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.card.className = `v3x-card ${st}`;
    this.card.innerHTML = `<button type="button" class="v3x-x" data-act="close" title="Mbyll" aria-label="Mbyll">${ICON.close}</button>
      <div class="v3x-top"><b>${sp.key}</b><em>${sp.state.mine ? "Vetura ime" : STATUS[st]}</em></div>
      <p>${where}</p><p>${meters} m nga hyrja${sp.cm != null ? `</p><p>Sensori: ${(+sp.cm).toFixed(1)} cm` : ""}</p>
      <div class="v3x-acts">${acts.map((a) => `<button type="button" data-act="${a.id}" class="${a.primary ? "go" : ""}">${a.label}</button>`).join("")}
        <button type="button" data-act="route">Trego rrugën</button>
        <button type="button" data-act="aim" class="v3x-ic" title="Shiko nga afër" aria-label="Shiko nga afër">${ICON.aim}</button></div>`;
    this.card.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.act;
      if (id === "close") { s.select(null); s.opts.onSelect?.(null); return; }
      if (id === "aim") { s.focusSpot(sp.key); return; }
      if (id === "route" && !s.opts.onAction?.("route", sp.key)) { s.navigateTo(sp.key); return; }
      if (id !== "route") s.opts.onAction?.(id, sp.key);
    }));
    this.follow();
  }

  // Kartela qëndron mbi vend ndërsa lëviz kamera (në telefon rri poshtë, me CSS)
  follow() {
    if (this.card.hidden || !this.s.spots.has(this.s.selected)) return;
    const s = this.s, w = s.el.clientWidth, h = s.el.clientHeight;
    if (w < 620) { if (this.docked !== true) { this.docked = true; this.card.style.transform = ""; } return; }
    this.docked = false;
    const p = s.project(s.selected, 2.1), cw = this.card.offsetWidth, ch = this.card.offsetHeight;
    const edge = Math.max(34, Math.abs(s.project(s.selected, 0, 2.2).x - p.x) + 16);      // gjysma e vendit në ekran
    const below = p.y - ch - 18 < 8;                                     // s'ka vend sipër → anash vendit
    const x = below ? (p.x + edge + cw < w - 64 || p.x - cw - edge < 8 ? p.x + edge : p.x - cw - edge) : p.x - cw / 2;
    const y = below ? p.y - ch * 0.3 : p.y - ch - 18;
    this.card.classList.toggle("beside", below);
    this.card.style.visibility = p.front ? "" : "hidden";
    this.card.style.transform = `translate(${Math.round(Math.max(8, Math.min(w - cw - 60, x)))}px, ${Math.round(Math.max(8, Math.min(h - ch - 64, y)))}px)`;
  }

  drive(on) { this.s.el.classList.toggle("driving", on); this.tip.hidden = true; this.paint(); }

  dispose() {
    clearTimeout(this.timer);
    if (this.full) this.fullscreen(false);                                // edhe kur kalohet në 2D
    this.theme.disconnect();
    document.removeEventListener("fullscreenchange", this.onFull);
    document.removeEventListener("keydown", this.onEsc);
    for (const e of [this.views, this.side, this.tip, this.card]) e.remove();
    this.s.el.classList.remove("driving", "has-card", "touring");
  }
}
