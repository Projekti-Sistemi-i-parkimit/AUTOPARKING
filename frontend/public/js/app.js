"use strict";

/* ============================================================
   Faqja publike: llogaria e shoferit, routing, SSE dhe pamjet.
   (UI, Theme dhe Data vijnë nga shared/js/core.js. Paneli i adminit
   është aplikacion më vete — frontend/admin, në një server tjetër.)

   Pamjet:
     #/            Ballina — 4 parkingjet, harta live (3D ose 2D), vendi i zgjedhur
     #/map         Harta e plotë
     #/p/KEY       Faqja që hapet nga QR-kodi i një vendi ("Parkova këtu")
     #/find        Gjej veturën — rruga 3D deri te vendi im
     #/reserve     Rezervo — pa regjistrim (mjafton targa; një prekje kur njihesh)
     #/r/TOKEN     Rezervimi im (QR-ja e rezervimit)
     #/qr          QR Parking — kodi me dorë, parkimi im, QR-të e rezervimeve
     #/history     Historiku im dhe faturat PDF, vetëm me llogari (js/history.js)
     #/display     Ekrani i hyrjes për TV / projektor (js/display.js)

   Pamja 3D jeton te js/scene3d.js (modul ES, ngarkohet vetëm kur duhet),
   harta 2D te js/map2d.js; gjeometria e parkingjeve te js/lots.js.
   ============================================================ */

/* ---------- Shoferi: "Vetura ime" ----------
   REGJISTRIMI NUK ËSHTË I DETYRUESHËM. Mjafton targa: pajisja e mban mend
   dhe herën tjetër pyet vetëm «A je me të njëjtën veturë?».
   Telefoni është opsional — me të krijohet llogaria dhe shoferi njihet edhe
   në pajisje të tjera. Emri është gjithmonë opsional. */
const Account = (window.Account = {
  get me() { return API.identity(); }, // { plate, phone, name, account } ose null
  get v() { return API.store.visitor; },

  // Ruan veturën. Kurrë nuk e bllokon shoferin: nëse telefoni është i lidhur
  // me një targë tjetër, vazhdohet pa llogari (kthehet { note }).
  // strict = true (dritarja "Vetura ime") → gabimi i shfaqet përdoruesit.
  async remember({ plate, phone = "", name }, { strict = false } = {}) {
    const v = API.store.visitor;
    if (v) {
      const patch = {};
      if (plate && plate !== v.plate) patch.plate = plate;
      if (phone && phone !== v.phone) patch.phone = phone;
      if (name !== undefined && name !== (v.name || "")) patch.name = name;
      if (Object.keys(patch).length) await API.updateMe(patch);
      return {};
    }
    const old = API.store.guest || {};
    const next = { plate, phone: phone || old.phone || "", name: name !== undefined ? name : old.name || "" };
    if (next.phone) {
      try { await API.visitorLogin(next); return {}; }
      catch (e) {
        if (strict || e.status !== 409) throw e;
        API.store.guest = next;
        return { note: "Ky numër telefoni është i lidhur me një targë tjetër — vazhdove pa llogari, vetëm me targën." };
      }
    }
    API.store.guest = next;
    return {};
  },

  renderCard() {
    const me = this.me;
    UI.$("accountCard").innerHTML = me
      ? `<span class="avatar">${UI.esc((me.name || me.plate || "?").trim()[0].toUpperCase())}</span>
         <span class="acc-text"><b>${UI.esc(me.name || "Vetura ime")}</b><small class="mono">${UI.esc(me.plate)}</small></span>`
      : `<span class="avatar ghost">+</span>
         <span class="acc-text"><b>Vetura ime</b><small>shto targën — pa regjistrim</small></span>`;
  },

  // Hap dritaren "Vetura ime". Kthen Promise<boolean> (true = shoferi njihet në fund).
  open({ reason = "" } = {}) {
    return new Promise((resolve) => {
      const me = this.me;
      UI.modal(`
        <h3>Vetura ime</h3>
        <p class="m-sub">${UI.esc(reason) || (me
          ? "Me këto të dhëna të njohim vetë — te rezervimi dhe parkimi mjafton një prekje."
          : "Shkruaj vetëm targën: kjo pajisje do ta mbajë mend. Nuk ka nevojë për regjistrim.")}</p>
        <div id="accAlert"></div>
        <form id="accForm" novalidate>
          <div class="field"><label for="accPlate">Targa e veturës</label>
            <input id="accPlate" class="plate-input big" maxlength="15" autocapitalize="characters" autocomplete="off" placeholder="p.sh. 01-234-AB" value="${UI.esc(me?.plate || "")}"></div>
          <div class="form-row">
            <div class="field"><label for="accPhone">Telefoni <span class="muted">(opsional)</span></label>
              <input id="accPhone" type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="p.sh. 044 123 456" value="${UI.esc(me?.phone || "")}"></div>
            <div class="field"><label for="accName">Emri <span class="muted">(opsional)</span></label>
              <input id="accName" maxlength="40" autocomplete="name" placeholder="p.sh. Arta" value="${UI.esc(me?.name || "")}"></div>
          </div>
          <p class="hint" style="margin-bottom:12px">Me numrin e telefonit të njohim edhe në pajisje të tjera. Ke ndërruar veturë? Mjafton të ndryshosh targën.</p>
          <button class="btn btn-primary btn-block" id="accBtn" type="submit">Ruaj</button>
        </form>
        ${me ? `<button class="btn btn-ghost btn-block mt" id="accOut" type="button">Harroje veturën në këtë pajisje</button>` : ""}`);
      let done = false;
      UI.onModalClose = () => { if (!done) resolve(!!this.me); };

      UI.$("accForm").onsubmit = async (e) => {
        e.preventDefault();
        const box = UI.$("accAlert");
        const err = (msg) => { box.innerHTML = `<div class="alert error">${UI.esc(msg)}</div>`; };
        const plate = UI.normPlate(UI.$("accPlate").value);
        const phone = UI.normPhone(UI.$("accPhone").value);
        const name = UI.$("accName").value.trim();
        if (!UI.validPlate(plate)) return err("Shkruaj targën e veturës (p.sh. 01-234-AB).");
        if (phone && !UI.validPhone(phone)) return err("Numri i telefonit s'është i vlefshëm — korrigjoje ose lëre bosh.");
        const btn = UI.$("accBtn");
        btn.disabled = true;
        try {
          await this.remember({ plate, phone, name }, { strict: true });
          UI.toast(`Vetura ${plate} u ruajt`, "ok");
          done = true;
          UI.closeModal();
          resolve(true);
        } catch (ex) {
          err(ex.message);
          btn.disabled = false;
        }
      };
      const out = UI.$("accOut");
      if (out) out.onclick = () => {
        API.visitorLogout();
        UI.toast("Vetura u harrua në këtë pajisje");
        done = true;
        UI.closeModal();
        resolve(false);
      };
    });
  },

  async ensure(reason) { return this.me ? true : this.open({ reason }); },
});

/* ---------- "Kush po parkon?" — blloku i përbashkët i formularëve ----------
   Shofer i njohur  → kartë me targën dhe pyetjen «A je me të njëjtën veturë?»
                       (një prekje mjafton; "Veturë tjetër" hap fushën e targës).
   Shofer i ri      → vetëm fusha e targës; telefoni/emri të fshehur si opsionalë. */
const Who = (window.Who = {
  html(p, { ask = "A je me të njëjtën veturë?" } = {}) {
    const me = API.identity();
    if (me) {
      return `
        <div class="who-card">
          <span class="plate-chip">${UI.esc(me.plate)}</span>
          <div class="who-text"><b>${ask}</b><small>${UI.esc([me.name, me.phone].filter(Boolean).join(" · ") || "E ruajtur në këtë pajisje")}</small></div>
          <button type="button" class="btn btn-sm btn-ghost" id="${p}Other">Veturë tjetër</button>
        </div>
        <div id="${p}OtherBox" hidden>
          <div class="field"><label for="${p}Plate">Targa e veturës tjetër</label>
            <input id="${p}Plate" class="plate-input big" maxlength="15" autocapitalize="characters" autocomplete="off" placeholder="p.sh. 01-234-AB"></div>
          ${me.account
            ? `<label class="checkbox-row"><input type="checkbox" id="${p}Keep"> <span>Ruaje si veturën time (herën tjetër del kjo)</span></label>`
            : `<p class="hint" style="margin-bottom:12px">Pajisja do ta mbajë mend këtë targë për herën tjetër.</p>`}
        </div>`;
    }
    return `
      <div class="field"><label for="${p}Plate">Targa e veturës</label>
        <input id="${p}Plate" class="plate-input big" maxlength="15" autocapitalize="characters" autocomplete="off" placeholder="p.sh. 01-234-AB">
        <div class="hint">Mjafton targa — pa regjistrim. Herën tjetër të njohim vetë.</div></div>
      <details class="more">
        <summary>Shto telefonin ose emrin <span class="muted small">(opsionale)</span></summary>
        <div class="form-row">
          <div class="field"><label for="${p}Phone">Telefoni</label>
            <input id="${p}Phone" type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="p.sh. 044 123 456"></div>
          <div class="field"><label for="${p}Name">Emri</label>
            <input id="${p}Name" maxlength="40" autocomplete="name" placeholder="p.sh. Arta"></div>
        </div>
        <p class="hint" style="margin-bottom:8px">Me numrin e telefonit të njohim edhe në pajisje të tjera.</p>
      </details>`;
  },

  bind(p) {
    const other = UI.$(`${p}Other`);
    if (other) other.onclick = () => {
      const box = UI.$(`${p}OtherBox`);
      box.hidden = !box.hidden;
      other.textContent = box.hidden ? "Veturë tjetër" : "E njëjta veturë";
      if (!box.hidden) UI.$(`${p}Plate`).focus();
    };
  },

  // Kthen { plate, note? } ose { error }. Shoferi i ri ruhet në pajisje.
  async resolve(p) {
    const me = API.identity();
    const box = UI.$(`${p}OtherBox`);
    if (me && (!box || box.hidden)) return { plate: me.plate };
    const plate = UI.normPlate(UI.$(`${p}Plate`)?.value);
    if (!UI.validPlate(plate)) return { error: "Shkruaj targën e veturës (p.sh. 01-234-AB)." };
    if (me) {
      if (plate !== me.plate && (!me.account || UI.$(`${p}Keep`)?.checked)) await Account.remember({ plate });
      return { plate };
    }
    const phone = UI.normPhone(UI.$(`${p}Phone`)?.value);
    const name = (UI.$(`${p}Name`)?.value || "").trim();
    if (phone && !UI.validPhone(phone)) return { error: "Numri i telefonit s'është i vlefshëm — korrigjoje ose lëre bosh." };
    const r = await Account.remember({ plate, phone, name });
    return { plate, note: r.note };
  },
});

/* ---------- Veprimet e shpejta: rezervo / parko me një prekje ---------- */
// Rezervim që s'u përdor: vendi u mbajt, prandaj fatura mbetet për t'u paguar
const unpaidRow = (r) => `<div class="row-item"><span><b class="mono">${UI.esc(r.key)}</b> <span class="muted small">nuk u përdor · ${UI.fmtDt(r.starts_at)} · ${UI.money(r.amount_cents)}</span>
    <span class="badge occupied">E papaguar</span></span>
  <span class="row-btns"><button class="btn btn-sm btn-primary" data-pay="${UI.esc(r.key)}" data-start="${+r.starts_at}">Paguaj</button></span></div>`;

