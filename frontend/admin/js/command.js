"use strict";

/* ============================================================
   Qendra e kontrollit, analitika dhe çmimet.
   Të dhënat e simuluara (veturat e «Simulimit të trafikut») janë gjithmonë
   të shënuara veç; të ardhurat janë vetëm nga pagesat e regjistruara.
   ============================================================ */
(() => {
  const SIM = () => [{ name: "Reale", color: "var(--chart-1)" }, { name: "Të simuluara", color: "var(--chart-2)" }];
  const ALERT = {
    lot_full: (a) => [`${LOTS[a.sector].name} është plot`, "#/spots"],
    lot_near_full: (a) => [`${LOTS[a.sector].name} është ${a.pct}% i mbushur, edhe ${a.free} vende`, "#/spots"],
    bridge_silent: (a) => [a.age_s == null || a.age_s > 1e8 ? "Maketa nuk është lidhur ende me sistemin" : `Arduino hesht prej ${UI.fmtDur(a.age_s * 1000)}`, "#/arduino"],
    sensor_silent: (a) => [`Sensori ${a.key} nuk dërgon matje`, "#/sensors"],
    sensor_fault: (a) => [`Sensori ${a.key} nuk merr jehonë`, "#/sensors"],
    sensor_unstable: (a) => [`Sensori ${a.key} është i paqëndrueshëm: ${a.pct}% matje të sakta`, "#/sensors"],
    overstay: (a) => [`Vetura te ${a.key} e ka tejkaluar kohën për ${a.minutes} min`, "#/reservations"],
    unpaid_sessions: (a) => [`${a.n} qëndrime pa u paguar, gjithsej ${UI.money(a.cents)}`, "#/analytics"],
    disk_low: (a) => [`Kompjuteri ka vetëm ${a.mb} MB të lira: databaza mund të ndalojë së ruajturi`, "#/overview"],
  };
  const LEVEL = { critical: "Kritike", warning: "Kujdes", info: "Info" };
  const tiles = (keys) => `<div class="pulse-grid">${keys.map((k) => `<i data-k="${k}" title="${k}"></i>`).join("")}</div>`;

  /* ---------- Qendra e kontrollit ---------- */
  let layer = "state";
  Admin.sections.overview = async function (c) {
    c.innerHTML = `
      <div class="cc-top"><h1 class="sr">Qendra e kontrollit</h1><div class="cc-hero"><b id="ccPct">—</b><span>e të gjitha vendeve janë të zëna</span></div><dl class="cc-facts" id="ccFacts"></dl></div>
      <div class="cc-grid">
        <div>
          <section class="cc-box cc-city"><header><h2>Qyteti tani</h2>
            <div class="seg" id="ccLayer"><button data-l="state">Gjendja</button><button data-l="heat">Përdorimi</button></div></header>
            <div class="pulse-lots">${Object.values(LOTS).map((lot) => `<div class="pulse-lot" data-open="${lot.id}" tabindex="0" role="link"><h3>${lot.name}<small>${lot.title}</small></h3>
              ${lot.floors > 1 ? `<div class="cc-floors">${Array.from({ length: lot.floors }, (_, L) => `<div><small>Kati ${L + 1}</small>${tiles(ParkGeo.keys(lot.id, L))}</div>`).join("")}</div>` : tiles(ParkGeo.keys(lot.id))}<p data-sum="${lot.id}"></p></div>`).join("")}</div>
            <div class="cc-key mt" id="ccKey"></div></section>
          <section class="cc-box"><header><h2>Zënia, 24 orët e fundit</h2></header><div class="cc-multi" id="ccOcc"></div></section>
        </div>
        <aside class="cc-side">
          <section class="cc-box"><header><h2>Paralajmërime</h2></header><ul class="alert-list" id="ccAlerts"></ul></section>
          <section class="cc-box"><header><h2>Barrierat</h2></header><div class="cc-gates" id="ccGates"></div><a class="btn btn-sm btn-block" href="#/gate">Kontrolli i barrierës</a></section>
          <section class="cc-box"><header><h2>Shëndeti teknik</h2></header><div class="cc-rows" id="ccHealth"></div></section>
          <section class="cc-box"><header><h2>Hyrje / dalje të fundit</h2></header><div class="cc-rows" id="ccMoves"></div></section>
        </aside>
      </div>`;
    const alive = () => c.isConnected && UI.$("ccPct");
    let heat = {};
    const paint = () => {
      if (!alive()) return;
      const lots = Object.values(LOTS).map((lot) => ({ lot, n: Data.lotCounts(lot.id) })), sum = (k) => lots.reduce((a, x) => a + x.n[k], 0);
      const known = sum("total") - sum("unknown");
      UI.$("ccPct").textContent = `${known ? Math.round((100 * sum("occupied")) / known) : 0}%`;
      const open = Data.state.sessions.filter((s) => !s.end), sim = open.filter((s) => s.name === "Simulim").length;
      UI.$("ccFacts").innerHTML = [["Gjithsej", sum("total")], ["Të lira", sum("free"), "free"], ["Të zëna", sum("occupied"), "occupied"], ["Rezervuar", sum("reserved"), "reserved"], ["Pa sinjal", sum("unknown")], ["Vetura reale", open.length - sim], ["Të simuluara", sim]]
        .map(([t, v, k]) => `<div class="${k || ""}"><dt>${t}</dt><dd>${v}</dd></div>`).join("");
      const max = Math.max(1, ...Object.values(heat).map((h) => h.real + h.sim));
      c.querySelectorAll("[data-k]").forEach((i) => {
        const k = i.dataset.k;
        if (layer === "heat") { const h = heat[k] || { real: 0, sim: 0 }; i.className = ""; i.dataset.heat = ""; i.style.setProperty("--h", `${Math.round((100 * (h.real + h.sim)) / max)}%`); i.title = `${k} · ${h.real} ${I18n.t("reale")} · ${h.sim} ${I18n.t("të simuluara")}`; return; }
        delete i.dataset.heat; i.title = k;
        const st = Data.displayStatus(k);
        if (i.className !== st) i.className = st;
      });
      lots.forEach(({ lot, n }) => { c.querySelector(`[data-sum="${lot.id}"]`).textContent = n.unknown === n.total ? "Pa sinjal nga Arduino" : `${n.free} vende të lira · ${Math.round((100 * (n.total - n.free - n.unknown)) / (n.total - n.unknown))}% i mbushur`; });
      c.querySelectorAll("[data-l]").forEach((b) => b.classList.toggle("on", b.dataset.l === layer));
      UI.$("ccKey").innerHTML = layer === "heat" ? `<span>Më pak</span><i class="ramp"></i><span>Më shumë mbërritje (reale + të simuluara)</span>`
        : `<span><i style="background:var(--success)"></i>I lirë</span><span><i style="background:var(--danger)"></i>I zënë</span><span><i style="background:var(--warning)"></i>Rezervuar</span><span><i style="background:var(--offline)"></i>Pa sinjal</span>`;
    };
    const slow = async () => {
      const [al, he, an, hm, ba, ev] = await Promise.all([API.adminAlerts(), API.adminHealth(), API.adminAnalytics(1), API.adminHeat(), API.barrier(), API.gateEvents({ limit: 6 })]);
      if (!alive()) return;
      heat = hm.data;
      UI.$("ccAlerts").innerHTML = al.data.map((a) => { const [text, href] = (ALERT[a.code] || ((x) => [x.code, "#/overview"]))(a); return `<li><span class="lv ${a.level}">${LEVEL[a.level]}</span><p>${UI.esc(text)}</p>${href !== "#/overview" ? `<a href="${href}">Shiko</a>` : ""}</li>`; }).join("") || `<li><span class="lv info">Info</span><p>Çdo gjë punon normalisht.</p></li>`;
      const gates = ba.gates || { in: ba.status, out: ba.status };
      UI.$("ccGates").innerHTML = [["in", "Hyrja"], ["out", "Dalja"]].map(([g, n]) => `<div class="${gates[g]}">${n}<b>${gates[g] === "open" ? "E hapur" : gates[g] === "closed" ? "E mbyllur" : "Gabim"}</b></div>`).join("");
      UI.$("ccHealth").innerHTML = [["Serveri punon prej", UI.fmtDur(he.uptime_s * 1000)], ["Ekrane të lidhura live", he.live_clients], ["Përgjigjja e databazës", `${he.db_query_ms} ms`], ["Databaza", `${he.db_mb} MB`], ["Memoria", `${he.memory_mb} MB`], ["Disku i lirë", he.disk_free_mb === null ? "—" : he.disk_free_mb > 2000 ? `${(he.disk_free_mb / 1000).toFixed(1)} GB` : `${he.disk_free_mb} MB`], ["Matja e fundit e sensorëve", he.last_sensor_s === null ? "asnjë" : `${UI.fmtDur(he.last_sensor_s * 1000)}`]].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("");
      const EV = { entry: "Hyrje", exit: "Dalje", denied: "Refuzuar", full: "Plot" };
      UI.$("ccMoves").innerHTML = ev.data.map((e) => `<div><b>${EV[e.type] || UI.esc(e.type)} <span class="mono">${UI.esc(String(e.details || "").split(" ")[0])}</span></b><span>${UI.fmtDt(e.created_at)}</span></div>`).join("") || `<p class="muted">Ende pa ngjarje te barrierat e maketës.</p>`;
      const box = UI.$("ccOcc");
      box.innerHTML = ["B", "C", "D"].map((k) => `<div><h3>${LOTS[k].name}<span>${an.occupancy[k]?.at(-1)?.pct ?? "—"}%</span></h3><div id="occ${k}"></div></div>`).join("");
      for (const k of ["B", "C", "D"]) {
        const pts = an.occupancy[k] || [];
        if (pts.length > 1) Charts.line(UI.$(`occ${k}`), { points: pts, label: "Zënia", height: 150 });
        else UI.$(`occ${k}`).innerHTML = `<p class="muted small">Grafiku fillon pas orës së parë të matjeve.</p>`;
      }
      paint();
    };
    c.querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => { layer = b.dataset.l; paint(); }));
    c.querySelectorAll("[data-open]").forEach((d) => { const go = () => { Object.assign(Admin.spotsView.f, { lot: d.dataset.open, level: "", lane: "", status: "", q: "", page: 1 }); location.hash = "#/spots"; }; d.onclick = go; d.onkeydown = (e) => { if (e.key === "Enter") go(); }; });
    Data.state = await API.state();
    paint();
    await slow();
    let last = Date.now(), busy = false;
    this.onLive = async () => {
      if (busy || !alive()) return;
      busy = true;
      try { Data.state = await API.state(); paint(); if (Date.now() - last > 15_000) { last = Date.now(); await slow(); } } catch { /* provohet te ngjarja tjetër */ } finally { busy = false; }
    };
  };

  /* ---------- Analitika dhe raportet ---------- */
  let days = 1;
  Admin.sections.analytics = async function (c) {
    const a = await API.adminAnalytics(days);
    const label = (ts) => (days <= 1 ? `${String(new Date(ts).getHours()).padStart(2, "0")}` : UI.fmtDt(ts).split(",")[0]);
    const real = a.series.reduce((n, s) => n + s.arrivals, 0), sim = a.series.reduce((n, s) => n + s.sim_arrivals, 0);
    const METHOD = { card: "Kartelë bankare", ebanking: "E-banking", cash: "Kesh te sporteli" };
    c.innerHTML = `
      <div class="page-head"><div><h1>Analitika dhe raportet</h1><p>Të ardhurat janë nga pagesat e regjistruara. Mbërritjet e simuluara numërohen veç dhe nuk sjellin të ardhura.</p></div>
        <div class="row-btns no-print"><div class="seg" id="anDays">${[[1, "Sot"], [7, "7 ditë"], [30, "30 ditë"]].map(([d, t]) => `<button data-d="${d}" class="${d === days ? "on" : ""}">${t}</button>`).join("")}</div>
          <button class="btn btn-sm" id="anCsv">Shkarko CSV</button><button class="btn btn-sm" id="anPrint">Printo raportin</button></div></div>
      <dl class="cc-facts" style="margin-bottom:22px">${[["Të ardhura", UI.money(a.revenue.total_cents)], ["Pagesa", a.revenue.count], ["Mbërritje reale", real], ["Mbërritje të simuluara", sim], ["Qëndrimi mesatar", a.stays.avg_min === null ? "—" : `${a.stays.avg_min} min`], ["Ora më e ngarkuar", a.peak_hour === null ? "—" : `${String(a.peak_hour).padStart(2, "0")}:00`]].map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join("")}</dl>
      <section class="cc-box"><header><h2>Të ardhurat</h2></header><div id="anRev"></div></section>
      <div class="an-two"><section class="cc-box"><header><h2>Mbërritjet</h2></header><div id="anArr"></div></section>
        <section class="cc-box"><header><h2>Orët me trafik të lartë</h2></header><div id="anHour"></div></section></div>
      <div class="an-two"><section class="cc-box"><header><h2>Sipas parkingut dhe mënyrës</h2></header><div class="cc-rows">
          ${Object.values(LOTS).map((l) => `<div><span>${l.name} · ${l.title}</span><b>${UI.money(a.revenue.by_sector[l.id] || 0)}</b></div>`).join("")}${Object.entries(a.revenue.by_method).map(([m, v]) => `<div><span>${METHOD[m] || UI.esc(m)}</span><b>${UI.money(v)}</b></div>`).join("")}</div></section>
        <section class="cc-box"><header><h2>Parashikimi</h2><select id="anFc" class="no-print">${["B", "C", "D"].map((k) => `<option value="${k}">${LOTS[k].name}</option>`).join("")}</select></header><div id="anFore"></div></section></div>
      <section class="cc-box cc-stack no-print"><header><h2>Rikthe kohën</h2><select id="rpLot">${["B", "C", "D", "A"].map((k) => `<option value="${k}">${LOTS[k].name}</option>`).join("")}</select><p>Lëviz rrëshqitësin dhe shiko cilat vende ishin të zëna në orën e fundit.</p></header>
        <div class="replay"><div class="replay-bar"><button class="btn btn-sm" id="rpPlay">Luaj</button><input type="range" id="rpAt" min="0" max="60" step="0.25" value="60" aria-label="Koha"><output id="rpTime"></output></div><div id="rpGrid"></div><p class="muted" id="rpInfo"></p></div></section>`;
    Charts.bars(UI.$("anRev"), { rows: a.series.map((s) => ({ label: label(s.ts), values: [s.revenue_cents] })), series: [{ name: "Të ardhura", color: "var(--chart-1)" }], label: "Të ardhurat", format: UI.money });
    Charts.bars(UI.$("anArr"), { rows: a.series.map((s) => ({ label: label(s.ts), values: [s.arrivals, s.sim_arrivals] })), series: SIM(), label: "Mbërritjet" });
    Charts.bars(UI.$("anHour"), { rows: a.by_hour.map((h) => ({ label: String(h.hour).padStart(2, "0"), values: [h.arrivals, h.sim_arrivals] })), series: SIM(), label: "Mbërritjet sipas orës" });
    c.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => { days = +b.dataset.d; Router.render(); }));
    UI.$("anPrint").onclick = () => window.print();
    UI.$("anCsv").onclick = () => {
      const rows = [["koha", "te_ardhura_eur", "mberritje_reale", "dalje_reale", "mberritje_te_simuluara", "dalje_te_simuluara"], ...a.series.map((s) => [new Date(s.ts).toISOString(), (s.revenue_cents / 100).toFixed(2), s.arrivals, s.departures, s.sim_arrivals, s.sim_departures])];
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.join(";")).join("\r\n")], { type: "text/csv" }));
      link.download = `autoparking-${days}-dite-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click(); URL.revokeObjectURL(link.href);
    };
    const fore = async () => {
      const el = UI.$("anFore"), f = await API.adminForecast(UI.$("anFc").value);
      if (!el.isConnected) return;
      if (!f.ready) { el.innerHTML = `<div class="empty"><b>Ende s'ka të dhëna të mjaftueshme.</b><p>Parashikimi nis pas ${f.needed_days} ditësh matjeje. Deri tani: ${f.days}.</p></div>`; return; }
      el.innerHTML = `<div id="fcA"></div><p class="muted small">Metoda: mesatarja e së njëjtës orë në ditët e kaluara, e korrigjuar me gjendjen e tanishme. ${f.accuracy ? `Gabimi i matur: ±${f.accuracy.mae} pikë (pa model: ±${f.accuracy.naive_mae}).` : "Gabimi matet pas më shumë ditësh."}${f.simulated ? " Historia përmban trafik të simuluar." : ""}</p>`;
      Charts.line(UI.$("fcA"), { points: [{ ts: Date.now(), pct: f.current_pct }, ...f.data], label: "Zënia e parashikuar", dashedFrom: 1, reference: { value: 90, name: "Gati plot" } });
    };
    UI.$("anFc").onchange = fore;
    // Makina e kohës
    let rp = null, timer = null;
    const at = UI.$("rpAt");
    const draw = () => {
      if (!rp || !at.isConnected) { clearInterval(timer); return; }
      const t = rp.from + ((rp.to - rp.from) * at.value) / 60, on = new Map(rp.data.filter((x) => x.start <= t && (!x.end || x.end > t)).map((x) => [x.key, x.sim]));
      UI.$("rpTime").textContent = UI.hm(t);
      c.querySelectorAll("#rpGrid [data-k]").forEach((i) => { i.className = on.has(i.dataset.k) ? "occupied" : "free"; });
      const s = [...on.values()].filter(Boolean).length;
      UI.$("rpInfo").textContent = `${on.size} të zëna · ${on.size - s} reale · ${s} të simuluara`;
    };
    const loadReplay = async () => { const k = UI.$("rpLot").value; rp = await API.adminReplay(k, 60); if (!at.isConnected) return; UI.$("rpGrid").innerHTML = tiles(ParkGeo.keys(k)); draw(); };
    at.oninput = draw;
    UI.$("rpLot").onchange = loadReplay;
    UI.$("rpPlay").onclick = () => {
      if (timer) { clearInterval(timer); timer = null; UI.$("rpPlay").textContent = "Luaj"; return; }
      if (+at.value >= 60) at.value = 0;
      UI.$("rpPlay").textContent = "Ndalo";
      timer = setInterval(() => { at.value = +at.value + 0.25; draw(); if (+at.value >= 60) { clearInterval(timer); timer = null; if (UI.$("rpPlay")) UI.$("rpPlay").textContent = "Luaj"; } }, 60);
    };
    await Promise.all([fore(), loadReplay()]);
  };

  /* ---------- Çmimet dhe oraret ---------- */
  Admin.sections.pricing = async function (c) {
    const p = (await API.adminPricing()).data, can = API.store.admin.role === "admin";
    c.innerHTML = `
      <div class="page-head"><div><h1>Çmimet dhe oraret</h1><p>Vlejnë menjëherë për rezervimet dhe qëndrimet e reja. Faturat e lëshuara nuk ndryshojnë. 15 minutat e para pa rezervim janë falas.</p></div></div>
      <div class="price-grid">${Object.values(LOTS).map((l) => `<form class="cc-box" data-p="${l.id}"><header><h2>${l.name}</h2><p>${l.title}</p></header>
        <div class="form-row"><div class="field"><label>Për orë (€)</label><input name="rate" type="number" min="0" max="1000" step="0.05" value="${(p[l.id].rate_cents / 100).toFixed(2)}" required ${can ? "" : "disabled"}></div>
          <div class="field"><label>Pa orar daljeje (€)</label><input name="open" type="number" min="0" max="1000" step="0.05" value="${(p[l.id].open_cents / 100).toFixed(2)}" required ${can ? "" : "disabled"}></div></div>
        <div class="form-row"><div class="field"><label>Hapet</label><input name="opens" type="time" value="${p[l.id].opens}" required ${can ? "" : "disabled"}></div><div class="field"><label>Mbyllet</label><input name="closes" type="time" value="${p[l.id].closes}" required ${can ? "" : "disabled"}></div></div>
        <p class="hint">Orë të njëjta = hapur 24 orë.</p>${can ? `<button class="btn btn-primary btn-block mt">Ruaj</button>` : ""}</form>`).join("")}</div>`;
    c.querySelectorAll("[data-p]").forEach((f) => (f.onsubmit = async (e) => {
      e.preventDefault();
      const b = f.querySelector("button"), v = new FormData(f);
      b.disabled = true;
      try { await API.adminSetPricing(f.dataset.p, { rate_cents: Math.round(v.get("rate") * 100), open_cents: Math.round(v.get("open") * 100), opens: v.get("opens"), closes: v.get("closes") }); UI.toast(`Çmimet e ${LOTS[f.dataset.p].name} u ruajtën`, "ok"); }
      catch (err) { UI.toast(err.message, "error"); }
      b.disabled = false;
    }));
  };
})();
