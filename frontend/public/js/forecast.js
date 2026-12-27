"use strict";

/* ============================================================
   Ballina: parashikimi i zënies për parkingun e zgjedhur.
   Të dhënat vijnë nga GET /api/forecast (mostra reale çdo 5 minuta).
   Pa histori të mjaftueshme nuk vizatohet asgjë — shfaqet sa ditë
   janë mbledhur. Grafiku është SVG i thjeshtë, pa bibliotekë.
   ============================================================ */
const Forecast = (window.Forecast = {
  FRESH_MS: 5 * 60_000,   // sa shpesh serveri merr një mostër të re
  cache: new Map(),       // parkingu → { at, data }
  timer: null, observer: null, at: null,

  html: (lot) => `
    <section class="card card-pad fc mt" id="forecast" aria-labelledby="fcTitle">
      <div class="fc-head"><h3 id="fcTitle">Parashikimi i zënies <small class="muted">· ${lot.name}</small></h3><span id="fcSim"></span></div>
      <div id="fcBody" aria-live="polite"><p class="muted small">Duke ngarkuar parashikimin…</p></div>
    </section>`,

  // seq = numri i pamjes: kur ndërrohet faqja, rifreskimi ndalet vetë
  mount(sector, seq) {
    clearInterval(this.timer);
    this.observer?.disconnect();
    this.at = null;
    this.load(sector, seq);
    this.timer = setInterval(() => {
      if (Router.stale(seq) || !UI.$("fcBody")) { clearInterval(this.timer); return; }
      if (!document.hidden) this.load(sector, seq);
    }, 30_000);   // kontroll lokal; serveri pyetet vetëm kur të dhënat janë vjetruar
  },

  async load(sector, seq, force = false) {
    let hit = this.cache.get(sector);
    if (force || !hit || Date.now() - hit.at >= this.FRESH_MS) {
      const body = UI.$("fcBody");
      body?.classList.add("loading");
      try {
        hit = { at: Date.now(), data: await API.forecast(sector) };
        this.cache.set(sector, hit);
      } catch (e) {
        if (Router.stale(seq) || !UI.$("fcBody")) return;
        UI.$("fcBody").classList.remove("loading");
        if (hit && UI.$("fcPlot")) return;     // mbetet parashikimi i fundit; provohet prapë vetë
        this.at = null;
        UI.$("fcBody").innerHTML = `<div class="alert error">Parashikimi s'u ngarkua: <span>${UI.esc(e.message)}</span></div>
          <button type="button" class="btn btn-sm" id="fcRetry">Provo përsëri</button>`;
        UI.$("fcRetry").onclick = () => this.load(sector, seq, true);
        return;
      }
    }
    if (Router.stale(seq) || !UI.$("fcBody")) return;
    UI.$("fcBody").classList.remove("loading");
    if (this.at === hit.at) return;            // asgjë e re për të vizatuar
    this.at = hit.at;
    this.paint(hit.data);
  },

  paint(f) {
    UI.$("fcSim").innerHTML = f.simulated ? `<span class="badge reserved" title="Historia përmban vetura të simuluara">Përfshin të dhëna të simuluara</span>` : "";
    const tile = (label, value, note = "") => `<div class="fc-tile"><small>${label}</small><b>${value}</b><span>${note}</span></div>`;
    const now = f.current_pct === null ? "" : tile("Zënia tani", `${f.current_pct}%`, `${f.current_free} vende të lira`);
    const body = UI.$("fcBody");
    if (!f.ready) {
      const few = f.days < f.needed_days;
      body.innerHTML = `
        ${now ? `<div class="fc-tiles">${now}</div>` : ""}
        <p>${few ? `Po mblidhen të dhëna (${f.days}/${f.needed_days} ditë)`
          : f.current_pct === null ? "Sensorët s'po dërgojnë sinjal, prandaj zënia e tanishme nuk dihet."
          : "Ende s'ka mostra për orët e ardhshme."}</p>
        ${few ? `<div class="bar-track fc-days"><div class="bar-fill" style="width:${(100 * f.days) / f.needed_days}%"></div></div>
          <p class="hint mt">Parashikimi del vetëm nga historia reale e këtij parkingu — më parë do të ishte hamendje.</p>` : ""}`;
      return;
    }
    const next = f.data[0], peak = f.peak;
    body.innerHTML = `
      <p class="fc-lead">Në orën ${UI.hm(peak.ts)} zënia pritet të arrijë ${peak.pct}%</p>
      <div class="fc-tiles">
        ${now}
        ${tile("Ora e ardhshme", `${next.pct}%`, `rreth ${next.free} vende të lira`)}
        ${tile("Kulmi", UI.hm(peak.ts), `rreth ${peak.free} vende të lira`)}
        ${f.accuracy ? tile("Gabimi mesatar", `± ${f.accuracy.mae}`, `pikë përqindjeje · ${f.accuracy.samples} orë të krahasuara`) : ""}
      </div>
      <div class="fc-plot" id="fcPlot"></div>
      <details class="more"><summary>Shfaq si tabelë</summary>
        <table class="fc-table"><thead><tr><th>Ora</th><th>Zënia e pritur</th><th>Vende të lira</th></tr></thead>
        <tbody>${f.data.map((d) => `<tr><td>${UI.hm(d.ts)}</td><td>${d.pct}%</td><td>${d.free}</td></tr>`).join("")}</tbody></table>
      </details>`;
    this.observer?.disconnect();
    let width = 0;
    this.observer = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w && w !== width) { width = w; this.chart(UI.$("fcPlot"), f, w); }
    });
    this.observer.observe(UI.$("fcPlot"));
  },

  chart(host, f, W) {
    if (!host) return;
    const H = 230, L = 40, R = 16, T = 26, B = 26;
    const at = this.cache.get(f.sector)?.at || Date.now();
    const pts = [{ ts: at, pct: f.current_pct, free: f.current_free, now: true }, ...f.data];
    const t0 = pts[0].ts, t1 = pts.at(-1).ts;
    const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const y = (p) => T + (1 - p / 100) * (H - T - B);
    // Orë pa mostra → vija ndërpritet, nuk shpiket lidhje
    const runs = [];
    for (const p of pts) {
      const last = runs.at(-1)?.at(-1);
      last && p.ts - last.ts <= 3_700_000 ? runs.at(-1).push(p) : runs.push([p]);
    }
    const line = (r) => r.map((p, i) => `${i ? "L" : "M"}${x(p.ts).toFixed(1)} ${y(p.pct).toFixed(1)}`).join("");
    const step = Math.ceil(f.data.length / Math.max(2, Math.floor((W - L - R) / 62)));
    const peak = f.peak, px = Math.min(W - R - 14, Math.max(L + 14, x(peak.ts)));
    host.innerHTML = `
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Zënia e pritur për orët e ardhshme">
        ${[0, 25, 50, 75, 100].map((p) => `<line class="fc-grid" x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}"/><text class="fc-tick" x="${L - 8}" y="${y(p) + 4}" text-anchor="end">${p}%</text>`).join("")}
        ${f.data.map((d, i) => (i % step ? "" : `<text class="fc-tick" x="${x(d.ts)}" y="${H - 6}" text-anchor="middle">${UI.hm(d.ts)}</text>`)).join("")}
        ${runs.map((r) => `${r.length > 1 ? `<path class="fc-area" d="${line(r)}L${x(r.at(-1).ts)} ${y(0)}L${x(r[0].ts)} ${y(0)}Z"/>` : ""}<path class="fc-line" d="${line(r)}"/>`).join("")}
        <line class="fc-cross" y1="${T}" y2="${H - B}" hidden/>
        <circle class="fc-dot" cx="${x(t0)}" cy="${y(f.current_pct)}" r="5"/>
        <circle class="fc-dot" cx="${x(peak.ts)}" cy="${y(peak.pct)}" r="5"/>
        <text class="fc-label" x="${px}" y="${y(peak.pct) - 11}" text-anchor="middle">${peak.pct}%</text>
        <circle class="fc-dot fc-hover" r="5" hidden/>
      </svg>
      <div class="fc-tip" hidden><b></b><span></span></div>`;
    const svg = host.querySelector("svg"), tip = host.querySelector(".fc-tip");
    const cross = host.querySelector(".fc-cross"), dot = host.querySelector(".fc-hover");
    let i = -1;
    const show = (n) => {
      i = Math.max(-1, Math.min(pts.length - 1, n));
      for (const el of [cross, dot]) el.toggleAttribute("hidden", i < 0);
      tip.hidden = i < 0;
      if (i < 0) return;
      const p = pts[i], cx = x(p.ts);
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx);
      dot.setAttribute("cx", cx); dot.setAttribute("cy", y(p.pct));
      tip.children[0].textContent = `${p.pct}%`;
      tip.children[1].textContent = `${p.now ? "Tani" : UI.hm(p.ts)} · ${p.free} vende të lira`;
      tip.style.left = `${Math.min(W - tip.offsetWidth - 4, Math.max(4, cx - tip.offsetWidth / 2))}px`;
    };
    svg.onpointermove = (e) => {
      const mx = e.clientX - svg.getBoundingClientRect().left;
      show(pts.reduce((best, p, n) => (Math.abs(x(p.ts) - mx) < Math.abs(x(pts[best].ts) - mx) ? n : best), 0));
    };
    svg.onpointerleave = svg.onblur = () => show(-1);
    svg.onfocus = () => { if (i < 0) show(0); };
    svg.onkeydown = (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); show(Math.max(0, i + d)); }
    };
  },
});
