"use strict";

/* ============================================================
   Lista e pritjes: kur parkingu është plot, shoferi kërkon të njoftohet sapo
   të lirohet një vend. Kërkon llogari (telefon), që njoftimi të dijë kujt t'i
   shkojë. Radhën, ofertën dhe afatin i vendos serveri (/api/waitlist).
   Karta shfaqet te çdo <div data-waitlist>; oferta del edhe te shiriti (notify.js).
   ============================================================ */
const Waitlist = (window.Waitlist = {
  data: null, timer: null, busy: false,

  init() { this.load(); setInterval(() => { if (this.data?.entry) this.load(); }, 60_000); },
  // Shumë ngjarje njëherësh → një kërkesë e vetme
  poke() { clearTimeout(this.timer); this.timer = setTimeout(() => this.load(), 250); },
  async load() {
    try { this.data = await API.waitlist(); } catch (e) { console.warn("Lista e pritjes:", e.message); return; }
    this.paint();
    Notify.paint();
  },
  // Gjendja e vendeve ndryshoi: pyet serverin vetëm kur parkingu i zgjedhur duket plot
  changed() {
    const full = document.querySelector("[data-waitlist]") && Object.values(LOTS).some((l) => { const c = Data.lotCounts(l.id); return c.unknown < c.total && c.free <= 3; });
    if (full || Object.values(this.data?.sectors || {}).some((s) => s.full)) this.poke();
  },

  html(sector = "") { return `<div data-waitlist="${sector}"></div>`; },
  where: (sector) => (sector ? LOTS[sector].name : "cilido parking"),

  paint() {
    document.querySelectorAll("[data-waitlist]").forEach((el) => {
      const out = this.card(el.dataset.waitlist);
      if (el.dataset.sig === out || el.contains(document.activeElement) && document.activeElement.tagName === "SELECT") return;
      el.dataset.sig = out;
      el.innerHTML = out;
      el.querySelectorAll("[data-wl]").forEach((b) => (b.onclick = () => this.act(b.dataset.wl, el)));
    });
  },

  card(sector) {
    const { entry: e, sectors = {}, offer_minutes: min } = this.data || {};
    if (e?.status === "offered") return `<div class="card card-pad wl on"><div><h3>Vendi <span class="mono">${UI.esc(e.offer.key)}</span> u lirua për ty</h3>
      <p class="muted small">Mbahet deri në orën ${UI.hm(e.offer.until)}. Koha e pagesës (${UI.money(e.offer.rate_cents)}/orë) nis kur ta pranosh.</p></div>
      <div class="wl-acts"><button type="button" class="btn btn-primary" data-wl="accept">Prano vendin</button><button type="button" class="btn btn-ghost" data-wl="leave">Nuk më duhet</button></div></div>`;
    if (e?.status === "waiting") return `<div class="card card-pad wl on"><div><h3>Je në listën e pritjes</h3>
      <p class="muted small">Radha jote: <b>${e.position}</b> · ${this.where(e.sector)}. Të njoftojmë sapo të lirohet një vend.</p>${Notify.pushBtn()}</div>
      <div class="wl-acts"><button type="button" class="btn btn-ghost" data-wl="leave">Dil nga lista</button></div></div>`;
    const full = Object.keys(sectors).filter((id) => sectors[id].full), known = Object.keys(sectors).filter((id) => sectors[id].known);
    const list = sector ? full.filter((id) => id === sector) : full;
    const gone = e?.status === "expired" ? `<p class="alert info">Mundësia nga lista e pritjes skadoi. Mund të hysh përsëri në listë.</p>` : "";
    if (!list.length) return "";
    const all = full.length === known.length;
    return `<div class="card card-pad wl"><div>${gone}<h3>S'ka vende të lira?</h3>
      <p class="muted small">Të njoftojmë kur të lirohet një vend dhe ta mbajmë ${min} minuta për ty.</p>
      ${list.length > 1 || (all && known.length > 1) ? `<div class="field"><label>Parkingu<select data-wl-sector>${all ? `<option value="">Cilido parking</option>` : ""}${list.map((id) => `<option value="${id}">${LOTS[id].name}</option>`).join("")}</select></label></div>` : ""}</div>
      <div class="wl-acts"><button type="button" class="btn btn-primary" data-wl="join" data-one="${list[0]}">Më njofto kur të lirohet një vend</button></div></div>`;
  },

  // Për shiritin e njoftimeve (notify.js)
  notice() {
    const e = this.data?.entry;
    if (e?.status !== "offered" || e.offer.until <= Date.now()) return null;
    return { id: `offer:${e.id}`, html: `<span class="nt-text"><b>Vendi ${UI.esc(e.offer.key)} u lirua për ty</b><small>mbahet deri në orën ${UI.hm(e.offer.until)}</small></span><button type="button" class="btn btn-sm btn-primary" data-wl-accept="1">Prano</button>` };
  },

  async act(what, el) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (what === "join") {
        const pick = el.querySelector("[data-wl-sector]"), sector = pick ? pick.value : el.querySelector("[data-one]").dataset.one;
        if (!API.store.visitor?.token) await Account.open({ reason: "Për listën e pritjes duhet edhe numri i telefonit, që të dimë kë të njoftojmë." });
        if (!API.store.visitor?.token) { UI.toast("Shto numrin e telefonit që të hysh në listën e pritjes", "error"); return; }
        this.data = await API.waitlistJoin(sector || null);
        UI.toast("Hyre në listën e pritjes", "ok");
      } else if (what === "leave") {
        this.data = await API.waitlistLeave();
        UI.toast("Nuk je më në listën e pritjes", "ok");
      } else {
        const r = await API.waitlistAccept();
        this.data = { ...this.data, entry: null };
        Flow.reserved(r);
      }
    } catch (e) { UI.toast(e.message, "error", 5000); }
    finally { this.busy = false; await this.load(); }
  },
});