const Flow = (window.Flow = {
  // Formulari i rezervimit — i njëjti te dritarja e shpejtë dhe te faqja "Rezervo".
  // key = vend i fiksuar; përndryshe shfaqet lista e vendeve të lira (options).
  reserveFormHtml(p, { key = null, options = "" } = {}) {
    const today = new Date().toISOString().slice(0, 10);
    return `
      <div id="${p}Alert"></div>
      <form id="${p}Form" novalidate>
        ${key ? "" : `<div class="field"><label for="${p}Spot">Vendi i parkimit <span class="muted">(vetëm të lirët)</span></label>
          <select id="${p}Spot">${options}</select></div>`}
        ${Who.html(p)}
        <details class="more" id="${p}When">
          <summary>Kur? <b id="${p}WhenTxt">Tani · pa orar daljeje</b> <span class="muted small">— ndrysho</span></summary>
          <div class="form-row">
            <div class="field"><label for="${p}Date">Data</label><input type="date" id="${p}Date" value="${today}" min="${today}"></div>
            <div class="field"><label for="${p}Start">Ora e hyrjes</label><input type="time" id="${p}Start" value="${UI.hm(Date.now())}"></div>
          </div>
          <label class="checkbox-row"><input type="checkbox" id="${p}Open" checked> <span>Nuk e di ende kur do të dal</span></label>
          <div class="field" id="${p}EndField" hidden><label for="${p}End">Ora e planifikuar e daljes</label>
            <input type="time" id="${p}End" value="${UI.hm(Date.now() + 2 * 3600_000)}"></div>
        </details>
        <div class="price-line"><span>Çmimi <small id="${p}PriceNote">sipas kohës reale</small></span><b id="${p}Price">${UI.money(UI.tariffOf(key).rate_cents)}/orë</b></div>
        <button class="btn btn-primary btn-block btn-lg" id="${p}Btn" type="submit">✓ ${API.identity() ? "Po, rezervo" : "Rezervo"}${key ? " " + UI.esc(key) : ""}</button>
        <p class="hint center mt">Koha e pagesës fillon sapo të rezervosh, ose në orën që zgjedh. Çdo orë e nisur paguhet e plotë. Paguan kur del ose kur e anulon.</p>
      </form>`;
  },

  bindReserveForm(p, { key = null, onDone, onBusy } = {}) {
    Who.bind(p);
    let touched = false;
    const el = (n) => UI.$(`${p}${n}`);
    const today = new Date().toISOString().slice(0, 10);
    // Orari i zgjedhur → trupi i kërkesës (parazgjedhja: tani, pa orar daljeje)
    const when = () => {
      if (!touched) return { open_ended: true };
      const [sy, sm, sd] = (el("Date").value || today).split("-").map(Number);
      const [sh, smin] = (el("Start").value || UI.hm(Date.now())).split(":").map(Number);
      const start = Math.max(new Date(sy, sm - 1, sd, sh, smin, 0, 0).getTime(), Date.now());
      if (el("Open").checked) return { start, open_ended: true };
      const [eh, emin] = (el("End").value || "00:00").split(":").map(Number);
      let end = new Date(sy, sm - 1, sd, eh, emin, 0, 0).getTime();
      if (end <= start) end += 24 * 3600_000; // dalja pas mesnate → dita tjetër
      return { start, end };
    };
    // Çmimi llogaritet njësoj si në server: orë × tarifë, ose tarifë fikse pa orar
    const paintPrice = () => {
      const w = when(), t = UI.tariffOf(key || el("Spot")?.value);
      const hours = w.end ? Math.max(1, Math.ceil((w.end - w.start) / 3600_000)) : null;
      el("Price").textContent = `${UI.money(t.rate_cents)}/orë`;
      el("PriceNote").textContent = hours ? `sipas kohës reale · për ${hours} orë rreth ${UI.money(hours * t.rate_cents)}` : "sipas kohës reale";
    };
    paintPrice();
    const syncWhen = () => {
      touched = true;
      paintPrice();
      const open = el("Open").checked;
      el("EndField").hidden = open;
      const day = el("Date").value && el("Date").value !== today ? el("Date").value.split("-").reverse().slice(0, 2).join(".") + " · " : "";
      el("WhenTxt").textContent = `${day}${el("Start").value || "tani"} · ${open ? "pa orar daljeje" : "deri " + el("End").value}`;
    };
    el("When").querySelectorAll("input").forEach((i) => i.addEventListener("change", syncWhen));

    el("Form").onsubmit = async (e) => {
      e.preventDefault();
      const box = el("Alert"), btn = el("Btn");
      const fail = (msg) => {
        onBusy?.(false);
        box.innerHTML = `<div class="alert error">${UI.esc(msg)}</div>`;
        btn.disabled = false;
        box.scrollIntoView({ block: "nearest" });
      };
      const spotKey = key || el("Spot").value;
      if (!spotKey) return fail("S'ka vende të lira për momentin.");
      btn.disabled = true;
      onBusy?.(true);
      try {
        const who = await Who.resolve(p);
        if (who.error) return fail(who.error);
        const body = when();
        if (who.plate !== API.identity()?.plate) body.plate = who.plate; // veturë tjetër vetëm për këtë rezervim
        const r = await API.reserve(spotKey, body);
        if (who.note) UI.toast(who.note, "info", 6500);
        onBusy?.(false);
        btn.disabled = false;
        onDone?.(r);
      } catch (err) { fail(err.message); }
    };
  },

  // Dalja nga një vend online. Qëndrimi ose fatura e rezervimit paguhet këtu
  // dhe dalja vazhdon vetë. Kthen true kur vendi u lirua.
  async leave(key) {
    try { await API.leaveParking(key); return true; }
    catch (e) {
      if (e.code !== "session_unpaid") throw e;
      const p = Data.mine.parking.find((x) => x.key === key);
      const bill = Data.myRunning(key);
      return this.payThen({
        title: "Paguaj parkimin", key, cents: e.data.amount_cents, button: "Paguaj dhe dil",
        time: bill ? UI.clock(bill) : p ? UI.fmtDur(Date.now() - p.started_at) : "",
        run: async (method) => { await API.payParking(key, method); await API.leaveParking(key); },
      });
    }
  },

  // Anulimi. Pasi të ketë nisur koha e pagesës, paguhet dhe anulohet njëherësh.
  // Kthen true kur rezervimi u anulua, false kur dritarja u mbyll pa paguar.
  async cancel(key, token) {
    const send = (method) => (token ? API.reservationCancel(token, method) : API.cancelReserve(key, method));
    try { await send(); return true; }
    catch (e) {
      if (e.code !== "cancel_unpaid") throw e;
      return this.payThen({ title: "Paguaj dhe anulo rezervimin", key, cents: e.data.amount_cents, button: "Paguaj dhe anulo", time: UI.clock(e.data), run: send });
    }
  },

  // Dritarja e pagesës para daljes ose anulimit; run(method) paguan dhe vazhdon.
  payThen({ title, key, cents, button, time, run }) {
    return new Promise((resolve) => {
      UI.modal(`
          <h3>${title}</h3>
          <p class="m-sub">Vendi <b class="mono">${UI.esc(key)}</b>${time ? ` · ${time}` : ""}</p>
          <div class="price-line big"><span>Për të paguar</span><b>${UI.money(cents)}</b></div>
          <div class="pay-methods">
            <label class="pay-opt"><input type="radio" name="stM" value="card" checked><span><b>Kartelë bankare</b><small>Visa · Mastercard</small></span></label>
            <label class="pay-opt"><input type="radio" name="stM" value="ebanking"><span><b>E-banking</b><small>transfer nga banka jote</small></span></label>
          </div>
          <button class="btn btn-primary btn-block btn-lg" id="stPay">${button}</button>
          <p class="hint center mt">Pagesë demonstruese (simulim) — nuk kërkohen dhe nuk ruhen të dhëna kartele.</p>
          <div id="stAlert"></div>`);
      UI.onModalClose = () => resolve(false);
      UI.$("stPay").onclick = async (ev) => {
        ev.target.disabled = true;
        try {
          await run(document.querySelector('input[name="stM"]:checked').value);
          UI.onModalClose = null; UI.closeModal(); resolve(true);
        } catch (err) { UI.$("stAlert").innerHTML = `<div class="alert error mt">${UI.esc(err.message)}</div>`; ev.target.disabled = false; }
      };
    });
  },

  // Dritarja e shpejtë: "Rezervo vendin B-P7" → një prekje për shoferin e njohur.
  reserve(key) {
    const lot = UI.lotOf(key);
    UI.modal(`
      <h3>Rezervo vendin <span class="mono">${UI.esc(key)}</span></h3>
      <p class="m-sub">${lot.name} · ${lot.title} · ${ParkGeo.floorLabel(key)}</p>
      ${this.reserveFormHtml("fr", { key })}`);
    this.bindReserveForm("fr", { key, onDone: (r) => this.reserved(r) });
  },

  // Konfirmimi pas rezervimit. Pagesa bëhet në fund të parkimit.
  reserved(r) {
    const hold = r.end ? `nga ${UI.hm(r.start)} deri ${UI.hm(r.end)}` : `mbahet për ty deri në orën ${UI.hm(r.start + 2 * 3600_000)}`;
    const due = r.amount_cents > 0 && !r.paid;
    const invUrl = `${UI.qrBase()}/#/r/${encodeURIComponent(r.token)}`;
    UI.modal(`
      <div class="done">
        <div class="done-ic">✓</div>
        <h3>Vendi <span class="mono">${UI.esc(r.key)}</span> u rezervua</h3>
        <p>për veturën <span class="plate-chip">${UI.esc(r.plate)}</span> · ${r.start > Date.now() + 60_000 ? UI.fmtDt(r.start) + " · " : ""}${hold}</p>
        ${due ? `
          <div class="invoice-mini">
            <div><small>Fatura ${UI.esc(r.invoice_no || "")}</small><b>${UI.owed(r)}</b></div>
            ${r.running ? `<div><small>Koha e pagesës</small><b>${UI.clock(r)}</b></div>` : `<span class="badge reserved">Paguhet në dalje</span>`}
          </div>
          <p class="hint">${r.running ? "Koha e pagesës ka filluar. Çdo orë e nisur paguhet e plotë, edhe nëse e anulon rezervimin." : "Koha e pagesës fillon në orën e rezervimit. Deri atëherë mund ta anulosh falas."}</p>
          <p class="hint">${r.has_sensor
            ? "Te maketa vendi shfaqet me «R» në LCD. Kur të parkosh, skano QR-kodin e vendit. Para se të dalësh paguaj faturën dhe barriera hapet."
            : "Kur të mbërrish shtyp «Parko këtu». Kur ta përfundosh parkimin shtyp «Po largohem» dhe paguan."}</p>
          <div class="qr-inline">
            <div class="qr-box">${UI.qrSvg(invUrl, 3)}</div>
            <small>QR-ja e faturës — skanoje me telefon për ta parë ose paguar para daljes.</small>
          </div>`
        : `<p class="hint">${r.has_sensor ? "Vendi shfaqet me «R» në LCD-në e maketës. Parko aty dhe skano QR-kodin e vendit — vetëm ti mund ta verifikosh." : "Kur të mbërrish shtyp «Parko këtu»."}</p>`}
        ${r.end ? `<p class="hint">Rreth ${Math.round(Notify.before / 60_000)} min para orës së daljes të kujtojmë dhe mund ta zgjatësh me 1 orë.</p>${Notify.pushBtn()}` : ""}
        <div class="sp-actions">
          <a class="btn" href="#/find?key=${encodeURIComponent(r.key)}" onclick="UI.closeModal()">Trego rrugën</a>
          <a class="btn" href="#/r/${encodeURIComponent(r.token)}" onclick="UI.closeModal()">Fatura</a>
          <button class="btn btn-ghost" type="button" onclick="UI.closeModal()">Mbyll</button>
        </div>
      </div>`);
    Views.sel = r.key;
    Live.refreshAnd(true);
    Notify.sync();
  },

  // Pagesa ONLINE e faturës së rezervimit. DEMO: pagesa simulohet — nuk
  // kërkohen dhe nuk ruhen të dhëna kartele. then = çfarë bëhet pas pagesës (dalja).
  async pay(token, then) {
    let r;
    try { r = await API.reservation(token); }
    catch (e) { UI.toast(e.message, "error"); return; }
    const inv = r.invoice || {};
    if (inv.paid) { UI.toast(`Fatura ${inv.no || ""} është paguar tashmë`, "ok"); Live.refreshAnd(true); return; }
    if (!["reserved", "active", "completed", "expired"].includes(r.status) || (r.status === "expired" && !inv.since)) {
      UI.toast("Ky rezervim nuk është më në fuqi — s'ka faturë për të paguar", "error");
      return;
    }
    const lot = LOTS[r.sector] || { name: r.sector };
    UI.modal(`
      <h3>Paguaj faturën</h3>
      <p class="m-sub">${UI.esc(inv.no || "")} · vendi <span class="mono">${UI.esc(r.key)}</span> · ${UI.esc(lot.name)}</p>
      <div id="pyAlert"></div>
      <div class="price-line big"><span>Për të paguar</span><b>${UI.money(inv.amount_cents)}</b></div>
      <form id="pyForm" novalidate>
        <div class="pay-methods" role="radiogroup" aria-label="Mënyra e pagesës">
          <label class="pay-opt"><input type="radio" name="pyM" value="card" checked><span><b>Kartelë bankare</b><small>Visa · Mastercard</small></span></label>
          <label class="pay-opt"><input type="radio" name="pyM" value="ebanking"><span><b>E-banking</b><small>transfer nga banka jote</small></span></label>
        </div>
        <button class="btn btn-primary btn-block btn-lg" id="pyBtn" type="submit">${then ? "Paguaj dhe dil" : `Paguaj ${UI.money(inv.amount_cents)}`}</button>
        <p class="hint center mt">Pagesë demonstruese (simulim) — nuk kërkohen dhe nuk ruhen të dhëna kartele.</p>
      </form>`);
    UI.$("pyForm").onsubmit = async (e) => {
      e.preventDefault();
      const btn = UI.$("pyBtn");
      btn.disabled = true;
      try {
        const method = document.querySelector('input[name="pyM"]:checked')?.value || "card";
        const r = await API.reservationPay(token, method);
        if (then) await then(); else this.paid(r, token);
      } catch (err) {
        UI.$("pyAlert").innerHTML = `<div class="alert error">${UI.esc(err.message)}</div>`;
        btn.disabled = false;
      }
    };
  },

  // Konfirmimi i pagesës.
  paid(r, token) {
    const inv = r.invoice || {};
    const next = r.has_sensor
      ? (r.status === "active" ? "Vetura jote është në vend — barriera e daljes hapet për ty." : "Parko te vendi i rezervuar dhe skano QR-kodin e tij — pastaj barriera e daljes hapet për ty.")
      : (r.status === "reserved" ? "Kur të mbërrish shtyp «Parko këtu» te vendi yt." : "Faleminderit!");
    UI.modal(`
      <div class="done">
        <div class="done-ic">✓</div>
        <h3>Pagesa u krye</h3>
        <p>Fatura <b class="mono">${UI.esc(inv.no || "")}</b> · <b>${UI.money(inv.amount_cents)}</b> · ${UI.esc(UI.PAY_METHOD[inv.method] || "")}</p>
        <p class="hint">${next}</p>
        <div class="sp-actions">
          <a class="btn btn-primary" href="#/r/${encodeURIComponent(token)}" onclick="UI.closeModal()">Shiko faturën</a>
          ${["reserved", "active"].includes(r.status) ? `<a class="btn" href="#/find?key=${encodeURIComponent(r.key)}" onclick="UI.closeModal()">Trego rrugën</a>` : ""}
          <button class="btn btn-ghost" type="button" onclick="UI.closeModal()">Mbyll</button>
        </div>
      </div>`);
    Live.refreshAnd(true);
    if (Router.current?.route === "r") Router.render();
  },

  // Pagesa sipas vendit — token-in e faturës e mban pajisja që bëri rezervimin.
  payFor(key, start) {
    const tk = API.reservationTokenOf(key, start);
    if (!tk) {
      UI.toast("Ky rezervim u bë nga një pajisje tjetër — hape me QR-kodin e faturës për ta paguar, ose paguaj kesh te sporteli", "error", 7000);
      return;
    }
    return this.pay(tk);
  },

  // Dritarja "Parko këtu" (parkingjet online). Kthen Promise me përgjigjen e
  // skanimit; refuzohet me Error("") kur shoferi e mbyll dritaren.
  park(key) {
    return new Promise((resolve, reject) => {
      const lot = UI.lotOf(key);
      UI.modal(`
        <h3>Parko te <span class="mono">${UI.esc(key)}</span></h3>
        <p class="m-sub">${lot.name} · ${lot.title} · ${ParkGeo.floorLabel(key)}</p>
        <div id="fpAlert"></div>
        <form id="fpForm" novalidate>
          ${Who.html("fp", { ask: "A po parkon me këtë veturë?" })}
          <button class="btn btn-primary btn-block btn-lg" id="fpBtn" type="submit">✓ ${API.identity() ? "Po, parkova këtu" : "Parkova këtu"}</button>
        </form>`);
      Who.bind("fp");
      let done = false;
      UI.onModalClose = () => { if (!done) reject(new Error("")); };
      UI.$("fpForm").onsubmit = async (e) => {
        e.preventDefault();
        const btn = UI.$("fpBtn");
        const fail = (msg) => { UI.$("fpAlert").innerHTML = `<div class="alert error">${UI.esc(msg)}</div>`; btn.disabled = false; };
        btn.disabled = true;
        try {
          const who = await Who.resolve("fp");
          if (who.error) return fail(who.error);
          const r = await Views.doPark(key, who.plate !== API.identity()?.plate ? who.plate : undefined);
          if (who.note) UI.toast(who.note, "info", 6500);
          done = true;
          UI.closeModal();
          resolve(r);
        } catch (err) {
          fail(err.message);
        }
      };
    });
  },
});

