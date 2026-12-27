"use strict";

/* ============================================================
   #/history — Historiku im: totalet, parkimet, filtrat, fatura PDF.
   Vetëm me llogari (telefon + targë): serveri e merr identitetin nga
   token-i, kurrë nga targa. Shumat vijnë gati nga /api/my/history.
   ============================================================ */
const ParkHistory = (window.ParkHistory = {
  STATUS: { active: ["occupied", "Aktiv"], completed: ["free", "Përfunduar"], cancelled: ["unknown", "Anuluar"], expired: ["unknown", "Skaduar"] },
  PAY: { paid: ["free", "E paguar"], unpaid: ["occupied", "E papaguar"], partial: ["reserved", "E paguar pjesërisht"], free: ["free", "Falas"], separate: ["unknown", "Te rezervimi"] },
  LIMIT: 20,

  // Parkim ende i hapur: paguhet në dalje, s'është borxh; 15 minutat falas s'janë çmimi përfundimtar
  OPEN: { unpaid: ["reserved", "Paguhet në dalje"], free: ["free", "Ende falas"] },
  pay(x) {
    const [cls, text] = (x.status === "active" && this.OPEN[x.payment_status]) || this.PAY[x.payment_status];
    return `<span class="badge ${cls}">${text}</span>`;
  },
  status(x) { const [cls, text] = this.STATUS[x.status]; return `<span class="badge ${cls}">${text}</span>`; },
  sum: (x) => (x.amount_cents == null ? "—" : UI.money(x.amount_cents)),
  dur: (ms) => (ms == null ? "—" : UI.fmtDur(ms)),

  async view(v) {
    const seq = Router.seq, token = () => API.store.visitor?.token || null, shown = token();
    const head = `<div class="page-head"><div><h1>Historiku im</h1><p>Parkimet, shpenzimet dhe faturat e llogarisë sate.</p></div></div>`;
    // Hyrje, dalje ose skadim i llogarisë → pamja ndërtohet nga e para
    const switched = () => token() !== shown && (Router.render(), true);

    if (!shown) {
      Router.live = switched;
      v.innerHTML = `${head}<div class="card card-pad narrow center">
        <h2>Duhet llogari</h2>
        <p class="muted">Historiku tregon shuma dhe lëvizje, prandaj targa nuk mjafton. Shto numrin e telefonit te «Vetura ime» dhe parkimet e ardhshme ruhen këtu.</p>
        <button type="button" class="btn btn-primary mt" id="hsLogin">Shto telefonin</button></div>`;
      UI.$("hsLogin").onclick = () => Account.open({ reason: "Shkruaj targën dhe numrin e telefonit për të hapur historikun." });
      return;
    }

    const opts = (map) => Object.entries(map).map(([k, [, text]]) => `<option value="${k}">${text}</option>`).join("");
    v.innerHTML = `${head}
      <div class="fc-tiles" id="hsStats"><p class="muted small">Duke ngarkuar…</p></div>
      <div class="card card-pad">
        <form class="hs-filters" id="hsForm">
          <div class="field"><label for="hsFrom">Nga data</label><input type="date" id="hsFrom"></div>
          <div class="field"><label for="hsTo">Deri më</label><input type="date" id="hsTo"></div>
          <div class="field"><label for="hsSector">Parkingu</label><select id="hsSector"><option value="">Të gjitha</option>${Object.values(LOTS).map((l) => `<option value="${l.id}">${l.name}</option>`).join("")}</select></div>
          <div class="field"><label for="hsStatus">Statusi</label><select id="hsStatus"><option value="">Të gjitha</option>${opts(this.STATUS)}</select></div>
          <div class="field"><label for="hsPay">Pagesa</label><select id="hsPay"><option value="">Të gjitha</option>${opts(this.PAY)}</select></div>
          <button type="reset" class="btn btn-ghost btn-sm">Pastro filtrat</button>
        </form>
        <div id="hsList" aria-live="polite"><p class="muted small">Duke ngarkuar…</p></div>
      </div>
      <p class="hint mt">Këtu dalin vetëm parkimet e bëra me këtë llogari. Rezervimet pa llogari hapen me QR-në e faturës.</p>`;

    let page = 1, asked = 0;
    const filters = () => {
      const day = (id, plus) => { const s = UI.$(id).value; if (!s) return ""; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d + plus).getTime() - plus; };
      const f = { from: day("hsFrom", 0), to: day("hsTo", 1), sector: UI.$("hsSector").value, status: UI.$("hsStatus").value, payment: UI.$("hsPay").value };
      return Object.fromEntries(Object.entries(f).filter(([, x]) => x !== ""));
    };
    const load = async (what = "all") => {
      const n = ++asked, f = filters(), list = UI.$("hsList");
      list.classList.add("loading");
      try {
        const [rows, stats] = await Promise.all([API.history({ ...f, page, limit: this.LIMIT }), what === "all" ? API.historyStats() : null]);
        if (Router.stale(seq) || n !== asked) return;      // erdhi një përgjigje më e re
        if (stats) this.paintStats(stats);
        this.paintList(rows, Object.keys(f).length > 0, (p) => { page = p; load("list"); });
      } catch (e) {
        if (Router.stale(seq) || n !== asked || switched()) return;
        list.innerHTML = `<div class="alert error">${UI.esc(e.message)}</div><button type="button" class="btn btn-sm" id="hsRetry">Provo përsëri</button>`;
        UI.$("hsRetry").onclick = () => load();
      } finally { if (n === asked) UI.$("hsList")?.classList.remove("loading"); }
    };
    const form = UI.$("hsForm");
    form.onchange = () => { page = 1; load("list"); };
    form.onreset = () => setTimeout(() => { page = 1; load("list"); });
    form.onsubmit = (e) => e.preventDefault();

    // Ngjarjet live vijnë për të gjitha parkingjet: rilexo vetëm kur ndryshon diçka e imja
    const mine = () => JSON.stringify([Data.mine.parking.map((p) => [p.key, p.paid_at, p.fee?.paid_at]), Data.mine.reservations.map((r) => [r.key, r.status, r.paid])]);
    await Promise.all([load(), Data.refreshMine()]);
    let sig = mine();
    Router.live = () => { if (switched() || sig === mine()) return; sig = mine(); load(); };
  },

  paintStats(s) {
    const tile = (label, value, note = "") => `<div class="fc-tile"><small>${label}</small><b>${value}</b><span>${note}</span></div>`;
    UI.$("hsStats").innerHTML = tile("Parkime gjithsej", s.sessions) + tile("Aktive", s.active) + tile("Të përfunduara", s.completed)
      + tile("Koha e parkimit", this.dur(s.total_duration_ms))
      + tile("Shpenzuar", UI.money(s.spent_cents), s.due_cents ? `edhe ${UI.money(s.due_cents)} për t'u paguar` : "");
  },

  paintList(r, filtered, go) {
    const el = UI.$("hsList");
    if (!r.data.length) {
      el.innerHTML = `<p class="muted" style="padding:14px 0">${filtered ? "Asnjë parkim me këta filtra." : "Ende pa parkime. I pari shfaqet këtu sapo të parkosh."}</p>`;
      return;
    }
    const time = (t) => (t == null ? "—" : UI.fmtDt(t));
    el.innerHTML = `
      <div class="table-wrap"><table class="tbl hs-table">
        <thead><tr><th>Vendi</th><th>Hyrja</th><th>Dalja</th><th>Kohëzgjatja</th><th>Statusi</th><th>Pagesa</th><th>Shuma</th><th></th></tr></thead>
        <tbody>${r.data.map((x, i) => `<tr>
          <td><b class="mono">${UI.esc(x.key)}</b> <small class="muted">${LOTS[x.sector]?.name || ""}</small></td>
          <td data-l="Hyrja">${x.entry_at == null ? `<span class="muted">nuk hyri · ${time(x.date)}</span>` : time(x.entry_at)}</td>
          <td data-l="Dalja">${time(x.exit_at)}</td>
          <td data-l="Kohëzgjatja">${this.dur(x.duration_ms)}</td>
          <td data-l="Statusi">${this.status(x)}</td><td data-l="Pagesa">${this.pay(x)}</td>
          <td data-l="Shuma"><b>${this.sum(x)}</b></td>
          <td class="hs-acts"><button type="button" class="btn btn-sm" data-i="${i}">Detajet</button>${x.invoice_no ? `<button type="button" class="btn btn-sm btn-primary" data-pdf="${i}">PDF</button>` : ""}</td></tr>`).join("")}</tbody></table></div>
      ${r.total_pages > 1 ? `<div class="hs-pages"><button type="button" class="btn btn-sm" data-p="${r.page - 1}" ${r.page <= 1 ? "disabled" : ""}>← Më të rejat</button>
        <span class="muted small">Faqja ${r.page} nga ${r.total_pages}</span>
        <button type="button" class="btn btn-sm" data-p="${r.page + 1}" ${r.page >= r.total_pages ? "disabled" : ""}>Më të vjetrat →</button></div>` : ""}`;
    el.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => this.detail(r.data[b.dataset.i])));
    el.querySelectorAll("[data-pdf]").forEach((b) => (b.onclick = () => this.pdf(r.data[b.dataset.pdf], b)));
    el.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => go(+b.dataset.p)));
  },

  detail(x) {
    const row = (k, val) => `<div class="row-item"><span>${k}</span><b>${val}</b></div>`;
    UI.modal(`
      <h3>Parkimi <span class="mono">${UI.esc(x.id.toUpperCase())}</span></h3>
      <p class="m-sub">${LOTS[x.sector]?.name || ""} · ${LOTS[x.sector]?.title || ""} · ${ParkGeo.floorLabel(x.key)}</p>
      <div class="list-rows">
        ${row("Vendi", `<span class="mono">${UI.esc(x.key)}</span>`)}${row("Targa", `<span class="mono">${UI.esc(x.plate)}</span>`)}
        ${x.entry_at == null ? row("Rezervuar prej", UI.fmtDt(x.date)) : row("Hyrja", UI.fmtDt(x.entry_at))}
        ${x.exit_at == null ? "" : row("Dalja", UI.fmtDt(x.exit_at))}
        ${x.duration_ms == null ? "" : row("Kohëzgjatja", this.dur(x.duration_ms))}
        ${row("Statusi", this.status(x))}${row("Pagesa", this.pay(x))}
        ${x.unit_cents ? row("Llogaritja", `${x.hours} orë × ${UI.money(x.unit_cents)}`) : ""}
        ${x.paid_at ? row("Paguar më", `${UI.fmtDt(x.paid_at)} · ${UI.PAY_METHOD[x.pay_method] || ""}`) : ""}
        ${x.invoice_no ? row("Fatura", `<span class="mono">${UI.esc(x.invoice_no)}</span>`) : ""}
      </div>
      <div class="price-line big"><span>${x.status === "active" ? "Deri tani" : "Totali"}</span><b>${this.sum(x)}</b></div>
      ${x.payment_status === "separate" ? `<p class="hint">Ky parkim u pagua me një rezervim të bërë pa këtë llogari. Shuma shihet te QR-ja e atij rezervimi.</p>` : ""}
      ${x.invoice_no ? `<button type="button" class="btn btn-primary btn-block" id="hsPdf">Shkarko faturën PDF</button>`
        : x.status === "active" ? `<p class="hint">Fatura del pasi ta përfundosh parkimin.</p>` : ""}`);
    const b = UI.$("hsPdf");
    if (b) b.onclick = () => this.pdf(x, b);
  },

  // Me fetch, jo me lidhje të thjeshtë: token-i nuk duhet të dalë kurrë te adresa
  async pdf(x, btn) {
    btn.disabled = true;
    try {
      const url = URL.createObjectURL(await API.historyInvoice(x.id, I18n.lang));
      const a = Object.assign(document.createElement("a"), { href: url, download: `AutoParking-${x.invoice_no}.pdf` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) { UI.toast(e.message, "error"); }
    btn.disabled = false;
  },
});
