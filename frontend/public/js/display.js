"use strict";

/* ============================================================
   #/display — ekrani i hyrjes (TV, monitor, projektor).
   Pa kyçje. Lexon GET /api/display (vetëm numra) dhe e rilexon kur
   /api/realtime njofton një ndryshim; lidhjen SSE e mban Live (app.js).
   Një herë në minutë rilexohet edhe pa ngjarje: rezervimet skadojnë dhe
   parkingjet mbyllen pa dërguar ngjarje. Kur SSE bie, çdo 15 sekonda.
   ============================================================ */
const Display = (window.Display = {
  STALE_MS: 90_000,
  STATUS: {
    open: ["✓", "Ka vende"], busy: ["!", "Pothuajse plot"], full: ["✕", "Plot"],
    closed: ["–", "Mbyllur"], offline: ["?", "Pa sinjal"],
  },
  MOVES: {
    in: ["→", "Hyri"], out: ["←", "Doli"], gate_in: ["→", "Hyrje te barriera"], gate_out: ["←", "Dalje te barriera"],
    denied: ["✕", "Dalja u refuzua"], full: ["!", "Parkingu plot"],
  },
  DAYS: ["E diel", "E hënë", "E martë", "E mërkurë", "E enjte", "E premte", "E shtunë"],
  MONTHS: ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"],

  async view(v) {
    const seq = Router.seq;
    v.innerHTML = this.html();
    const $ = (sel) => v.querySelector(sel);
    // Shkruan vetëm kur vlera ndryshon: pa ridizenjim të kotë në një ekran që rri ndezur
    const put = (el, txt) => { txt = String(txt); if (el && el._txt !== txt) { el._txt = txt; el.textContent = txt; return true; } return false; };
    let data = null, okAt = 0, busy = false, again = false, lock = null, idle = null, tried = 0;

    const badge = (el, status) => {
      const [icon, text] = this.STATUS[status];
      el.dataset.st = status;
      put(el.children[0], icon); put(el.children[1], text);
    };
    const paint = () => {
      const d = data;
      const fill = (root, c) => {
        const off = c.status === "offline";
        if (put(root.querySelector("[data-n=free]"), off ? "—" : c.free) && root._seen) {
          root.classList.remove("changed"); void root.offsetWidth; root.classList.add("changed");
        }
        root._seen = true;
        for (const k of ["total", "occupied", "reserved"]) put(root.querySelector(`[data-n=${k}]`), off && k !== "total" ? "—" : c[k]);
        put(root.querySelector("[data-n=pct]"), off ? "—" : `${c.occupancy_pct}%`);
        root.querySelector(".tv-bar i").style.width = `${c.occupancy_pct || 0}%`;
        badge(root.querySelector(".tv-status"), c.status);
      };
      fill($(".tv-hero"), d.overall);
      for (const s of d.sectors) { const el = $(`[data-sector="${s.sector}"]`); if (el) fill(el, s); }
      $("#tvSim").hidden = !d.overall.simulated;
      put($("#tvSensors"), `${d.sensors.online}/${d.sensors.total}`);
      for (const [g, id] of [["in", "#tvIn"], ["out", "#tvOut"]]) put($(id), { open: "e hapur", closed: "e mbyllur" }[d.gates[g]] || "gabim");
      $("#tvMoves").innerHTML = d.activity.length ? d.activity.map((e) => {
        const [icon, text] = this.MOVES[e.type] || ["•", e.type];
        return `<li data-t="${UI.esc(e.type)}"><i aria-hidden="true">${icon}</i><b>${UI.esc(text)}</b><span class="mono">${UI.esc(e.key || "")}</span>${e.sim ? "<small>simuluar</small>" : ""}<time>${UI.hm(e.ts)}</time></li>`;
      }).join("") : `<li class="none">Asnjë lëvizje në 24 orët e fundit.</li>`;
    };

    // Një kërkesë njëherësh; ngjarjet që vijnë ndërkohë bashkohen në një rilexim
    const refresh = async () => {
      if (Router.stale(seq)) return;
      if (busy) { again = true; return; }
      busy = true; tried = Date.now();
      try {
        const d = await API.display();
        if (Router.stale(seq)) return;
        data = d; okAt = Date.now();
        v.firstElementChild.classList.remove("loading");
        paint();
      } catch { /* gjendja e lidhjes e tregon second(); provohet prapë vetë */ }
      finally { busy = false; }
      if (again) { again = false; setTimeout(refresh, 800); }
    };

    const second = () => {
      const now = new Date();
      put($("#tvClock"), UI.hm(now)); put($("#tvDay"), this.DAYS[now.getDay()]); put($("#tvDate"), now.getDate());
      put($("#tvMonth"), this.MONTHS[now.getMonth()]); put($("#tvYear"), now.getFullYear());
      const age = Date.now() - okAt, stale = !!okAt && age > this.STALE_MS;
      const state = !okAt ? (tried && !busy ? "down" : "wait") : stale ? "stale" : Live.online ? "live" : "retry";
      $(".tv").dataset.link = state;
      put($("#tvLink"), { live: "Live", wait: "Duke u lidhur…", retry: "Duke u rilidhur…", down: "S'ka lidhje me serverin", stale: "Të dhëna të vjetra" }[state]);
      put($("#tvAt"), okAt && state !== "live" ? `gjendja e orës ${UI.hm(okAt)}` : "");
      if (Date.now() - tried > (Live.online && okAt ? 60_000 : 15_000)) refresh();
    };

    const keepAwake = async () => { try { lock = await navigator.wakeLock?.request("screen"); } catch { /* s'lejohet: vendoset te cilësimet e ekranit */ } };
    const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
    const awake = () => {
      $(".tv").classList.remove("idle");
      clearTimeout(idle);
      idle = setTimeout(() => $(".tv")?.classList.add("idle"), 3000);
    };
    const bus = new AbortController(), on = (el, ev, fn) => el.addEventListener(ev, fn, { signal: bus.signal });
    on($("#tvFull"), "click", full);
    on(document, "keydown", (e) => { if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey) full(); });
    on(document, "pointermove", awake);
    on(document, "visibilitychange", () => { if (!document.hidden) { keepAwake(); refresh(); } });

    const timer = setInterval(second, 1000);
    this.leave = () => { clearInterval(timer); clearTimeout(idle); bus.abort(); lock?.release?.().catch(() => {}); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); this.leave = null; };
    Router.live = refresh;
    awake(); keepAwake(); second();
    await refresh();
    if (!Router.stale(seq)) second();
  },

  html() {
    const status = `<span class="tv-status" data-st="offline"><i aria-hidden="true"></i><span></span></span>`;
    const small = `<dl class="tv-nums"><div><dt>Gjithsej</dt><dd data-n="total">—</dd></div><div><dt>Të zëna</dt><dd data-n="occupied">—</dd></div><div><dt>Rezervuar</dt><dd data-n="reserved">—</dd></div><div><dt>Zënia</dt><dd data-n="pct">—</dd></div></dl>`;
    return `<div class="tv loading" data-link="wait">
      <header class="tv-top">
        <div class="tv-brand"><span class="brand-ring">P</span><b>AutoParking</b></div>
        <div class="tv-link"><i></i><b id="tvLink"></b><span id="tvAt"></span></div>
        <div class="tv-date"><span><span id="tvDay"></span> <span id="tvDate"></span> <span id="tvMonth"></span> <span id="tvYear"></span></span><b id="tvClock"></b></div>
      </header>
      <section class="tv-hero">
        <h1>Vende të lira</h1>
        <div class="tv-big" data-n="free">—</div>
        ${status}
        <div class="tv-bar"><i></i></div>
        ${small}
      </section>
      <section class="tv-lots">${Object.values(LOTS).map((lot) => `
        <article data-sector="${lot.id}">
          <header><span class="tv-letter">${lot.id}</span><div><h2>${lot.name}</h2><small>${lot.title}</small></div></header>
          <div class="tv-free"><b data-n="free">—</b><span>të lira</span>${status}</div>
          <div class="tv-bar"><i></i></div>
          ${small}
        </article>`).join("")}
      </section>
      <section class="tv-feed"><h2>Lëvizjet e fundit</h2><ol id="tvMoves"></ol></section>
      <footer class="tv-foot">
        <span>Sensorët e maketës: <b id="tvSensors">—</b></span>
        <span>Barriera e hyrjes: <b id="tvIn">—</b></span><span>Barriera e daljes: <b id="tvOut">—</b></span>
        <span class="tv-sim" id="tvSim" hidden>Përfshin trafik të simuluar</span>
        <span class="tv-ctl"><a href="#/">Ballina</a><button type="button" id="tvFull">Ekrani i plotë (F)</button></span>
      </footer>
    </div>`;
  },
});