/* ---------- Pamja e parkingut: 3D (three.js) me alternativë 2D ---------- */
const Viewer = (window.Viewer = {
  scene: null, host: null, lotId: null, opts: {}, level: 0, selected: null, token: 0,
  route2d: null, // vendi drejt të cilit është vizatuar rruga (mbahet edhe kur ndërrohet 3D ↔ 2D)
  mode: localStorage.getItem("pi_view_mode") === "2d" ? "2d" : "3d",
  module: null, note: "",

  load() { return this.module || (this.module = import("./scene3d.js")); },

  async mount(host, lotId, opts = {}) {
    this.destroy();
    this.host = host; this.lotId = lotId; this.opts = opts;
    this.level = opts.level || 0;
    this.selected = opts.selected || null;
    this.route2d = null;
    const lot = LOTS[lotId];
    host.classList.add("viewer");
    host.innerHTML = `
      <div class="viewer-bar">
        <div class="viewer-title"><span class="lot-badge k-${lot.kind}">P${lot.n}</span>
          <div><b>${lot.name} · ${lot.title}</b><small>${lot.tag}</small></div></div>
        <div class="viewer-tools">
          ${lot.floors > 1 ? `<div class="seg" data-v="floors">${Array.from({ length: lot.floors }, (_, i) =>
            `<button type="button" data-level="${i}">K${i + 1}</button>`).join("")}</div>` : ""}
          <div class="seg"><button type="button" data-mode="3d">3D</button><button type="button" data-mode="2d">2D</button></div>
          <button type="button" class="tool" data-v="reset" title="Rikthe pamjen" aria-label="Rikthe pamjen">⟲</button>
          <button type="button" class="tool" data-v="rotate" title="Rrotullim automatik" aria-label="Rrotullim automatik">↻</button>
          ${opts.drive !== false ? `<button type="button" class="tool wide" data-v="drive" title="Vozit vetë nga hyrja deri te vendi">🚗 Vozit</button>` : ""}
        </div>
      </div>
      <div class="viewer-stage" data-v="stage"></div>
      <div class="viewer-legend">
        <span><i class="c-free"></i>I lirë</span><span><i class="c-occupied"></i>I zënë</span>
        <span><i class="c-reserved"></i>Rezervuar</span><span><i class="c-mine"></i>Vetura ime</span>
        <span><i class="c-unknown"></i>Pa sinjal</span>
        <small data-v="note"></small>
      </div>`;

    host.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => this.setMode(b.dataset.mode)));
    host.querySelectorAll("[data-level]").forEach((b) => (b.onclick = () => this.setLevel(+b.dataset.level)));
    const q = (n) => host.querySelector(`[data-v="${n}"]`);
    q("reset").onclick = () => {
      this.route2d = null;
      this.scene?.clearRoute(); this.scene?.resetView();
      if (!this.scene) this.render2d();
    };
    q("rotate").onclick = (e) => {
      const on = !e.currentTarget.classList.contains("on");
      e.currentTarget.classList.toggle("on", on);
      this.scene?.setAutoRotate(on);
    };
    if (q("drive")) q("drive").onclick = () => {
      if (!this.scene) { UI.toast("Vozitja kërkon pamjen 3D", "info"); return; }
      this.scene.toggleDrive();
    };
    await this.build();
  },

  async build() {
    const my = ++this.token;
    const stage = this.host?.querySelector('[data-v="stage"]');
    if (!stage) return;
    if (this.scene) { this.scene.dispose(); this.scene = null; }
    stage.classList.remove("is2d");
    stage.innerHTML = this.mode === "3d" ? `<div class="viewer-loading"><span class="spinner"></span> Duke ngarkuar pamjen 3D…</div>` : "";

    if (this.mode === "3d") {
      try {
        const mod = await this.load();
        if (my !== this.token || !stage.isConnected) return;
        if (!mod.webglAvailable()) throw new Error("WebGL s'mbështetet");
        stage.innerHTML = "";
        this.scene = new mod.ParkingScene(stage, {
          lotId: this.lotId,
          onSelect: (key) => { this.selected = key; this.opts.onSelect?.(key); },
          onPark: (key) => this.opts.onPark?.(key),
          getPlate: () => API.identity()?.plate,
          onLevel: (n) => {
            if (n >= 0) { this.level = n; this.syncTools(); }
            else this.host?.querySelectorAll("[data-level]").forEach((b) => b.classList.remove("on"));   // e gjithë ndërtesa
          },
          onRotate: (on) => this.host?.querySelector('[data-v="rotate"]')?.classList.toggle("on", on),
          // kartela mbi vend përdor po ato veprime që ka paneli «Vendi i zgjedhur»
          actions: (key) => (key === this.selected && this.opts.actions?.()) || [],
          onAction: (id) => !!this.opts.onAction?.(id),
          onDrive: (on) => this.host?.querySelector('[data-v="drive"]')?.classList.toggle("on", on),
        });
        if (LOTS[this.lotId].floors > 1) this.scene.setLevel(this.level, false);
        this.applyGates();
        this.note = "Tërhiq për të rrotulluar · rrotëz/dy gishta për zmadhim";
      } catch (e) {
        console.warn("Pamja 3D s'u ngarkua:", e);
        this.mode = "2d";
        this.note = "Pamja 3D s'u ngarkua në këtë pajisje — po shfaqet planimetria 2D";
      }
    } else this.note = "Kliko një vend për detaje, rrugë ose rezervim";
    if (my !== this.token) return;
    if (this.mode === "2d") this.render2d();
    this.refresh();
    if (this.selected) this.scene?.select(this.selected);
    if (this.route2d && this.scene) this.scene.navigateTo(this.route2d, { fly: false });
    this.syncTools();
    this.opts.onReady?.(this);
  },

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    localStorage.setItem("pi_view_mode", mode);
    this.build();
  },

  setLevel(n) {
    this.level = n;
    if (this.scene) this.scene.setLevel(n);
    else this.render2d();
    this.syncTools();
  },

  syncTools() {
    if (!this.host) return;
    this.host.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === this.mode));
    this.host.querySelectorAll("[data-level]").forEach((b) => b.classList.toggle("on", +b.dataset.level === this.level));
    const note = this.host.querySelector('[data-v="note"]');
    if (note) note.textContent = this.note;
    for (const n of ["rotate", "drive"]) {
      const b = this.host.querySelector(`[data-v="${n}"]`);
      if (b) b.disabled = this.mode !== "3d";
    }
  },

  states() {
    const out = {};
    const total = ParkGeo.total(LOTS[this.lotId]);
    const now = Date.now();
    // vendet që i mban një rezervim në pritje (edhe kur dikush ka parkuar aty)
    const held = new Set(Data.state.res.filter((r) => !r.start || r.start <= now).map((r) => r.key));
    for (let n = 1; n <= total; n++) {
      const key = `${this.lotId}-P${n}`;
      const sp = Data.state.spots[key];
      out[key] = {
        status: Data.displayStatus(key), mine: Data.isMine(key), verified: !!sp?.verified, cm: sp?.cm,
        held: sp?.status === "occupied" && held.has(key),
        myRes: !!Data.myReservation(key),   // rezervimi im: te vozitja 3D lejohet si destinacion
      };
    }
    return out;
  },

  refresh() {
    if (!this.host) return;
    if (this.scene) this.scene.update(this.states());
    else if (this.mode === "2d") this.render2d();
  },

  // Harta 2D (SVG) — js/map2d.js
  render2d() {
    const stage = this.host?.querySelector('[data-v="stage"]');
    if (!stage) return;
    Map2D.render(stage, {
      lotId: this.lotId, level: this.level, selected: this.selected, routeKey: this.route2d,
      states: this.states(),
      gates: this.lotId === "A" ? this.opts.gates || {} : {},
      onSelect: (key) => this.select(key, true),
    });
  },

  select(key, notify = false) {
    this.selected = key;
    if (key && LOTS[this.lotId].floors > 1) {
      const lvl = ParkGeo.levelOf(key);
      if (lvl !== this.level) { this.level = lvl; if (this.scene) this.scene.setLevel(lvl, null); this.syncTools(); }
    }
    if (this.scene) this.scene.select(key);
    else this.render2d();
    if (notify) this.opts.onSelect?.(key);
  },

  // Vizaton rrugën deri te vendi; kthen gjatësinë në metra (edhe në 2D).
  navigate(key) {
    this.route2d = key;
    this.select(key);
    const r = this.scene?.navigateTo(key);
    return Math.round(r ? r.length : ParkGeo.routeLength(ParkGeo.route(key)));
  },

  // Dy barrierat e maketës (Parking 1): gates = { in, out } — "open" | "closed"
  setGates(gates) {
    this.opts.gates = gates;
    if (this.scene) this.applyGates();
    else if (this.mode === "2d" && this.host) this.render2d();
  },
  applyGates() {
    if (!this.scene) return;
    const g = (this.lotId === "A" && this.opts.gates) || {};
    this.scene.setBarrier("in", g.in === "open" ? "open" : "closed");
    this.scene.setBarrier("out", g.out === "open" ? "open" : "closed");
  },

  // LCD-ja e maketës në hartë (Parking 1): i njëjti njoftim si në ekranin e
  // vërtetë — tekstet te js/lcd.js. kind: entry | exit | full | denied |
  // unpaid | reserved | scan | paid | new;  n = numri i vendit (kur ka).
  lcd(kind, n, ms = 4000) {
    if (this.lotId !== "A" || !this.host) return;
    const lines = ParkLcd.message(kind, n, this.states());
    if (!lines) return;
    if (this.scene) this.scene.lcdMessage(lines, ms);
    else if (this.mode === "2d") Map2D.lcdMessage(lines, ms);
  },

  destroy() {
    this.token++;
    if (this.scene) { try { this.scene.dispose(); } catch { /* ignorohet */ } this.scene = null; }
    this.host = null;
    this.route2d = null;
  },
});

/* ---------- SSE: përditësimet në kohë reale ---------- */
const Live = (window.Live = {
  es: null, timer: null, barrier: "closed",
  online: false, lost: false, wait: 3000,
  gates: { in: "closed", out: "closed" }, // barriera e hyrjes / e daljes (Parking 1)

  setGates(b) {
    if (!b) return;
    this.barrier = b.status || this.barrier;
    this.gates = b.gates || { in: this.barrier, out: this.barrier };
  },

  connect() {
    this.es = new EventSource("/api/realtime"); // rilidhje automatike nga shfletuesi
    this.es.onopen = () => {
      this.setStatus(true);
      this.wait = 3000;
      if (this.lost) { this.lost = false; this.refreshAnd(true); } // ngjarjet e humbura gjatë shkëputjes
    };
    this.es.onerror = () => {
      this.setStatus(false);
      this.lost = true;
      // Përgjigje me gabim (p.sh. 502 gjatë rideploy-it): shfletuesi heq dorë, prandaj rilidhemi vetë
      if (this.es.readyState !== EventSource.CLOSED) return;
      setTimeout(() => this.connect(), this.wait);
      this.wait = Math.min(30_000, this.wait * 2);
    };
    const on = (name, fn) => this.es.addEventListener(name, (e) => { let d = null; try { d = JSON.parse(e.data); } catch { /* bosh */ } fn(d || {}); });

    on("spot_update", (d) => {
      Data.state.spots[d.key] = { status: d.status, cm: d.cm, verified: !!d.verified };
      // Vendi im u lirua nga sensori (ose u zu pas skanimit) → rifresko "parkimin tim"
      if (API.identity() && (Data.isMine(d.key) || Data.mine.pending?.key === d.key || Data.myReservation(d.key))) this.refreshAnd(true);
      else this.push("spot");
    });
    on("waitlist", () => { if (API.store.visitor?.token || document.querySelector("[data-waitlist]")) Waitlist.poke(); });
    on("stats", (d) => { Data.stats = d; this.push("stats"); });
    on("reservation", (d) => {
      // Maketa: LCD-ja në hartë njofton njësoj si ajo e vërteta
      if (String(d.key || "").startsWith("A-")) {
        const n = ParkGeo.numOf(d.key);
        if (d.action === "created") Viewer.lcd("new", n, 3000);
        if (d.action === "paid" && Data.state.spots[d.key]?.status === "occupied") Viewer.lcd("paid", n, 3000);
      }
      this.refreshAnd(true);
    });
    on("qr_scan", (d) => {
      if (String(d.key || "").startsWith("A-") && d.state === "parked") Viewer.lcd("scan", ParkGeo.numOf(d.key), 3000);
      this.refreshAnd(true);
    });
    on("gate_event", (d) => {
      // details: "A-P3" · "A-P3 · faturë e papaguar" · "A-P3 · vend i rezervuar — skanim i refuzuar"
      const details = String(d.details || "");
      const spotKey = /^[A-D]-P\d+/.test(details) ? details.split(" ")[0] : "";
      const n = spotKey ? ParkGeo.numOf(spotKey) : 0;
      const spot = spotKey ? ` (${spotKey})` : "";
      const unpaid = /papaguar/.test(details);
      const reserved = d.reason === "reserved" || /rezervuar/.test(details);
      // [teksti i njoftimit, lloji, njoftimi në LCD, sa zgjat]
      const EV = {
        entry: ["Hyrje në parking", "info", "entry", 4000],
        exit: [`Dalje nga parkingu${spot}`, "info", "exit", 3000],
        full: ["Parkingu 1 është plot — barriera e hyrjes mbetet e mbyllur", "error", "full", 4000],
        denied: reserved
          ? [`Vendi${spot} është i rezervuar — skanimi i QR-kodit u refuzua, shoferi duhet të ndërrojë vend`, "error", "reserved", 6000]
          : unpaid
            ? [`Dalja u refuzua${spot}: fatura e rezervimit s'është paguar — barriera mbetet e mbyllur`, "error", "unpaid", 6000]
            : [`Dalja u refuzua${spot}: QR-kodi i vendit s'është skanuar — barriera mbetet e mbyllur`, "error", "denied", 6000],
      }[d.type];
      if (EV) {
        // Shoferi që sapo skanoi e ka njoftimin e plotë në faqen e vendit — pa toast të dyfishtë
        const onThatSpot = reserved && Router.current?.route === "p" && String(Router.current.sub || "").toUpperCase() === spotKey;
        if (!onThatSpot) UI.toast(EV[0], EV[1], d.type === "denied" ? 6000 : 3800);
        Viewer.lcd(EV[2], n, EV[3]);
      }
      this.push("gate");
    });
    on("barrier_update", (d) => {
      this.setGates(d);
      if (Viewer.lotId === "A") Viewer.setGates(this.gates);
      const which = d.gate === "in" ? "Barriera e hyrjes" : d.gate === "out" ? "Barriera e daljes" : "Barrierat";
      const st = d.gate ? this.gates[d.gate] : d.status;
      UI.toast(`${which}: ${st === "open" ? "u hap" : st === "closed" ? "u mbyll" : "gabim"}`, st === "error" ? "error" : "ok");
      this.push("gate");
    });
  },

  setStatus(on) {
    this.online = on;
    UI.$("liveChip").classList.toggle("on", on);
    UI.$("liveText").textContent = on ? "Live" : "Offline";
  },

  // Rifreskim i buferuar — shmang render-e të shumëfishta për breshëri ngjarjesh.
  push(kind) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => Router.liveUpdate(kind), 160);
  },
  async refreshAnd(mine = false) {
    try { await Promise.all([Data.refreshState(), mine ? Data.refreshMine() : null]); } catch { /* kalon */ }
    this.push("state");
  },
});

/* ---------- Router-i (hash) ---------- */
const Router = (window.Router = {
  current: null, seq: 0, live: null,

  parse() {
    const h = location.hash || "#/";
    // Formati i vjetër i QR-ve të vendeve: "#A-P1"
    const legacy = h.match(/^#([A-Da-d])-(P\d+)$/i);
    if (legacy) return { route: "p", sub: `${legacy[1]}-${legacy[2]}`.toUpperCase(), q: {} };
    const m = h.match(/^#\/([a-z-]*)(?:\/([^?]*))?(?:\?(.*))?$/);
    if (!m) return { route: "home", q: {} };
    const q = Object.fromEntries(new URLSearchParams(m[3] || ""));
    let route = m[1] || "home";
    if (route === "spot") route = "p"; // QR-të e printuara më herët
    return { route, sub: m[2] ? decodeURIComponent(m[2]) : null, q };
  },

  async go() {
    const r = this.parse();
    this.current = r;
    const nav = { p: "qr", r: "reserve" }[r.route] || r.route;
    document.querySelectorAll("#navLinks [data-route]").forEach((a) => a.classList.toggle("on", a.dataset.route === nav));
    Shell.closeMenu();
    await this.render();
    window.scrollTo(0, 0);
  },

  async render() {
    const v = UI.$("view");
    const r = this.current || { route: "home", q: {} };
    const seq = ++this.seq;
    this.live = null;
    Viewer.destroy();
    Display.leave?.();
    document.body.classList.toggle("tv-on", r.route === "display");
    Shell.renderTabs();
    v.className = `view route-${r.route}`;
    try {
      switch (r.route) {
        case "home": await Views.board(v, "home"); break;
        case "map": await Views.board(v, "map"); break;
        case "p": await Views.spot(v, r.sub); break;
        case "find": await Views.find(v, r.q); break;
        case "reserve": await Views.reserve(v, r.q); break;
        case "r": await Views.reservation(v, r.sub); break;
        case "qr": await Views.qr(v); break;
        case "history": await ParkHistory.view(v); break;
        case "display": await Display.view(v); break;
        default: v.innerHTML = `<div class="card card-pad"><h3>404</h3><p class="muted">Faqja nuk u gjet.</p><a class="btn mt" href="#/">Kthehu te ballina</a></div>`;
      }
    } catch (e) {
      if (seq === this.seq) v.innerHTML = `<div class="alert error">Gabim në ngarkim: ${UI.esc(e.message)}</div>`;
    }
  },

  // A është ende aktuale pamja që nisi me këtë numër? (mbron nga render-e të vjetra)
  stale(seq) { return seq !== this.seq; },

  // Ngjarje live: pamjet me formularë/3D përditësohen pjesërisht (pa e
  // rindërtuar faqen); fatura e rezervimit rivizatohet e plotë.
  liveUpdate(kind) {
    if (this.live) { try { this.live(kind); } catch (e) { console.warn(e); } return; }
    if (this.current?.route === "r") this.render();
  },

  rerender() { this.render(); },
});
window.addEventListener("hashchange", () => Router.go());

/* ---------- Korniza: menyja anësore, skedat e parkingjeve ---------- */
const Shell = {
  renderTabs() {
    const el = UI.$("lotTabs");
    const route = Router.current?.route;
    const show = route === "home" || route === "map";
    el.hidden = !show;
    if (!show) return;
    el.innerHTML = Object.values(LOTS).map((lot) => {
      const c = Data.lotCounts(lot.id);
      return `<button type="button" role="tab" class="lot-tab ${lot.id === Views.lot ? "on" : ""}" data-lot="${lot.id}" aria-selected="${lot.id === Views.lot}">
        <b data-short="P${lot.n}">${lot.name}</b><small>${c.unknown === c.total ? "Pa sinjal" : c.free + "/" + c.total}</small></button>`;
    }).join("");
    el.querySelectorAll("[data-lot]").forEach((b) => (b.onclick = () => Views.setLot(b.dataset.lot)));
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
    UI.$("navLinks").addEventListener("click", (e) => { if (e.target.closest("a")) this.closeMenu(); });
    UI.$("accountCard").onclick = () => { this.closeMenu(); Account.open(); };
  },
};

/* ---------- Pamjet publike ---------- */
const Views = (window.Views = {
  lot: localStorage.getItem("pi_lot") || "",
  sel: null,          // vendi i zgjedhur në hartë
  routeInfo: null,    // { key, meters } — rruga e vizatuar së fundi
  autoRoute: null,    // vendi për të cilin harta duhet ta vizatojë rrugën sapo të hapet
  extras: { barrier: null, events: [] },
  chat: [],

  setLot(id) {
    if (!LOTS[id] || id === this.lot) return;
    this.lot = id;
    localStorage.setItem("pi_lot", id);
    this.sel = null; this.routeInfo = null;
    return Router.render();
  },

  /* ===== Ballina / Harta 3D ===== */
  async board(v, mode) {
    const seq = Router.seq;
    try { await Promise.all([Data.refreshState(), Data.refreshStats(), Data.refreshMine()]); } catch { /* shfaqet çfarë ka */ }
    if (mode === "home") {
      try {
        const [b, ev] = await Promise.all([API.barrier(), API.gateEvents({ limit: 6 })]);
        this.extras = { barrier: b, events: ev.data || [] };
        Live.setGates(b);
      } catch { /* opsionale */ }
    } else {
      try { Live.setGates(await API.barrier()); } catch { /* opsionale */ }
    }
    if (Router.stale(seq)) return;
    if (!LOTS[this.lot]) {
      // Hera e parë: Parking 1 kur maketa është e lidhur, përndryshe Parking 2
      const aLive = Object.entries(Data.state.spots).some(([k, s]) => k.startsWith("A-") && s.status !== "unknown");
      this.lot = aLive ? "A" : "B";
    }
    if (this.sel && !this.sel.startsWith(this.lot + "-")) this.sel = null;
    Shell.renderTabs();

    v.innerHTML = `
      ${mode === "home" ? `<section class="welcome">
          <div class="eyebrow" id="availability"></div>
          <h1>Ku do të parkosh?</h1>
          <p class="welcome-sub">Shiko vendet e lira në kohë reale dhe rezervo vetëm me targën e veturës.</p>
          <div class="quick"><button class="btn" id="quickPark">Gjej vendin më të afërt <span>→</span></button>
          <a href="#/reserve">Rezervo</a></div>
          <div class="welcome-live" id="heroLive"></div>
        </section>
        <div class="lot-heading"><h2>Parkingjet</h2><span>P2 · P3 · P4 virtuale</span></div>
        <section class="lot-cards" id="lotCards"></section>` : `
        <div class="page-head"><div><h1>Harta e parkingut</h1><p>Gjendja live e çdo vendi — e gjelbër i lirë, e kuqe i zënë. Kliko një vend për rrugën ose për ta rezervuar. Zgjidh pamjen 3D ose 2D.</p></div></div>`}
      ${Waitlist.html(this.lot)}
      <section class="board ${mode}">
        <div class="card" id="viewer"></div>
        <aside class="board-side">
          <div class="card card-pad" id="spotPanel"></div>
          <div class="card card-pad" id="minePanel"></div>
          ${mode === "home" ? `<div class="card card-pad" id="assistPanel"></div>` : `<div class="card card-pad" id="lotStats"></div>`}
        </aside>
      </section>
      ${mode === "home" ? `${Forecast.html(LOTS[this.lot])}<section class="grid-3 mt" id="homeStats"></section>` : ""}`;

    const paint = () => {
      if (mode === "home") { this.paintLotCards(); this.paintHomeStats(); }
      else UI.$("lotStats").innerHTML = this.lotStatsHtml(this.lot);
      this.paintSpotPanel();
      this.paintMinePanel();
      Waitlist.changed();
    };
    Waitlist.paint();
    paint();
    if (mode === "home") {
      this.paintAssistant();
      Forecast.mount(this.lot, seq);
      UI.$("quickPark").onclick = () => {
        const key = this.pickNearest(false);
        if (key) this.showOnMap(key);
      };
    }

    Router.live = (kind) => {
      Shell.renderTabs();
      Viewer.refresh();
      if (kind === "gate" && mode === "home") {
        Promise.all([API.barrier(), API.gateEvents({ limit: 6 })])
          .then(([b, ev]) => { this.extras = { barrier: b, events: ev.data || [] }; Live.setGates(b); if (UI.$("homeStats")) this.paintHomeStats(); })
          .catch(() => {});
      }
      paint();
    };

    await Viewer.mount(UI.$("viewer"), this.lot, {
      selected: this.sel,
      level: this.sel ? ParkGeo.levelOf(this.sel) : 0,
      gates: Live.gates,
      onSelect: (key) => { this.sel = key; this.routeInfo = null; this.paintSpotPanel(); },
      onPark: (key) => this.parkHere(key),
      actions: () => [...(UI.$("spotPanel")?.querySelectorAll("[data-act]") || [])].filter((b) => b.dataset.act !== "route")
        .map((b) => ({ id: b.dataset.act, label: b.textContent.trim(), primary: b.classList.contains("btn-primary") })),
      onAction: (id) => { const b = UI.$("spotPanel")?.querySelector(`[data-act="${id}"]`); b?.click(); return !!b; },
      onReady: () => {
        // «Shih në hartë» nga një faqe tjetër → vizato menjëherë rrugën deri te vendi
        const k = this.autoRoute;
        this.autoRoute = null;
        if (!k || k !== this.sel) return;
        setTimeout(() => {
          if (Router.stale(seq) || !Viewer.host) return;
          this.routeInfo = { key: k, meters: Viewer.navigate(k) };
          this.paintSpotPanel();
        }, 350);
      },
    });
  },

  paintLotCards() {
    const el = UI.$("lotCards");
    if (!el) return;
    const count = Data.lotCounts(this.lot);
    UI.$("availability").textContent = LOTS[this.lot].name + " · " + LOTS[this.lot].title;
    const silent = count.unknown === count.total;
    UI.$("heroLive").innerHTML = silent ? `<span>Pa sinjal</span>`
      : `<b>${count.free}</b><span>vende të lira nga ${count.total}</span><i><u style="width:${(count.free / count.total) * 100}%"></u></i>`;
    UI.$("quickPark").disabled = !count.free;
    el.innerHTML = Object.values(LOTS).map((lot) => {
      const c = Data.lotCounts(lot.id);
      const known = c.total - c.unknown;
      const pct = known ? Math.round(((c.occupied + c.reserved) / known) * 100) : 0;
      const offline = lot.id === "A" && c.unknown === c.total;
      return `<button type="button" class="card lot-card ${lot.id === this.lot ? "on" : ""}" data-lot="${lot.id}">
        <img class="lot-photo" src="assets/home-lot-${lot.n}.jpg" alt="">
        <span class="lc-main"><b>${lot.name}</b><small>${lot.title}</small></span>
        <span class="lc-num">${offline ? "—" : c.free}<small>${offline ? "Pa sinjal" : "/ " + c.total + " të lira"}</small></span>
        <span class="lc-bar"><i style="width:${offline ? 0 : pct}%"></i></span>
        <span class="lc-tag ${lot.online ? "online" : "phys"}">${offline ? "Pa sinjal" : lot.tag}</span>
      </button>`;
    }).join("");
    el.querySelectorAll("[data-lot]").forEach((b) => (b.onclick = async () => {
      await this.setLot(b.dataset.lot);
      requestAnimationFrame(() => UI.$("viewer")?.scrollIntoView({block:"start", behavior:"smooth"}));
    }));
  },

  paintHomeStats() {
    const el = UI.$("homeStats");
    if (!el) return;
    const s = Data.stats || { total: 0, free: 0, occupied: 0, unknown: 0, reserved: 0, occupancy_pct: 0 };
    const { barrier, events } = this.extras;
    const EV = { entry: ["free", "Hyrje"], exit: ["unknown", "Dalje"], denied: ["occupied", "Refuzuar"], full: ["reserved", "Plot"] };
    el.innerHTML = `
      <div class="card card-pad">
        <h3>Zënia e përgjithshme</h3>
        <div class="ring" style="--p:${s.occupancy_pct}"><div><span><b>${s.occupancy_pct}%</b><small>e zënë</small></span></div></div>
        <div class="bars">${Object.values(LOTS).map((lot) => {
          const c = Data.lotCounts(lot.id);
          const known = c.total - c.unknown;
          const pct = known ? Math.round(((c.occupied + c.reserved) / known) * 100) : 0;
          return `<div class="bar-row"><span>${lot.name}</span><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div><b>${pct}%</b></div>`;
        }).join("")}</div>
      </div>
      <div class="card card-pad">
        <h3>Barriera &amp; ngjarjet e fundit <small class="muted">· Parking 1</small></h3>
        ${barrier ? `<div class="row-item"><span class="muted small">Barrierat</span><span class="gate-pair">${[["in", "Hyrja"], ["out", "Dalja"]].map(([g, name]) => {
          const st = Live.gates[g] || "closed";
          return `<span class="badge ${st}">${name}: ${st === "open" ? "hapur" : st === "closed" ? "mbyllur" : "gabim"}</span>`;
        }).join("")}</span></div>` : ""}
        <div class="list-rows">
          ${events.length ? events.map((e) => {
            // "A-P3 · vend i rezervuar — skanim i refuzuar" → vendi + shënimi
            const [where, ...rest] = String(e.details || "").split(" · ");
            const refusedScan = e.type === "denied" && /rezervuar/.test(e.details || "");
            const ev = refusedScan ? ["reserved", "Vend i rezervuar"] : EV[e.type] || ["unknown", e.type];
            return `
            <div class="row-item"><span><span class="badge ${ev[0]}">${UI.esc(ev[1])}</span>
              ${where ? `<span class="mono small">${UI.esc(where)}</span>` : ""}${rest.length ? ` <span class="muted small">${UI.esc(refusedScan ? "skanim i refuzuar" : rest.join(" · "))}</span>` : ""}${e.plate ? ` <span class="mono small">${UI.esc(e.plate)}</span>` : ""}</span>
              <span class="muted small">${UI.fmtDt(e.created_at)}</span></div>`;
          }).join("")
          : `<p class="muted small" style="padding:10px 0">Ende pa ngjarje hyrje/dalje.</p>`}
        </div>
        <p class="hint mt">Rregulli i maketës: barriera e daljes hapet vetëm për veturat që e kanë skanuar QR-kodin e vendit. Vendin e rezervuar e verifikon vetëm rezervuesi — të tjerët njoftohen të ndërrojnë vend.</p>
      </div>
      <div class="card card-pad">
        <h3>Qëndrimet e fundit</h3>
        <div class="list-rows">
          ${Data.state.sessions.slice(0, 6).map((ss) => `
            <div class="row-item"><span><b>${UI.esc(ss.key)}</b> <span class="muted small">${UI.esc(ss.name || "Vizitor")}</span>
              ${ss.key.startsWith("A-") && !ss.end ? `<span class="badge ${ss.verified ? "free" : "reserved"}">${ss.verified ? "QR ✓" : "pa QR"}</span>` : ""}</span>
              <span class="muted small">${UI.fmtDur((ss.end || Date.now()) - ss.start)}${ss.end ? "" : " ●"}</span></div>`).join("")
            || `<p class="muted small" style="padding:10px 0">Ende pa qëndrime.</p>`}
        </div>
      </div>`;
  },

  lotStatsHtml(lotId) {
    const c = Data.lotCounts(lotId);
    const known = c.total - c.unknown;
    const pct = known ? Math.round(((c.occupied + c.reserved) / known) * 100) : 0;
    return `
      <h3>Zënia · ${LOTS[lotId].name}</h3>
      <div class="ring" style="--p:${pct}"><div><span><b>${pct}%</b><small>e zënë</small></span></div></div>
      <div class="list-rows">
        <div class="row-item"><span>Gjithsej</span><b>${c.total}</b></div>
        <div class="row-item"><span>Të lira</span><b style="color:var(--success)">${c.free}</b></div>
        <div class="row-item"><span>Të zëna</span><b style="color:var(--danger)">${c.occupied}</b></div>
        <div class="row-item"><span>Rezervuar</span><b style="color:var(--warning)">${c.reserved}</b></div>
        <div class="row-item"><span>Pa sinjal</span><b style="color:var(--offline)">${c.unknown}</b></div>
      </div>`;
  },

  /* ----- Paneli "Vendi i zgjedhur" ----- */
  paintSpotPanel() {
    const el = UI.$("spotPanel");
    if (!el) return;
    const key = this.sel;
    const lot = LOTS[this.lot];
    if (!key) {
      const c = Data.lotCounts(this.lot);
      el.innerHTML = `
        <h3>Vendi i zgjedhur</h3>
        <p class="muted small">Kliko një vend në hartë — e sheh gjendjen, rrugën deri aty dhe e rezervon me një prekje.</p>
        <div class="mini-stats">
          <span class="free"><b>${c.free}</b>të lira</span><span class="occupied"><b>${c.occupied}</b>të zëna</span>
          <span class="reserved"><b>${c.reserved}</b>rezervuar</span>
        </div>
        <button class="btn btn-primary btn-block mt" id="spBest">Gjej vendin e lirë më të afërt</button>
        ${lot.online ? "" : `<p class="hint mt">Parking 1 është maketa fizike: gjendjen e lexojnë sensorët e Arduino-s, çdo vend ka QR-kodin e vet dhe LCD-ja tregon vendet e lira.</p>`}`;
      UI.$("spBest").onclick = () => this.pickNearest();
      return;
    }
    const st = Data.displayStatus(key);
    const sp = Data.state.spots[key] || {};
    const res = Data.reservationOf(key);
    const mine = Data.isMine(key);
    const myRes = Data.myReservation(key);
    const route = this.routeInfo?.key === key ? this.routeInfo : null;
    const physical = lot.id === "A";
    const canCancel = myRes && !mine && (API.store.visitor || API.reservationTokenOf(key));
    const due = Data.myDue(key);                         // fatura ime e papaguar për këtë vend
    const paidRes = !due && myRes && myRes.amount_cents > 0 ? myRes : null;
    // Maketa: vendin e mban rezervimi i dikujt tjetër (edhe kur dikush ka parkuar aty)
    const othersRes = physical && !!res && !myRes && !mine && !API.reservationTokenOf(key);

    el.innerHTML = `
      <div class="sp-head"><div><small class="muted">Vendi i zgjedhur</small><h2 class="mono">${UI.esc(key)}</h2></div>
        ${mine ? `<span class="badge mine">Vetura ime</span>` : UI.badge(st)}</div>
      <div class="list-rows">
        <div class="row-item"><span>Parkingu</span><b>${lot.name} · ${lot.title}</b></div>
        <div class="row-item"><span>Kati</span><b>${ParkGeo.floorLabel(key)}</b></div>
        ${physical && sp.cm != null ? `<div class="row-item"><span>Sensori</span><b>${sp.cm.toFixed(1)} cm</b></div>` : ""}
        ${physical && st === "occupied" ? `<div class="row-item"><span>QR-kodi i vendit</span>
          <span class="badge ${sp.verified ? "free" : "reserved"}">${sp.verified ? "✓ i njohur" : "pa skanim"}</span></div>` : ""}
        ${res ? `<div class="row-item"><span>${myRes ? "Rezervimi im" : "Rezervuar"}</span><b>${res.end ? "deri " + UI.hm(res.end) : "pa orar daljeje"}</b></div>` : ""}
        ${due ? `<div class="row-item"><span>Fatura <span class="mono small">${UI.esc(due.invoice_no || "")}</span></span>
          <span class="row-btns"><b>${UI.owed(due)}</b><span class="badge reserved">Paguhet në dalje</span></span></div>
          ${due.running ? `<div class="row-item"><span>Koha e pagesës</span><b>${UI.clock(due)}</b></div>` : ""}` : ""}
        ${paidRes ? `<div class="row-item"><span>Fatura <span class="mono small">${UI.esc(paidRes.invoice_no || "")}</span></span>
          <span class="row-btns"><b>${UI.money(paidRes.amount_cents)}</b><span class="badge free">E paguar</span></span></div>` : ""}
        ${route ? `<div class="row-item"><span>Rruga nga hyrja</span><b>≈ ${route.meters} m</b></div>` : ""}
      </div>
      ${due ? `<p class="hint mt">${physical ? "Paguaj faturën para se të dalësh — pastaj barriera e daljes hapet." : "Paguan në fund, kur të shtypësh «Po largohem». Pa pagesë rampa e daljes nuk hapet."}</p>` : ""}
      ${physical && st === "occupied" && !sp.verified && !due ? `<p class="hint mt">${
        othersRes ? "Në këtë vend të rezervuar ka parkuar një veturë pa rezervim — skanimi i QR-kodit i refuzohet dhe shoferi njoftohet të ndërrojë vend."
        : myRes ? "Te vendi yt i rezervuar ka një veturë. Nëse je ti, skano QR-kodin e vendit që të verifikohesh."
        : "Shoferi s'e ka skanuar ende QR-kodin — barriera e daljes nuk do të hapet për të."}</p>` : ""}
      ${physical && st === "unknown" ? `<p class="hint mt">Arduino s'është i lidhur — gjendja e këtij vendi nuk dihet.</p>` : ""}
      ${myRes && physical && st === "reserved" && !due ? `<p class="hint mt">Vendi shfaqet me «R» në LCD. Parko aty dhe skano QR-kodin e vendit — vetëm ti mund ta verifikosh.</p>` : ""}
      ${othersRes && st === "reserved" ? `<p class="hint mt">Ky vend është i rezervuar: kush parkon këtu pa rezervim nuk verifikohet dot dhe njoftohet të ndërrojë vend. Zgjidh një vend të lirë.</p>` : ""}
      <div class="sp-actions">
        ${due && physical && mine ? `<button class="btn btn-primary" data-act="pay">Paguaj faturën ${UI.owed(due)}</button>` : ""}
        ${mine ? `<a class="btn btn-primary" href="#/find?key=${encodeURIComponent(key)}">Më ço te vetura</a>
                  ${lot.online ? `<button class="btn btn-danger" data-act="leave">Po largohem</button>` : ""}` : ""}
        ${!mine && st === "free" ? `<button class="btn btn-primary" data-act="reserve">Rezervo</button>` : ""}
        ${!mine && lot.online && (st === "free" || (myRes && st === "reserved")) ? `<button class="btn${st === "free" ? "" : " btn-primary"}" data-act="park">Parko këtu</button>` : ""}
        ${!mine && physical && st !== "unknown" && !sp.verified && !othersRes ? `<a class="btn${st === "occupied" ? " btn-primary" : ""}" href="#/p/${encodeURIComponent(key)}">Parkova këtu (QR)</a>` : ""}
        ${canCancel ? `<button class="btn btn-danger" data-act="cancel">${due?.running ? "Paguaj dhe anulo" : "Anulo rezervimin"}</button>` : ""}
        <button class="btn btn-ghost" data-act="route">Trego rrugën</button>
      </div>`;

    el.querySelectorAll("[data-act]").forEach((b) => (b.onclick = async () => {
      const act = b.dataset.act;
      if (act === "route") { this.routeInfo = { key, meters: Viewer.navigate(key) }; this.paintSpotPanel(); return; }
      if (act === "reserve") { Flow.reserve(key); return; }
      if (act === "pay") { Flow.payFor(key); return; }
      b.disabled = true;
      try {
        if (act === "park") await this.parkHere(key, { ask: true });
        if (act === "leave" && await Flow.leave(key)) { UI.toast(`U largove nga ${key}`, "ok"); await Live.refreshAnd(true); }
        if (act === "cancel" && await Flow.cancel(key)) { UI.toast("Rezervimi u anulua", "ok"); await Live.refreshAnd(true); }
      } catch (e) { if (e?.message) UI.toast(e.message, "error"); }
      b.disabled = false;
    }));
  },

  // "Parko këtu" në parkingjet online = e njëjta gjë si skanimi i QR-së së vendit.
  // Shoferi i njohur konfirmon me një prekje; i panjohuri shkruan vetëm targën.
  // ask = false (vozitja 3D): shoferi i njohur parkohet menjëherë.
  // Te maketa (Parking 1) vendi zihet nga sensori dhe verifikohet me QR-kodin
  // e vendit → hapet e njëjta faqe që hap QR-ja e ngjitur te vendi.
  async parkHere(key, { ask = false } = {}) {
    if (!UI.lotOf(key)?.online) { location.hash = `#/p/${encodeURIComponent(key)}`; return null; }
    if (ask || !API.identity()) return Flow.park(key);
    return this.doPark(key);
  },

  // Hap hartën e parkingut me vendin të zgjedhur dhe rrugën e vizatuar.
  showOnMap(key) {
    const lot = UI.lotOf(key);
    if (!lot) return;
    this.lot = lot.id;
    localStorage.setItem("pi_lot", lot.id);
    this.sel = key;
    this.routeInfo = null;
    this.autoRoute = key;
    if (Router.current?.route === "map") Router.render(); else location.hash = "#/map";
  },

  async doPark(key, plate) {
    let r;
    try { r = await API.qrScan(key, plate); }
    catch (e) {
      // Vetura është ende te një vend i papaguar: paguhet ai, pastaj parkimi vazhdon
      if (e.code !== "session_unpaid" || !await Flow.leave(e.data.key)) throw e;
      r = await API.qrScan(key, plate);
    }
    UI.toast(`Vetura ${r.plate} u parkua te ${r.key}${r.moved_from?.length ? ` (u lirua ${r.moved_from.join(", ")})` : ""}`, "ok");
    await Promise.all([Data.refreshState(), Data.refreshMine()]).catch(() => {});
    this.sel = key;
    Router.liveUpdate("state");
    return r;
  },

  pickNearest(navigate = true) {
    const lot = LOTS[this.lot];
    let best = null, bestLen = Infinity;
    for (let n = 1; n <= ParkGeo.total(lot); n++) {
      const key = `${lot.id}-P${n}`;
      if (Data.displayStatus(key) !== "free") continue;
      const len = ParkGeo.routeLength(ParkGeo.route(key));
      if (len < bestLen) { bestLen = len; best = key; }
    }
    if (!best) { UI.toast(`${lot.name} s'ka vende të lira për momentin`, "error"); return null; }
    if (!navigate) return best;
    this.sel = best;
    this.routeInfo = { key: best, meters: Viewer.navigate(best) };
    this.paintSpotPanel();
    return best;
  },

  /* ----- Paneli "Parkimi im" ----- */
  paintMinePanel() {
    const el = UI.$("minePanel");
    if (!el) return;
    const me = API.identity();
    if (!me) {
      // Mos e prish fushën gjatë shkrimit
      if (el.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
      el.innerHTML = `
        <h3>Parkimi im</h3>
        <p class="muted small">Shkruaj targën e veturës — të tregojmë ku e ke parkuar dhe rezervimet e tua. Pa regjistrim.</p>
        <form class="quick-plate" id="mineForm" novalidate>
          <input id="minePlate" class="plate-input" maxlength="15" autocapitalize="characters" autocomplete="off" placeholder="p.sh. 01-234-AB" aria-label="Targa e veturës">
          <button class="btn btn-primary" type="submit">Vazhdo</button>
        </form>`;
      UI.$("mineForm").onsubmit = async (e) => {
        e.preventDefault();
        const plate = UI.normPlate(UI.$("minePlate").value);
        if (!UI.validPlate(plate)) { UI.toast("Shkruaj targën e veturës (p.sh. 01-234-AB)", "error"); return; }
        UI.$("minePlate").blur();
        await Account.remember({ plate });
      };
      return;
    }
    const { parking, pending, reservations } = Data.mine;
    const waiting = reservations.filter((r) => r.status === "reserved");
    el.innerHTML = `
      <h3>Parkimi im <small class="muted mono">· ${UI.esc(me.plate)}</small></h3>
      <div class="list-rows">
        ${parking.map((p) => {
          const due = !UI.lotOf(p.key)?.online && Data.myDue(p.key);   // maketa: pagesa hap barrierën; online paguhet te «Po largohem»
          return `
          <div class="row-item"><span><b class="mono">${UI.esc(p.key)}</b> <span class="muted small">${UI.lotOf(p.key)?.name || ""} · ${Data.myRunning(p.key) ? `${UI.clock(Data.myRunning(p.key))} · ${UI.owed(Data.myRunning(p.key))}` : `${UI.fmtDur(Date.now() - p.started_at)}${p.fee?.cents > 0 ? " · " + UI.money(p.fee.cents) : ""}`}</span>
              ${due ? `<span class="badge reserved">paguhet në dalje</span>` : ""}</span>
            <span class="row-btns">${reservations.filter((r) => r.key === p.key).map((r) => Notify.btn(r)).join("")}${due ? `<button class="btn btn-sm btn-primary" data-pay="${UI.esc(p.key)}">Paguaj ${UI.owed(due)}</button>` : ""}
              <a class="btn btn-sm${due ? "" : " btn-primary"}" href="#/find?key=${encodeURIComponent(p.key)}">Gjej</a></span></div>`;
        }).join("")}
        ${pending ? `<div class="row-item"><span><b class="mono">${UI.esc(pending.key)}</b> <span class="muted small">QR i skanuar — në pritje të sensorit</span></span></div>` : ""}
        ${waiting.map((r) => {
          const due = r.paid === false && r.amount_cents > 0;
          return `
          <div class="row-item"><span><b class="mono">${UI.esc(r.key)}</b> <span class="muted small">rezervuar · ${r.running ? `${UI.clock(r)} · ${UI.owed(r)}` : UI.fmtDt(r.starts_at)}</span>
              ${r.amount_cents > 0 ? `<span class="badge ${due ? "reserved" : "free"}">${due ? "paguhet në dalje" : "e paguar"}</span>` : ""}</span>
            <span class="row-btns">
              <a class="btn btn-sm" href="#/find?key=${encodeURIComponent(r.key)}">Rruga</a>
              ${API.store.visitor || API.reservationTokenOf(r.key) ? `<button class="btn btn-sm btn-ghost" data-cancel="${UI.esc(r.key)}">${r.running ? "Paguaj dhe anulo" : "Anulo"}</button>` : ""}</span></div>`;
        }).join("")}
        ${Data.mine.unpaid.map(unpaidRow).join("")}
        ${!parking.length && !pending && !waiting.length && !Data.mine.unpaid.length ? `<p class="muted small" style="padding:6px 0">S'ke veturë të parkuar dhe as rezervim. Zgjidh një vend në hartë.</p>` : ""}
      </div>
      <div class="sp-actions"><a class="btn btn-ghost btn-sm" href="#/reserve">Rezervo</a><a class="btn btn-ghost btn-sm" href="#/qr">QR · Faturat</a>
        <button class="btn btn-ghost btn-sm" id="mineEdit" type="button">Ndrysho veturën</button></div>`;
    UI.$("mineEdit").onclick = () => Account.open();
    el.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => Flow.payFor(b.dataset.pay, b.dataset.start ? +b.dataset.start : undefined)));
    el.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { if (await Flow.cancel(b.dataset.cancel)) { UI.toast("Rezervimi u anulua", "ok"); await Live.refreshAnd(true); } else b.disabled = false; }
      catch (e) { UI.toast(e.message, "error"); b.disabled = false; }
    }));
  },

  /* ----- Asistenti (rregulla të thjeshta, pa AI të jashtme) ----- */
  paintAssistant() {
    const el = UI.$("assistPanel");
    if (!el) return;
    if (!this.chat.length) this.chat = [{ who: "bot", text: "Përshëndetje! Më pyet për vendet e lira, veturën tënde, rezervimin ose QR-kodet." }];
    el.innerHTML = `
      <h3>Asistenti i parkingut</h3>
      <div class="chat" id="chatLog">${this.chat.slice(-6).map((m) => `<p class="${m.who}">${m.text}</p>`).join("")}</div>
      <div class="chips">
        ${["Sa vende të lira ka?", "Vendi më i afërt", "Ku është vetura ime?", "Si funksionon QR-ja?"].map((q) => `<button type="button" class="chip" data-q="${q}">${q}</button>`).join("")}
      </div>
      <form id="chatForm" class="chat-form"><input id="chatIn" maxlength="120" placeholder="Shkruaj pyetjen…" aria-label="Pyetja për asistentin"><button class="btn btn-primary btn-sm" type="submit">Dërgo</button></form>`;
    const ask = (q) => {
      q = q.trim();
      if (!q) return;
      this.chat.push({ who: "me", text: UI.esc(q) }, { who: "bot", text: this.answer(q) });
      this.paintAssistant();
    };
    el.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => ask(b.dataset.q)));
    UI.$("chatForm").onsubmit = (e) => { e.preventDefault(); ask(UI.$("chatIn").value); };
    const log = UI.$("chatLog");
    log.scrollTop = log.scrollHeight;
  },

  answer(q) {
    const t = q.toLowerCase();
    const has = (...w) => w.some((x) => t.includes(x));
    if (has("afërt", "afert", "rekomand", "më të mir", "me te mir")) {
      const best = this.pickNearest();
      return best ? `Vendi i lirë më afër hyrjes është <b>${best}</b> — rruga u vizatua në hartë.` : "S'ka vende të lira në këtë parking për momentin.";
    }
    if (has("vetur", "makin", "kerr", "ku e kam", "ku është", "ku eshte")) {
      if (!API.identity()) return "Shkruaj targën te «Parkimi im» ose te <a href=\"#/find\">Gjej veturën</a> dhe ta tregoj menjëherë vendin — pa regjistrim.";
      const p = Data.mine.parking[0];
      if (p) return `Vetura jote <b>${UI.esc(p.plate)}</b> është te <b>${UI.esc(p.key)}</b> (${UI.lotOf(p.key)?.name}, ${ParkGeo.floorLabel(p.key)}). <a href="#/find?key=${encodeURIComponent(p.key)}">Më ço atje →</a>`;
      return "S'kam të ruajtur asnjë vend për veturën tënde. Kur të parkosh, skano QR-kodin e vendit.";
    }
    if (has("pages", "pagu", "fatur", "çmim", "cmim", "kushton", "tarif", "euro")) {
      return `Çmimi është <b>${UI.money(UI.tariff.rate_cents)}</b> për orë. Koha fillon sapo të rezervosh. Paguan kur largohesh ose kur e anulon; pa pagesë rampa nuk hapet. <a href="#/qr">Faturat e mia →</a>`;
    }
    if (has("rezerv")) return `Kliko një vend të lirë në hartë dhe shtyp «Rezervo» (ose hap <a href="#/reserve">Rezervo</a>). Mjafton targa — pa regjistrim; herën tjetër vetëm konfirmon «Po, rezervo». Koha e pagesës fillon sapo të rezervosh (${UI.money(UI.tariff.rate_cents)}/orë) — pa pagesë rampa nuk hapet.`;
    if (has("qr", "skan", "kod")) return "Te Parking 1 (maketa) çdo vend ka QR-kodin e vet: skanoje kur parkon dhe shtyp «Ruaje» — pa skanim barriera e daljes nuk hapet. Vendin e rezervuar e verifikon vetëm rezervuesi: kujtdo tjetër i del njoftimi «vendi është i rezervuar — ndërro vendin». Te Parking 2–4 QR-ja është vetëm për faturën dhe pagesën online të rezervimit.";
    if (has("barrier", "ramp", "dal", "dil")) return "Në Parking 1 barriera e daljes hapet vetëm për veturat që e kanë skanuar QR-kodin e vendit (LCD: «NDAL! PA QR-KOD»). Për rezervimet, rampa hapet vetëm pasi të paguhet fatura (LCD: «NDAL! PA PAGESË»).";
    if (has("lcd", "ekran")) return "LCD-ja e maketës tregon sa vende ka, sa janë të lira, të zëna dhe të rezervuara, pastaj hartën e 6 vendeve: ▢ i lirë, ■ i zënë me QR, ▣ i zënë pa QR, R i rezervuar. E njëjta LCD shfaqet edhe në hartën 3D/2D të Parking 1.";
    if (has("lir", "vend", "sa ", "zën", "zen", "plot")) {
      return Object.values(LOTS).map((lot) => { const c = Data.lotCounts(lot.id); return `${lot.name}: <b>${c.free}</b>/${c.total} të lira`; }).join("<br>");
    }
    return "Mund të të ndihmoj me: vendet e lira, vendin më të afërt, gjetjen e veturës, rezervimin dhe QR-kodet.";
  },

  /* ===== Faqja e QR-kodit të një vendi: "Parkova këtu" =====
     Hapet kur shoferi skanon QR-kodin e ngjitur te vendi (ose e shkruan kodin).
     Maketa fizike (Parking 1):
       · vend i zakonshëm → «Po, ruaje vendin» e VERIFIKON veturën (pa këtë
         barriera e daljes nuk hapet);
       · vend i REZERVUAR nga dikush tjetër → skanimi refuzohet dhe del
         njoftimi «vendi është i rezervuar — ndërro vendin e parkimit» me
         vendet e lira. Njoftimi shfaqet sapo hapet faqja: skanimi i dërgohet
         serverit menjëherë, i cili njofton edhe LCD-në e maketës. */
  async spot(v, rawKey) {
    const seq = Router.seq;
    const key = String(rawKey || "").trim().toUpperCase();
    let d;
    try { [d] = await Promise.all([API.spot(key), Data.refreshMine(), Data.refreshState()]); }
    catch (e) {
      if (Router.stale(seq)) return;
      v.innerHTML = `
        <div class="card card-pad narrow center">
          <h2>Kodi nuk njihet</h2>
          <p class="muted">${UI.esc(e.status === 404 ? `Vendi "${key}" nuk ekziston. Kontrollo kodin e shkruar në QR.` : e.message)}</p>
          <a class="btn btn-primary mt" href="#/qr">Shkruaj kodin me dorë</a>
        </div>`;
      return;
    }
    if (Router.stale(seq)) return;
    const lot = LOTS[d.sector];
    let result = null; // përgjigjja e skanimit të sapokryer
    let busy = false;  // formulari po dërgohet — mos e rivizato faqen
    let denied = null; // { free, tried } — serveri e refuzoi skanimin: vendi është i rezervuar
    let claim = false; // «E kam rezervuar unë» → formulari i targës së rezervimit
    let note = "";     // mesazh gabimi që mbetet edhe pas rivizatimit

    // Rezervimin aktual të këtij vendi e bëri kjo pajisje (edhe për një veturë tjetër)?
    const reservedHere = () => {
      const r = Data.reservationOf(key);
      return !!r && API.store.myReservations.some((x) => x.key === key && x.start === r.start);
    };
    // Sipas gjendjes live: vendin e maketës e mban rezervimi i dikujt tjetër
    const heldByOther = () =>
      d.has_sensor && !!Data.reservationOf(key) && !Data.myReservation(key) && !Data.isMine(key) &&
      Data.mine.pending?.key !== key && !reservedHere();

    const paint = () => {
      const me = API.identity();
      const st = Data.displayStatus(key);
      const mineRow = Data.mine.parking.find((p) => p.key === key);
      const mine = !!mineRow;
      const pending = Data.mine.pending?.key === key;
      const other = !mine && d.has_sensor && Data.state.spots[key]?.verified;
      const due = Data.myDue(key);
      // Rezervimi mbaroi dhe vendi u lirua → njoftimi i vjetër s'vlen më
      if (denied && !Data.reservationOf(key) && Data.state.spots[key]?.status === "free") denied = null;
      const reservedOther = !mine && !pending && !claim && (heldByOther() || !!denied);

      let body;
      if (mine || pending) {
        body = `
          <div class="alert ok">✓ ${mine ? `Vendi <b>${UI.esc(key)}</b> është ruajtur për veturën <b class="mono">${UI.esc(mineRow.plate || me?.plate || "")}</b>.`
            : `Skanimi u ruajt. Sensori ende s'e ka parë veturën — parko brenda 3 minutash.`}</div>
          ${note ? `<div class="alert error">${UI.esc(note)}</div>` : ""}
          ${result?.moved_from?.length ? `<p class="hint">Vendi i mëparshëm ${UI.esc(result.moved_from.join(", "))} u lirua.</p>` : ""}
          ${d.has_sensor ? `<p class="hint${due ? " due" : ""}">${due
            ? "Kur ta përfundosh parkimin paguaj faturën — pastaj barriera e daljes hapet për ty."
            : mine ? "QR-kodi u verifikua: kur të largohesh, barriera e daljes hapet vetë për ty."
            : "Sapo sensori ta shohë veturën, vendi verifikohet dhe barriera e daljes hapet për ty."}</p>` : ""}
          <div class="sp-actions">
            ${due && d.has_sensor ? `<button class="btn btn-primary" id="spPay">Paguaj faturën ${UI.money(due.amount_cents)}</button>` : ""}
            <a class="btn${due && d.has_sensor ? "" : " btn-primary"}" href="#/find?key=${encodeURIComponent(key)}">Gjej veturën në hartë</a>
            ${mine && !d.has_sensor ? `<button class="btn btn-danger" id="spLeave">Po largohem</button>` : ""}
            <a class="btn btn-ghost" href="#/">Ballina</a>
          </div>`;
      } else if (reservedOther) {
        // Vendet e lira (jo të rezervuara) të të njëjtit parking, më i afërti i pari
        const live = ParkGeo.keys(d.sector).filter((k) => Data.displayStatus(k) === "free");
        const free = (live.length ? live : denied?.free || [])
          .map((k) => ({ k, m: Math.round(ParkGeo.routeLength(ParkGeo.route(k))) }))
          .sort((a, b) => a.m - b.m)
          .slice(0, 12);
        body = `
          <div class="notice-reserved" role="alert">
            <span class="nr-mark" aria-hidden="true">R</span>
            <div>
              <h2>Vendi ${UI.esc(key)} është i rezervuar</h2>
              <p><b>Ndërro vendin e parkimit.</b> Skanimi nuk u pranua: ky vend mbahet për shoferin që e ka rezervuar.</p>
            </div>
          </div>
          ${denied?.tried ? `<div class="alert error">Targa <b class="mono">${UI.esc(denied.tried)}</b> nuk është ajo e rezervimit të këtij vendi.</div>` : ""}
          <h3 class="nr-title">${free.length ? "Vendet e lira tani" : "Për momentin s'ka vend tjetër të lirë"}</h3>
          ${free.length
            ? `<div class="free-spots">${free.map(({ k, m }) => `
                <button type="button" class="free-spot" data-go="${UI.esc(k)}">
                  <b class="mono">${UI.esc(k)}</b><small>≈ ${m} m nga hyrja</small></button>`).join("")}</div>`
            : `<p class="muted small">Prit derisa të lirohet një vend, ose pyet operatorin e parkingut.</p>`}
          <ol class="steps mt">
            <li>Zhvendose veturën te një nga vendet e lira.</li>
            <li>Skano QR-kodin e <b>atij</b> vendi dhe shtyp «Ruaje».</li>
            <li>Vetëm pas kësaj barriera e daljes hapet për ty.</li>
          </ol>
          <div class="sp-actions">
            <button class="btn btn-primary" id="spMap" type="button">Shih vendet në hartë</button>
            <a class="btn btn-ghost" href="#/qr">Shkruaj një kod tjetër</a>
          </div>
          <button type="button" class="link-btn" id="spClaim">E ke rezervuar ti këtë vend? Verifikohu me targën e rezervimit</button>`;
      } else if (other) {
        body = `<div class="alert error">Ky vend është regjistruar tashmë nga një shofer tjetër.</div>
          <a class="btn btn-block" href="#/qr">Provo një kod tjetër</a>`;
      } else if (!d.has_sensor) {
        // Parking 2–4: s'ka QR vendi — QR-ja shërben vetëm për faturën dhe pagesën
        body = `
          <div class="alert info">Te <b>${lot.name}</b> nuk ka QR-kod vendi: QR-ja përdoret vetëm për <b>faturën dhe pagesën online</b> të rezervimit.</div>
          <div class="sp-actions">
            ${st === "free" ? `<a class="btn btn-primary" href="#/reserve?key=${encodeURIComponent(key)}">Rezervo këtë vend</a>` : ""}
            <a class="btn" href="#/find?key=${encodeURIComponent(key)}">Shih vendin në hartë</a>
            <a class="btn btn-ghost" href="#/qr">Faturat e mia</a>
          </div>`;
      } else {
        const myRes = Data.myReservation(key) || (reservedHere() ? Data.reservationOf(key) : null);
        body = `
          ${claim ? `<div class="alert info">Shkruaj targën me të cilën është bërë rezervimi i këtij vendi.</div>` : ""}
          ${!claim && myRes ? `<div class="alert ok">${due
            ? "Ky është vendi yt i rezervuar. Ruaje skanimin tani; fatura paguhet para daljes."
            : "Ky është vendi yt i rezervuar. Ruaje skanimin që të verifikohesh."}</div>` : ""}
          <div id="spAlert">${note ? `<div class="alert error">${UI.esc(note)}</div>` : ""}</div>
          <form id="spForm" novalidate>
            ${Who.html("sp", { ask: claim ? "A është kjo vetura e rezervimit?" : "A je me këtë veturë?" })}
            <button class="btn btn-primary btn-block btn-lg" id="spBtn" type="submit">✓ ${me ? "Po, ruaje vendin" : "Ruaje — parkova këtu"}</button>
          </form>
          <p class="hint mt">Pa e ruajtur këtë skanim, barriera e daljes nuk hapet për veturën tënde.${myRes && !claim && reservedHere() && !Data.myReservation(key) ? " Rezervove për një veturë tjetër? Zgjidh «Veturë tjetër» dhe shkruaj targën e rezervimit." : ""}</p>
          ${claim ? `<button type="button" class="link-btn" id="spBack">← Kthehu te vendet e lira</button>` : ""}`;
      }

      v.innerHTML = `
        <div class="card card-pad narrow spot-landing${reservedOther ? " is-reserved" : ""}">
          <div class="spot-hero">
            <span class="lot-badge k-${lot.kind}">P${lot.n}</span>
            <div><small class="muted">${lot.name} · ${lot.title} · ${ParkGeo.floorLabel(key)}</small>
              <h1 class="mono">${UI.esc(key)}</h1></div>
            <span id="spStatus">${mine ? `<span class="badge mine">Vetura ime</span>` : UI.badge(reservedOther ? "reserved" : st)}</span>
          </div>
          ${body}
        </div>`;

      const spPay = UI.$("spPay");
      if (spPay) spPay.onclick = () => Flow.payFor(key);
      const leave = UI.$("spLeave");
      if (leave) leave.onclick = async () => {
        try { if (await Flow.leave(key)) { UI.toast(`U largove nga ${key}`, "ok"); result = null; await Live.refreshAnd(true); paint(); } }
        catch (e) { UI.toast(e.message, "error"); }
      };
      v.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => this.showOnMap(b.dataset.go)));
      const map = UI.$("spMap");
      if (map) map.onclick = () => this.showOnMap(v.querySelector("[data-go]")?.dataset.go || key);
      const cl = UI.$("spClaim");
      if (cl) cl.onclick = () => { claim = true; note = ""; paint(); UI.$("spPlate")?.focus(); };
      const back = UI.$("spBack");
      if (back) back.onclick = () => { claim = false; note = ""; paint(); };

      const form = UI.$("spForm");
      if (form) {
        Who.bind("sp");
        // Te «E kam rezervuar unë» shoferi i njohur shkruan zakonisht një targë tjetër
        if (claim && me) UI.$("spOther")?.click();
        form.onsubmit = async (e) => {
          e.preventDefault();
          const box = UI.$("spAlert");
          const btn = UI.$("spBtn");
          const fail = (msg) => { busy = false; note = ""; box.innerHTML = `<div class="alert error">${UI.esc(msg)}</div>`; btn.disabled = false; };
          btn.disabled = true;
          busy = true;
          let tried = "";
          try {
            const who = await Who.resolve("sp");
            if (who.error) return fail(who.error);
            tried = who.plate;
            result = await API.qrScan(key, who.plate !== API.identity()?.plate ? who.plate : undefined);
            if (who.note) UI.toast(who.note, "info", 6500);
            UI.toast(result.state === "pending" ? "Skanimi u ruajt — në pritje të sensorit" : `Vendi ${key} u ruajt`, "ok");
            denied = null; claim = false; note = "";
            await Promise.all([Data.refreshMine(), Data.refreshState()]).catch(() => {});
            busy = false;
            paint();
          } catch (err) {
            if (err.code === "spot_reserved") {
              // Vendi është i rezervuar nga dikush tjetër → njoftimi me vendet e lira
              denied = { free: err.data?.free || null, tried: claim ? tried : "" };
              claim = false; note = "";
              await Data.refreshState().catch(() => {});
              busy = false;
              paint();
              window.scrollTo(0, 0);
              return;
            }
            if (err.status === 402) {
              // Rezervimi im pa pagesë: vetura u njoh, por dalja pret pagesën
              await Promise.all([Data.refreshMine(), Data.refreshState()]).catch(() => {});
              busy = false; claim = false;
              note = err.message;
              paint();
              if (API.reservationTokenOf(key)) Flow.payFor(key);
              return;
            }
            fail(err.message);
          }
        };
      }
    };
    paint();

    Router.live = () => {
      if (busy) return;
      // Mos e prish formularin gjatë shkrimit — përditëso vetëm statusin
      if (v.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
        const el = UI.$("spStatus");
        if (el && !Data.isMine(key)) el.innerHTML = UI.badge(Data.displayStatus(key));
        return;
      }
      paint();
    };

    // Vend i rezervuar nga dikush tjetër: hapja e QR-së ËSHTË skanimi — i
    // dërgohet serverit pa pritur butonin. Ai e refuzon (409), njofton LCD-në e
    // maketës dhe adminin, dhe kthen vendet e lira. I njëjti telefon s'e
    // përsërit brenda 20 s (p.sh. kur rifreskohet faqja).
    if (heldByOther()) {
      const mark = `pi_probe_${key}`;
      let recent = false;
      try {
        recent = Date.now() - (+sessionStorage.getItem(mark) || 0) < 20_000;
        if (!recent) sessionStorage.setItem(mark, String(Date.now()));
      } catch { /* pa sessionStorage — vazhdon */ }
      if (!recent) {
        try {
          // Serveri e pranoi → rezervimi qenka i kësaj veture (p.sh. i bërë nga një pajisje tjetër)
          result = await API.qrScan(key);
          await Promise.all([Data.refreshMine(), Data.refreshState()]).catch(() => {});
        } catch (e) {
          if (e.code === "spot_reserved") denied = { free: e.data?.free || null, tried: "" };
          else if (e.status === 402) { note = e.message; await Promise.all([Data.refreshMine(), Data.refreshState()]).catch(() => {}); }
          // 400 (telefon pa targë dhe vendi s'mbahet më) etj. → faqja mbetet siç është
        }
        if (Router.stale(seq)) return;
        if (!busy && !claim) paint();
      }
    }

  },

  /* ===== Gjej veturën — rruga 3D deri te vendi ===== */
  async find(v, q = {}) {
    const seq = Router.seq;
    try { await Promise.all([Data.refreshState(), Data.refreshMine()]); } catch { /* vazhdon */ }
    if (Router.stale(seq)) return;
    const { parking, pending, reservations } = Data.mine;
    const wanted = q.key ? String(q.key).toUpperCase() : null;
    const key = wanted && UI.lotOf(wanted) && ParkGeo.numOf(wanted) <= ParkGeo.total(UI.lotOf(wanted)) ? wanted : parking[0]?.key || null;

    if (!key) {
      const me = API.identity();
      v.innerHTML = `
        <div class="page-head"><div><h1>Gjej veturën</h1><p>Harta të çon nga hyrja deri te vendi ku e ke lënë veturën.</p></div></div>
        <div class="card card-pad narrow">
          ${me ? `
            <h3>S'ke veturë të parkuar</h3>
            <p class="muted small">Për veturën <span class="plate-chip">${UI.esc(me.plate)}</span> nuk kemi vend të ruajtur.</p>
            ${pending ? `<div class="alert info mt">QR-ja e vendit <b>${UI.esc(pending.key)}</b> u skanua — në pritje që sensori ta shohë veturën.</div>` : ""}
            ${reservations.length ? `<div class="list-rows mt">${reservations.map((r) => `
              <div class="row-item"><span><b class="mono">${UI.esc(r.key)}</b> <span class="muted small">rezervim</span></span>
              <a class="btn btn-sm btn-primary" href="#/find?key=${encodeURIComponent(r.key)}">Trego rrugën</a></div>`).join("")}</div>` : ""}
            <p class="muted small mt">Kur të parkosh, skano QR-kodin e vendit ose shtyp «Parko këtu» në hartë — pastaj vendi shfaqet këtu.</p>
            <div class="sp-actions"><a class="btn btn-primary" href="#/map">Hap hartën</a><a class="btn" href="#/qr">Shkruaj kodin e vendit</a></div>
            <h3 class="mt">Kërko një targë tjetër</h3>`
          : `
            <h3>Ku e ke veturën?</h3>
            <p class="muted small">Shkruaj targën — ta gjejmë vendin dhe ta tregojmë rrugën. Pa regjistrim.</p>`}
          <form id="findForm" class="quick-plate" novalidate>
            <input id="findPlate" class="plate-input${me ? "" : " big"}" maxlength="15" autocapitalize="characters" autocomplete="off" placeholder="p.sh. 01-234-AB" value="${UI.esc(q.plate || "")}" aria-label="Targa">
            <button class="btn btn-primary" type="submit">Gjej</button>
          </form>
          <div id="findResult" class="mt"></div>
        </div>`;

      let busy = false;
      const doFind = async () => {
        const p = UI.normPlate(UI.$("findPlate").value);
        const out = UI.$("findResult");
        if (!UI.validPlate(p)) { out.innerHTML = `<div class="alert error">Shkruaj një targë të vlefshme (p.sh. 01-234-AB).</div>`; return; }
        busy = true;
        try {
          // Shoferi i ri: pajisja e mban mend targën dhe e njeh herën tjetër
          if (!API.identity()) {
            await Account.remember({ plate: p });
            await Data.refreshMine();
            if (Data.mine.parking.length) { busy = false; Router.render(); return; }
          }
          const r = await API.qrFind(p);
          out.innerHTML = `<div class="alert ok">Vetura <b class="mono">${UI.esc(p)}</b> u regjistrua së fundi te <b>${UI.esc(r.spot_key)}</b> (${UI.fmtDt(r.scanned_at)}).</div>
            <a class="btn btn-primary btn-block" href="#/find?key=${encodeURIComponent(r.spot_key)}">Më ço te vendi</a>`;
        } catch (e) {
          out.innerHTML = `<div class="alert error">${UI.esc(e.status === 404 ? `Për targën ${p} s'kemi asnjë vend të ruajtur. Kur të parkosh, skano QR-kodin e vendit.` : e.message)}</div>`;
        }
        busy = false;
      };
      UI.$("findForm").onsubmit = (e) => { e.preventDefault(); doFind(); };
      if (q.plate) doFind();
      Router.live = () => {
        if (busy) return;
        if (Data.mine.parking.length) { Router.render(); return; }
        // Shoferi u njoh/ndryshoi ndërkohë → ndërto faqen nga e para (jo gjatë shkrimit)
        if (!!API.identity() !== !!me && document.activeElement?.id !== "findPlate" && !UI.$("findResult")?.innerHTML) Router.render();
      };
      return;
    }

    const lot = UI.lotOf(key);
    const steps = ParkGeo.directions(key);
    v.innerHTML = `
      <div class="page-head"><div><h1>Gjej veturën</h1><p>Ndiq vijën nga hyrja deri te vendi <b class="mono">${UI.esc(key)}</b>.</p></div>
        ${parking.length > 1 ? `<div class="chips">${parking.map((p) => `<a class="chip ${p.key === key ? "on" : ""}" href="#/find?key=${encodeURIComponent(p.key)}">${UI.esc(p.key)}</a>`).join("")}</div>` : ""}
      </div>
      <section class="board map">
        <div class="card" id="viewer"></div>
        <aside class="board-side">
          <div class="card card-pad" id="findCard"></div>
          <div class="card card-pad">
            <h3>Udhëzimet</h3>
            <ol class="steps">${steps.map((s) => `<li>${UI.esc(s)}</li>`).join("")}</ol>
            <button class="btn btn-primary btn-block mt" id="findGo">▶ Më ço te vetura</button>
          </div>
        </aside>
      </section>`;

    let meters = Math.round(ParkGeo.routeLength(ParkGeo.route(key)));
    const paintCard = () => {
      const el = UI.$("findCard");
      if (!el) return;
      const mine = Data.mine.parking.find((p) => p.key === key);
      const myRes = Data.myReservation(key);
      const st = Data.displayStatus(key);
      el.innerHTML = `
        <div class="sp-head"><div><small class="muted">${mine ? "Vetura jote është te" : myRes ? "Vendi yt i rezervuar" : "Vendi"}</small><h2 class="mono">${UI.esc(key)}</h2></div>
          ${mine ? `<span class="badge mine">Vetura ime</span>` : UI.badge(st)}</div>
        <div class="list-rows">
          <div class="row-item"><span>Parkingu</span><b>${lot.name} · ${lot.title}</b></div>
          <div class="row-item"><span>Kati</span><b>${ParkGeo.floorLabel(key)}</b></div>
          ${mine ? `<div class="row-item"><span>Targa</span><b class="mono">${UI.esc(mine.plate)}</b></div>
                    <div class="row-item"><span>E parkuar prej</span><b>${UI.fmtDur(Date.now() - mine.started_at)}</b></div>` : ""}
          ${Data.myRunning(key) ? `<div class="row-item"><span>Koha e pagesës</span><b>${UI.clock(Data.myRunning(key))} · ${UI.owed(Data.myRunning(key))}</b></div>` : ""}
          <div class="row-item"><span>Rruga nga hyrja</span><b>≈ ${meters} m · ${Math.max(1, Math.round(meters / 75))} min në këmbë</b></div>
        </div>
        ${mine && lot.id === "A" ? `<p class="hint mt${Data.myDue(key) ? " due" : ""}">${Data.myDue(key)
          ? "Kur ta përfundosh parkimin paguaj faturën — pastaj barriera e daljes hapet për ty."
          : "QR-kodi yt u verifikua — barriera e daljes hapet për ty. Vendi lirohet vetë kur vetura largohet (sensori)."}</p>` : ""}
        ${!mine && myRes && lot.id === "A" ? `<p class="hint mt">Vendi shfaqet me «R» në LCD-në e maketës. Parko aty dhe skano QR-kodin e vendit — vetëm ti mund ta verifikosh.</p>` : ""}
        <div class="sp-actions">
          ${mine && lot.online ? `<button class="btn btn-danger" id="findLeave">Po largohem</button>` : ""}
          ${!mine && myRes && lot.online && st !== "occupied" ? `<button class="btn btn-primary" id="findPark">Mbërrita — parko këtu</button>` : ""}
          <a class="btn btn-ghost" href="#/map">Harta e plotë</a>
        </div>`;
      const leave = UI.$("findLeave");
      if (leave) leave.onclick = async () => {
        leave.disabled = true;
        try {
          if (await Flow.leave(key)) { UI.toast(`U largove nga ${key} — rrugë të mbarë!`, "ok"); await Data.refreshMine(); location.hash = "#/"; }
          else leave.disabled = false;
        }
        catch (e) { UI.toast(e.message, "error"); leave.disabled = false; }
      };
      const park = UI.$("findPark");
      if (park) park.onclick = async () => {
        park.disabled = true;
        try { await this.doPark(key); paintCard(); }
        catch (e) { if (e.message) UI.toast(e.message, "error"); park.disabled = false; }
      };
    };
    paintCard();

    const go = () => { meters = Viewer.navigate(key); paintCard(); };
    UI.$("findGo").onclick = go;
    Router.live = () => { Viewer.refresh(); paintCard(); };

    await Viewer.mount(UI.$("viewer"), lot.id, {
      selected: key, level: ParkGeo.levelOf(key), drive: false, gates: Live.gates,
      onReady: () => setTimeout(() => { if (!Router.stale(seq)) go(); }, 350),
    });
  },

  /* ===== Rezervo ===== */
  async reserve(v, q = {}) {
    const seq = Router.seq;
    try { await Promise.all([Data.refreshState(), Data.refreshMine()]); } catch { /* vazhdon */ }
    if (Router.stale(seq)) return;
    const idSig = () => JSON.stringify(API.identity());
    const shown = idSig();
    const preKey = String(q.key || "").toUpperCase();

    // Vendet e lira të TË GJITHA parkingjeve (edhe 6 vendet e maketës fizike)
    const options = (selected) => Object.values(LOTS).map((lot) => {
      const free = [];
      for (let n = 1; n <= ParkGeo.total(lot); n++) {
        const key = `${lot.id}-P${n}`;
        if (Data.displayStatus(key) === "free") free.push(key);
      }
      if (!free.length) return "";
      return `<optgroup label="${lot.name} — ${lot.title} (${free.length} të lira)">${free.map((key) =>
        `<option value="${key}" ${key === selected ? "selected" : ""}>${key}${lot.floors > 1 ? " · " + ParkGeo.floorLabel(key) : ""}</option>`).join("")}</optgroup>`;
    }).join("");

    v.innerHTML = `
      <div class="page-head"><div><h1>Rezervo parking</h1>
        <p>Zgjidh vendin dhe konfirmo — pa regjistrim. Mjafton targa e veturës.</p></div></div>
      ${Waitlist.html()}
      <div class="grid-2">
        <div class="card card-pad">
          <h3>Rezervim i shpejtë</h3>
          ${Flow.reserveFormHtml("res", { options: options(preKey) })}
          <a class="btn btn-ghost btn-sm btn-block mt" href="#/map">Ose zgjidh vendin në hartë →</a>
        </div>
        <div>
          <div class="card card-pad" id="resMine"></div>
          <div class="card card-pad mt">
            <h3>Si funksionon?</h3>
            <ol class="steps">
              <li>Zgjidh vendin dhe shtyp «Rezervo». Vendi mbahet për ty dhe fillon koha e pagesës.</li>
              <li>Kur të mbërrish te Parking 2–4 shtyp «Parko këtu». Hyn pa paguar.</li>
              <li>Kur ta përfundosh parkimin shtyp «Po largohem». <b>Paguan aty dhe del.</b> Pa pagesë vendi nuk lirohet dhe rampa e daljes nuk hapet.</li>
              <li>Parking 1 (maketa): vendi shfaqet me «R» në LCD; parko aty dhe skano QR-kodin e vendit. Kushdo tjetër që parkon aty merr njoftimin «ndërro vendin».</li>
            </ol>
          </div>
        </div>
      </div>`;

    const paintMine = () => {
      const el = UI.$("resMine");
      if (!el) return;
      const list = Data.mine.reservations, unpaid = Data.mine.unpaid;
      el.innerHTML = `
        <h3>Rezervimet e mia</h3>
        <div class="list-rows">
          ${list.length ? list.map((r) => {
            const tk = API.reservationTokenOf(r.key);
            const due = r.paid === false && r.amount_cents > 0;
            return `<div class="row-item"><span><b class="mono">${UI.esc(r.key)}</b> <span class="muted small">${UI.fmtDt(r.starts_at)}${r.until ? " – " + UI.hm(r.until) : " · pa orar"} · <span class="mono">${UI.esc(r.plate || "")}</span></span>
                ${r.amount_cents > 0 ? `<span class="muted small">· ${r.running ? UI.clock(r) + " · " : ""}${UI.owed(r)}</span> <span class="badge ${due ? "reserved" : "free"}">${due ? "paguhet në dalje" : "e paguar"}</span>` : ""}</span>
              <span class="row-btns">${UI.badge(r.status === "active" ? "occupied" : "reserved")}
                ${Notify.btn(r)}
                ${due && tk && r.status === "active" && !UI.lotOf(r.key)?.online ? `<button class="btn btn-sm btn-primary" data-pay="${UI.esc(r.key)}">Paguaj</button>` : ""}
                <a class="btn btn-sm" href="#/find?key=${encodeURIComponent(r.key)}">Rruga</a>
                ${tk ? `<a class="btn btn-sm" href="#/r/${encodeURIComponent(tk)}">Fatura</a>` : ""}
                ${r.status === "reserved" && (tk || API.store.visitor) ? `<button class="btn btn-sm btn-ghost" data-cancel="${UI.esc(r.key)}">${r.running ? "Paguaj dhe anulo" : "Anulo"}</button>` : ""}</span></div>`;
          }).join("") : unpaid.length ? "" : `<p class="muted small" style="padding:8px 0">Rezervimet e tua shfaqen këtu.</p>`}
          ${unpaid.map(unpaidRow).join("")}
        </div>
        ${API.identity() ? `<div class="mt">${Notify.pushBtn()}</div>` : ""}`;
      el.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => Flow.payFor(b.dataset.pay, b.dataset.start ? +b.dataset.start : undefined)));
      el.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try { if (await Flow.cancel(b.dataset.cancel)) { UI.toast("Rezervimi u anulua", "ok"); await Live.refreshAnd(true); } else b.disabled = false; }
        catch (e) { UI.toast(e.message, "error"); b.disabled = false; }
      }));
    };
    paintMine();
    Waitlist.paint();
    Waitlist.changed();

    let busy = false;
    Flow.bindReserveForm("res", {
      onBusy: (b) => { busy = b; },
      onDone: (r) => Flow.reserved(r),
    });

    Router.live = () => {
      if (busy) return;
      // Shoferi u njoh ose ndryshoi veturën → formulari ndërtohet nga e para
      if (idSig() !== shown) {
        if (!(v.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) Router.render();
        return;
      }
      paintMine();
      Waitlist.changed();
      const sel = UI.$("resSpot");
      if (sel && document.activeElement !== sel) sel.innerHTML = options(sel.value);
    };
  },

  /* ===== Faqja e rezervimit (hapet nga QR-ja e rezervimit) ===== */
  async reservation(v, token) {
    const seq = Router.seq;
    if (!token) { location.hash = "#/reserve"; return; }
    let r;
    try { r = await API.reservation(token); }
    catch (e) {
      if (Router.stale(seq)) return;
      v.innerHTML = `
        <div class="card card-pad narrow center">
          <h2>QR i pavlefshëm</h2>
          <p class="muted">${UI.esc(e.status === 404 ? "Ky kod QR nuk njihet — rezervimi mund të jetë fshirë ose kodi është i gabuar." : e.message)}</p>
          <a class="btn btn-primary mt" href="#/reserve">Bëj një rezervim të ri</a>
        </div>`;
      return;
    }
    if (Router.stale(seq)) return;
    const lot = LOTS[r.sector] || { name: r.sector, title: "" };
    const qrUrl = `${UI.qrBase()}/#/r/${encodeURIComponent(token)}`;
    const inv = r.invoice || { amount_cents: 0, paid: true };
    const due = !inv.paid && inv.amount_cents > 0;
    const owes = r.status === "expired" && due && !!inv.since;   // s'erdhi: paguhet koha e mbajtur
    const payable = due && (["reserved", "active", "completed"].includes(r.status) || owes);
    const ST = {
      reserved: ["reserved", "Rezervuar — në pritje të ardhjes"],
      active: ["occupied", "Aktiv — vetura është në parking"],
      completed: ["free", "Përfunduar — faleminderit!"],
      cancelled: ["unknown", "Anuluar"],
      expired: ["unknown", owes ? "Skaduar — vendi u mbajt për ty, prandaj fatura mbetet për t'u paguar" : "Skaduar — rezervimi nuk u përdor në kohë"],
    }[r.status] || ["unknown", r.status];
    const payBadge = inv.amount_cents <= 0 ? `<span class="badge free">Falas</span>`
      : inv.paid ? `<span class="badge free">E paguar</span>`
      : payable ? `<span class="badge ${r.status === "completed" || owes ? "occupied" : "reserved"}">${r.status === "completed" || owes ? "E papaguar" : "Paguhet në dalje"}</span>`
      : `<span class="badge unknown">E anuluar</span>`;
    const waiting = r.status === "reserved" && due && !inv.running;       // shuma dihet vetëm në dalje
    const desc = !waiting && !inv.running && inv.hours
      ? `${inv.hours} orë × ${UI.money(Math.round(inv.amount_cents / inv.hours))}`
      : `${UI.money(inv.rate_cents)}/orë · sipas kohës reale`;

    v.innerHTML = `
      <div class="page-head"><div><h1>Fatura e rezervimit</h1><p>${UI.esc(lot.name)} · ${UI.esc(lot.title)} · ${ParkGeo.floorLabel(r.key)}</p></div>
        <button class="btn btn-ghost" id="btnPrint" type="button">🖨 Printo / ruaj PDF</button></div>
      <div class="grid-2">
        <div class="card card-pad invoice-print">
          <div class="invoice">
            <div class="inv-head">
              <div><small>AutoParking · Fatura nr.</small><h2 class="mono">${UI.esc(inv.no || "—")}</h2></div>
              ${payBadge}
            </div>
            <div class="list-rows">
              <div class="row-item"><span>Lëshuar më</span><b>${UI.fmtDt(inv.issued_at)}</b></div>
              <div class="row-item"><span>Vendi</span><b><span class="mono">${UI.esc(r.key)}</span> · ${UI.esc(lot.name)}</b></div>
              <div class="row-item"><span>Vetura</span><b>${UI.esc(r.name || "Vizitor")} · <span class="mono">${UI.esc(r.plate_masked)}</span></b></div>
              <div class="row-item"><span>Periudha</span><b>${UI.fmtDt(r.starts_at)} – ${r.until ? UI.fmtDt(r.until) : "pa orar daljeje"}</b></div>
              <div class="row-item"><span>Rezervim parkingu</span><b>${desc}</b></div>
              ${inv.paid && inv.paid_at ? `<div class="row-item"><span>Paguar më</span><b>${UI.fmtDt(inv.paid_at)} · ${UI.esc(UI.PAY_METHOD[inv.method] || "")}</b></div>` : ""}
            </div>
            ${inv.running ? `<div class="price-line"><span>Koha e pagesës</span><b>${UI.clock(inv)}</b></div>` : ""}
            <div class="price-line big"><span>${inv.running ? "Deri tani" : "Totali"}</span><b>${waiting ? "del në dalje" : UI.owed({ ...inv, key: r.key })}</b></div>
          </div>
          ${payable && (r.status === "completed" || owes || (r.status === "active" && r.has_sensor)) ? `<button class="btn btn-primary btn-block btn-lg" id="btnPay" type="button">Paguaj online ${UI.owed({ ...inv, key: r.key })}</button>` : ""}
          ${payable && r.status !== "completed" && !owes ? `<p class="hint center mt">${waiting ? "Koha e pagesës fillon në orën e rezervimit. Deri atëherë mund ta anulosh falas." : "Fatura paguhet para daljes ose kur e anulon rezervimin. Çdo orë e nisur paguhet e plotë."}</p>` : ""}
          ${inv.paid && inv.amount_cents > 0 && ["reserved", "active"].includes(r.status) ? `<div class="alert ok" style="margin-top:12px">✓ Fatura është paguar — dalja hapet për veturën tënde.</div>` : ""}
        </div>
        <div>
          <div class="card card-pad center">
            <div class="qr-box" style="width:180px;height:180px">${UI.qrSvg(qrUrl, 4)}</div>
            <p class="muted small mt">QR-ja e faturës — skanoje me kamerën e telefonit për ta hapur dhe paguar online.</p>
          </div>
          <div class="card card-pad mt">
            <h3>Rezervimi</h3>
            <div class="alert ${r.status === "active" ? "ok" : r.status === "reserved" ? "info" : "error"}">${ST[1]}</div>
            <div class="list-rows">
              <div class="row-item"><span>Statusi</span>${UI.badge(ST[0])}</div>
              ${r.checked_in_at ? `<div class="row-item"><span>Hyrja reale</span><b>${UI.fmtDt(r.checked_in_at)}</b></div>` : ""}
              ${r.checked_out_at ? `<div class="row-item"><span>Dalja reale</span><b>${UI.fmtDt(r.checked_out_at)}</b></div>` : ""}
              ${r.duration_s != null ? `<div class="row-item"><span>${r.status === "active" ? "Në parking prej" : "Qëndrimi zgjati"}</span><b>${UI.fmtDur(r.duration_s * 1000)}</b></div>` : ""}
            </div>
            <div class="sp-actions">
              ${r.status === "reserved" && !r.has_sensor ? `<button class="btn btn-primary" id="btnCheckin">✓ Mbërrita — hap rampën</button>` : ""}
              ${Notify.can({ ...r, own: true }) ? `<button class="btn" id="btnExtend">+1 orë · deri ${UI.hm(r.until + 3600_000)}</button>` : ""}
              ${r.status === "active" && !r.has_sensor ? `<button class="btn btn-danger" id="btnCheckout">${due ? "Paguaj dhe dil" : "Po dal — liro vendin"}</button>` : ""}
              ${["reserved", "active"].includes(r.status) ? `<a class="btn" href="#/find?key=${encodeURIComponent(r.key)}">Trego rrugën te vendi</a>` : ""}
              ${r.status === "reserved" ? `<button class="btn btn-ghost" id="btnCancelR">${inv.running ? "Paguaj dhe anulo" : "Anulo rezervimin"}</button>` : ""}
              ${["completed", "cancelled", "expired"].includes(r.status) ? `<a class="btn btn-primary" href="#/reserve">Rezervim i ri</a>` : ""}
            </div>
            ${r.has_sensor && r.status === "reserved" ? `<p class="hint mt">Maketa fizike: vendi shfaqet me «R» në LCD. Parko në këtë vend dhe skano QR-kodin e tij — vetëm kështu verifikohesh dhe barriera e daljes hapet.</p>` : ""}
            ${r.has_sensor && r.status === "active" ? `<p class="hint mt">Vetura është në vend dhe QR-kodi u skanua. ${due ? "Barriera e daljes hapet sapo të paguhet fatura." : "Rezervimi mbyllet vetë kur vetura largohet."}</p>` : ""}
            ${!r.has_sensor && r.status === "reserved" ? `<p class="hint mt">Vendi mbahet për ty 2 orë nga ora e hyrjes. Kur të mbërrish, shtyp «Mbërrita».</p>` : ""}
          </div>
        </div>
      </div>`;

    const act = async (fn, okMsg) => {
      try { await fn(); UI.toast(okMsg, "ok"); Router.render(); }
      catch (e) { UI.toast(e.message, "error"); }
    };
    UI.$("btnPrint").onclick = () => window.print();
    const pay = UI.$("btnPay");
    if (pay) pay.onclick = () => Flow.pay(token);
    const ci = UI.$("btnCheckin");
    if (ci) ci.onclick = () => act(() => API.reservationCheckin(token), "Rampa u hap — mirë se erdhe!");
    const ex = UI.$("btnExtend");
    if (ex) ex.onclick = () => { ex.disabled = true; act(() => API.reservationExtend(token, r.until), "Parkimi u zgjat me 1 orë. Paguan kohën reale kur të dalësh.").then(() => { ex.disabled = false; }); };
    const co = UI.$("btnCheckout");
    const checkout = () => act(() => API.reservationCheckout(token), "Check-out u krye — rrugë të mbarë!");
    if (co) co.onclick = () => (due ? Flow.pay(token, () => { UI.closeModal(); return checkout(); }) : checkout());
    const cx = UI.$("btnCancelR");
    if (cx) cx.onclick = async () => {
      try { if (await Flow.cancel(r.key, token)) { UI.toast("Rezervimi u anulua", "ok"); Router.render(); } }
      catch (e) { UI.toast(e.message, "error"); }
    };
  },

  /* ===== QR Parking =====
     Dy lloje QR-kodesh:
     - Parking 1 (maketa fizike): QR-ja e VENDIT — skanohet kur parkon; pa
       skanim dhe verifikim barriera e daljes nuk hapet.
     - Parking 2–4: s'ka QR te vendet — QR-ja është vetëm FATURA dhe pagesa
       online e rezervimit (pa pagesë rampa nuk hapet). */
  async qr(v) {
    const seq = Router.seq;
    try { await Data.refreshMine(); } catch { /* vazhdon */ }

    // Faturat e rezervimeve të mia (token-ët jetojnë vetëm në këtë pajisje)
    const loadInvoices = async () => {
      const out = [];
      for (const m of [...API.store.myReservations].reverse().slice(0, 6)) {
        try {
          const r = await API.reservation(m.token);
          const unpaidDone = (r.status === "completed" || (r.status === "expired" && r.invoice?.since)) && r.invoice && !r.invoice.paid && r.invoice.amount_cents > 0;
          if (["reserved", "active"].includes(r.status) || unpaidDone) out.push({ token: m.token, r });
        } catch { /* token i vjetër — kalohet */ }
      }
      return out;
    };
    let invoices = await loadInvoices();
    if (Router.stale(seq)) return;

    v.innerHTML = `
      <div class="page-head"><div><h1>QR Parking</h1>
        <p>Te <b>Parking 1</b> (maketa) skanohet QR-ja e vendit. Te <b>Parking 2–4</b> QR-ja është vetëm për faturën dhe pagesën online të rezervimit.</p></div></div>
      <div class="grid-2">
        <div class="card card-pad">
          <span class="kicker">Parking 1 · maketa fizike</span>
          <h3>Parkova — skano QR-në e vendit</h3>
          <p class="muted small">Hape kamerën e telefonit dhe drejtoje te QR-kodi i ngjitur te vendi. S'mund ta skanosh? Shkruaj kodin që është nën QR:</p>
          <label class="btn btn-ghost mt" for="qrImage">Lexo QR nga fotografia</label>
          <input type="file" id="qrImage" accept="image/*" hidden>
          <div id="photoReader"></div>
          <form id="codeForm" class="inline-form mt">
            <input id="codeIn" class="plate-input" maxlength="8" placeholder="p.sh. A-P3" aria-label="Kodi i vendit">
            <button class="btn btn-primary" type="submit">Vazhdo</button>
          </form>
          <div id="codeAlert" class="mt"></div>
          <ol class="steps mt">
            <li>Parko dhe skano QR-kodin e vendit (A-P1 … A-P6).</li>
            <li>Shtyp «Ruaje» — mjafton targa, pa regjistrim (herën tjetër vetëm konfirmon).</li>
            <li><b>Pa skanim dhe verifikim rampa e daljes nuk hapet</b> — LCD-ja shkruan «NDAL! PA QR-KOD».</li>
            <li>Ke rezervuar? Parko te vendi yt dhe skano QR-kodin e tij. Para daljes paguaj faturën dhe barriera hapet.</li>
            <li>Vend i rezervuar nga dikush tjetër? Skanimi refuzohet: <b>ndërro vendin e parkimit</b>.</li>
          </ol>
        </div>
        <div class="card card-pad">
          <span class="kicker">Parking 2 · 3 · 4</span>
          <h3>QR-ja = fatura dhe pagesa online</h3>
          <p class="muted small">Këtu nuk ka QR te vendet. Kur rezervon, merr QR-në e faturës: e hap me telefon, e sheh shumën dhe e paguan online.</p>
          <ol class="steps mt">
            <li>Rezervo vendin nga harta ose te «Rezervo».</li>
            <li>Kur të mbërrish shtyp «Parko këtu». Hyn pa paguar.</li>
            <li>Kur ta përfundosh parkimin shtyp «Po largohem» — <b>paguan dhe del</b>.</li>
          </ol>
          <div class="sp-actions"><a class="btn btn-primary" href="#/reserve">Rezervo</a><a class="btn" href="#/map">Harta</a></div>
        </div>
      </div>
      <div class="page-head" style="margin-top:26px"><div><h3>Faturat e mia</h3><p>QR-kodet e rezervimeve të bëra nga kjo pajisje — hape faturën ose paguaje online.</p></div></div>
      <div id="qrInvoices"></div>
      <div class="card card-pad mt" id="qrMine"></div>`;

    // ParkSmart3D: lexo lokalisht vetëm kodet e vendeve dhe faturave.
    UI.$("qrImage").onchange = async ({target}) => {
      const file = target.files[0];
      if (!file) return;
      const feedback = UI.$("codeAlert");
      feedback.textContent = "Duke lexuar QR…";
      target.disabled = true;
      try {
        const reader = new Html5Qrcode("photoReader");
        const text = (await reader.scanFile(file, false)).trim();
        if (Router.stale(seq)) return;
        const route = text.split("#/").pop();
        if (/^r[/]rt_[a-f0-9]{64}$/.test(route)) location.hash = "#/" + route;
        else if (/^(p[/])?A-P[1-6]$/.test(route)) {
          UI.$("codeIn").value = route.split("/").pop();
          UI.$("codeForm").requestSubmit();
        } else feedback.textContent = "Ky kod nuk i përket një vendi ose fature AutoParking.";
      } catch {
        feedback.textContent = "QR-ja nuk u lexua. Provo një foto më të qartë ose shkruaj kodin.";
      } finally {
        target.value = "";
        target.disabled = false;
      }
    };
    UI.$("codeForm").onsubmit = (e) => {
      e.preventDefault();
      const code = UI.$("codeIn").value.trim().toUpperCase().replace(/\s+/g, "");
      const m = code.match(/^([A-D])?-?P?(\d{1,3})$/);
      const box = UI.$("codeAlert");
      if (!m) { box.innerHTML = `<div class="alert error">Kodi duhet të jetë si A-P3.</div>`; return; }
      if (m[1] && m[1] !== "A") {
        box.innerHTML = `<div class="alert info">Te ${LOTS[m[1]].name} nuk ka QR-kod vendi — aty QR-ja është vetëm për faturën dhe pagesën e rezervimit. Parko nga harta me «Parko këtu».</div>`;
        return;
      }
      if (+m[2] < 1 || +m[2] > ParkGeo.total(LOTS.A)) { box.innerHTML = `<div class="alert error">Parking 1 ka vendet A-P1 deri A-P${ParkGeo.total(LOTS.A)}.</div>`; return; }
      location.hash = `#/p/A-P${+m[2]}`;
    };

    const paintInvoices = () => {
      const el = UI.$("qrInvoices");
      if (!el) return;
      if (!invoices.length) {
        el.innerHTML = `<div class="card card-pad"><p class="muted small">S'ke fatura të hapura. Ato shfaqen këtu sapo të rezervosh një vend.</p></div>`;
        return;
      }
      el.innerHTML = `<div class="qr-grid">${invoices.map(({ token, r }) => {
        const inv = r.invoice || {};
        const due = !inv.paid && inv.amount_cents > 0;
        return `
          <div class="card qr-card inv-card">
            <div class="qr-box">${UI.qrSvg(`${UI.qrBase()}/#/r/${encodeURIComponent(token)}`, 3)}</div>
            <b class="mono">${UI.esc(r.key)}</b>
            <small>${UI.esc(inv.no || "")} · ${UI.esc((LOTS[r.sector] || {}).name || "")}</small>
            ${inv.running ? `<small>Koha e pagesës ${UI.clock(inv)}</small>` : ""}
            <div class="inv-amount"><b>${UI.owed({ ...inv, key: r.key, status: r.status })}</b>
              <span class="badge ${due ? (["completed", "expired"].includes(r.status) ? "occupied" : "reserved") : "free"}">${due ? (["completed", "expired"].includes(r.status) ? "E papaguar" : "Paguhet në dalje") : inv.amount_cents > 0 ? "E paguar" : "Falas"}</span></div>
            ${due && (["completed", "expired"].includes(r.status) || (r.status === "active" && r.has_sensor)) ? `<button class="btn btn-sm btn-primary" data-pay="${UI.esc(token)}" type="button">Paguaj</button>` : ""}
            <a class="btn btn-sm" href="#/r/${encodeURIComponent(token)}">Hap faturën</a>
          </div>`;
      }).join("")}</div>`;
      el.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => Flow.pay(b.dataset.pay)));
    };
    paintInvoices();

    const paintMine = () => {
      const el = UI.$("qrMine");
      if (!el) return;
      const me = API.identity();
      const { parking, pending } = Data.mine;
      el.innerHTML = me ? `
        <h3>Parkimi im <small class="muted mono">· ${UI.esc(me.plate)}</small></h3>
        <div class="list-rows">
          ${parking.map((p) => `<div class="row-item"><span><b class="mono">${UI.esc(p.key)}</b> <span class="muted small">${UI.lotOf(p.key)?.name} · ${ParkGeo.floorLabel(p.key)} · ${UI.fmtDur(Date.now() - p.started_at)}</span></span>
            <a class="btn btn-sm btn-primary" href="#/find?key=${encodeURIComponent(p.key)}">Gjej</a></div>`).join("")}
          ${pending ? `<div class="row-item"><span><b class="mono">${UI.esc(pending.key)}</b> <span class="muted small">në pritje të sensorit</span></span></div>` : ""}
          ${!parking.length && !pending ? `<p class="muted small" style="padding:8px 0">Asnjë vend i ruajtur për momentin.</p>` : ""}
        </div>
        <button class="btn btn-ghost btn-sm mt" id="qrAcc">Ndrysho veturën</button>`
      : `<h3>Parkimi im</h3>
        <p class="muted small">Pajisja të njeh vetë pasi ta ruash vendin e parë — mjafton targa, pa regjistrim.</p>
        <button class="btn btn-block mt" id="qrAcc">Shto veturën time</button>`;
      UI.$("qrAcc").onclick = () => Account.open();
    };
    paintMine();

    let loading = false;
    Router.live = async (kind) => {
      paintMine();
      // Rezervim i ri / i paguar / i anuluar → rifresko faturat
      if (kind !== "state" || loading) return;
      loading = true;
      try { const next = await loadInvoices(); if (!Router.stale(seq)) { invoices = next; paintInvoices(); } }
      finally { loading = false; }
    };
  },
});

/* ---------- Nisja ---------- */
// Kyçje/çkyçje/ndryshim targe → rifresko kartën e llogarisë dhe pamjen aktuale
document.addEventListener("visitor:changed", async () => {
  Account.renderCard();
  Notify.sync();
  Waitlist.poke();
  await Data.refreshMine();
  Notify.paint();
  Router.liveUpdate("state");
});

Theme.init();
Shell.init();
Account.renderCard();
Live.connect();
Notify.init();
Waitlist.init();

// Merr URL-në publike nga serveri (PUBLIC_BASE_URL) për kodet QR.
API.config()
  .then((c) => {
    UI.serverPublicUrl = (c?.public_base_url || "").replace(/\/+$/, "");
    if (c?.tariff && Number.isFinite(c.tariff.rate_cents)) UI.tariff = c.tariff;
    if (c?.pricing) UI.pricing = c.pricing;
    if (c?.notify_before_ms) Notify.before = c.notify_before_ms;
  })
  .catch(() => { /* zhvillim lokal pa konfigurim — përdoret location.origin */ });
Router.go();

// Pa internet: shfaqet faqja «Nuk ka lidhje me serverin»
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn("PWA:", e.message));
