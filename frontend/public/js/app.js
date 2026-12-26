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
        <div class="price-line"><span>Fatura e rezervimit <small id="${p}PriceNote">tarifë fikse · pa orar daljeje</small></span><b id="${p}Price">${UI.money(UI.tariffOf(key).open_cents)}</b></div>
        <button class="btn btn-primary btn-block btn-lg" id="${p}Btn" type="submit">✓ ${API.identity() ? "Po, rezervo" : "Rezervo"}${key ? " " + UI.esc(key) : ""}</button>
        <p class="hint center mt">Pa regjistrim. Fatura paguhet online sapo rezervon (ose më vonë me QR-në e saj) — pa pagesë rampa nuk hapet.</p>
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
      el("Price").textContent = UI.money(hours ? hours * t.rate_cents : t.open_cents);
      el("PriceNote").textContent = hours ? `${hours} orë × ${UI.money(t.rate_cents)}` : "tarifë fikse · pa orar daljeje";
    };
    if (!key) el("Spot").addEventListener("change", paintPrice);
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
        onDone?.(r);
      } catch (err) { fail(err.message); }
    };
  },

  // Dalja nga një vend online. Kur qëndrimi ka për të paguar, paguhet këtu
  // dhe dalja vazhdon vetë. Kthen true kur vendi u lirua.
  async leave(key) {
    try { await API.leaveParking(key); return true; }
    catch (e) {
      if (e.code !== "session_unpaid") throw e;
      return new Promise((resolve) => {
        const p = Data.mine.parking.find((x) => x.key === key);
        UI.modal(`
          <h3>Paguaj qëndrimin</h3>
          <p class="m-sub">Vendi <b class="mono">${UI.esc(key)}</b>${p ? ` · ${UI.fmtDur(Date.now() - p.started_at)}` : ""}</p>
          <div class="price-line big"><span>Për të paguar</span><b>${UI.money(e.data.amount_cents)}</b></div>
          <div class="pay-methods">
            <label class="pay-opt"><input type="radio" name="stM" value="card" checked><span><b>Kartelë bankare</b><small>Visa · Mastercard</small></span></label>
            <label class="pay-opt"><input type="radio" name="stM" value="ebanking"><span><b>E-banking</b><small>transfer nga banka jote</small></span></label>
          </div>
          <button class="btn btn-primary btn-block btn-lg" id="stPay">Paguaj dhe dil</button>
          <p class="hint center mt">Pagesë demonstruese (simulim) — nuk kërkohen dhe nuk ruhen të dhëna kartele.</p>
          <div id="stAlert"></div>`);
        UI.onModalClose = () => resolve(false);
        UI.$("stPay").onclick = async (ev) => {
          ev.target.disabled = true;
          try {
            await API.payParking(key, document.querySelector('input[name="stM"]:checked').value);
            await API.leaveParking(key);
            UI.onModalClose = null; UI.closeModal(); resolve(true);
          } catch (err) { UI.$("stAlert").innerHTML = `<div class="alert error mt">${UI.esc(err.message)}</div>`; ev.target.disabled = false; }
        };
      });
    }
  },

  // Dritarja e shpejtë: "Rezervo vendin B-P7" → një prekje për shoferin e njohur.
  reserve(key) {
    const lot = UI.lotOf(key);
    UI.modal(`
      <h3>Rezervo vendin <span class="mono">${UI.esc(key)}</span></h3>
      <p class="m-sub">${lot.name} · ${lot.title} · ${ParkGeo.floorLabel(key)}</p>
      ${Data.features[key] ? `<div class="alert info">${Data.features[key] === "ev" ? "Ky vend ka karikues: është për vetura elektrike." : "Ky vend është për persona me aftësi të kufizuara. Rezervoje vetëm nëse ke leje."}</div>` : ""}
      ${this.reserveFormHtml("fr", { key })}`);
    this.bindReserveForm("fr", { key, onDone: (r) => this.reserved(r) });
  },

  // Konfirmimi pas rezervimit: fatura + pagesa me një prekje.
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
            <div><small>Fatura ${UI.esc(r.invoice_no || "")}</small><b>${UI.money(r.amount_cents)}</b></div>
            <span class="badge occupied">E papaguar</span>
          </div>
          <button class="btn btn-primary btn-block btn-lg" id="rdPay" type="button">Paguaj tani ${UI.money(r.amount_cents)}</button>
          <p class="hint">Pa pagesë rampa nuk hapet. ${r.has_sensor
            ? "Te maketa vendi shfaqet me «R» në LCD. Kur të parkosh, skano QR-kodin e vendit — vetëm ti mund ta verifikosh; pas pagesës barriera e daljes hapet."
            : "Pas pagesës shtyp «Parko këtu» kur të mbërrish."}</p>
          <div class="qr-inline">
            <div class="qr-box">${UI.qrSvg(invUrl, 3)}</div>
            <small>QR-ja e faturës — skanoje me telefon për ta parë ose paguar më vonë.</small>
          </div>`
        : `<p class="hint">${r.has_sensor ? "Vendi shfaqet me «R» në LCD-në e maketës. Parko aty dhe skano QR-kodin e vendit — vetëm ti mund ta verifikosh." : "Kur të mbërrish shtyp «Parko këtu»."}</p>`}
        <div class="sp-actions">
          <a class="btn" href="#/find?key=${encodeURIComponent(r.key)}" onclick="UI.closeModal()">Trego rrugën</a>
          <a class="btn" href="#/r/${encodeURIComponent(r.token)}" onclick="UI.closeModal()">Fatura</a>
          <button class="btn btn-ghost" type="button" onclick="UI.closeModal()">Mbyll</button>
        </div>
      </div>`);
    const pay = UI.$("rdPay");
    if (pay) pay.onclick = () => this.pay(r.token);
    Views.sel = r.key;
    Live.refreshAnd(true);
  },

  // Pagesa ONLINE e faturës së rezervimit. DEMO: pagesa simulohet — nuk
  // kërkohen dhe nuk ruhen të dhëna kartele.
  async pay(token) {
    let r;
    try { r = await API.reservation(token); }
    catch (e) { UI.toast(e.message, "error"); return; }
    const inv = r.invoice || {};
    if (inv.paid) { UI.toast(`Fatura ${inv.no || ""} është paguar tashmë`, "ok"); Live.refreshAnd(true); return; }
    if (!["reserved", "active", "completed"].includes(r.status)) {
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
        <button class="btn btn-primary btn-block btn-lg" id="pyBtn" type="submit">Paguaj ${UI.money(inv.amount_cents)}</button>
        <p class="hint center mt">Pagesë demonstruese (simulim) — nuk kërkohen dhe nuk ruhen të dhëna kartele.</p>
      </form>`);
    UI.$("pyForm").onsubmit = async (e) => {
      e.preventDefault();
      const btn = UI.$("pyBtn");
      btn.disabled = true;
      try {
        const method = document.querySelector('input[name="pyM"]:checked')?.value || "card";
        this.paid(await API.reservationPay(token, method), token);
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
      : (r.status === "reserved" ? "Rampa hapet: kur të mbërrish shtyp «Parko këtu» te vendi yt." : "Faleminderit!");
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
  payFor(key) {
    const tk = API.reservationTokenOf(key);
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
          // Faturë e papaguar: doPark e ka hapur tashmë dritaren e pagesës
          if (err.status === 402) { done = true; UI.onModalClose = null; reject(new Error("")); return; }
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
  savedMode: () => (["2d", "list"].includes(localStorage.getItem("pi_view_mode")) ? localStorage.getItem("pi_view_mode") : "3d"),
  phase: localStorage.getItem("pi_phase") || "auto",
  mode: ["2d", "list"].includes(localStorage.getItem("pi_view_mode")) ? localStorage.getItem("pi_view_mode") : "3d",
  module: null, note: "",

  load() { return this.module || (this.module = import("./scene3d.js")); },

  async mount(host, lotId, opts = {}) {
    this.destroy();
    this.host = host; this.lotId = lotId; this.opts = opts;
    this.level = opts.level || 0;
    this.selected = opts.selected || null;
    this.route2d = null;
    this.mode = opts.cinema ? "3d" : this.savedMode();   // ballina është gjithmonë 3D
    host.classList.toggle("cinema", !!opts.cinema);
    const lot = LOTS[lotId];
    host.classList.add("viewer");
    host.innerHTML = `
      <div class="viewer-bar">
        <div class="viewer-title"><span class="lot-badge k-${lot.kind}">P${lot.n}</span>
          <div><b>${lot.name} · ${lot.title}</b><small>${lot.tag}</small></div></div>
        <div class="viewer-tools">
          ${lot.floors > 1 ? `<div class="seg" data-v="floors">${Array.from({ length: lot.floors }, (_, i) =>
            `<button type="button" data-level="${i}">K${i + 1}</button>`).join("")}</div>` : ""}
          <div class="seg"><button type="button" data-mode="3d">3D</button><button type="button" data-mode="2d">2D</button><button type="button" data-mode="list">Lista</button></div>
          <button type="button" class="tool" data-v="reset" title="Rikthe pamjen" aria-label="Rikthe pamjen">⟲</button>
          <button type="button" class="tool" data-v="phase" title="Ora e ditës" aria-label="Ora e ditës"></button>
          <button type="button" class="tool" data-v="rotate" title="Rrotullim automatik" aria-label="Rrotullim automatik">↻</button>
          ${opts.drive !== false ? `<button type="button" class="tool wide" data-v="drive" title="Vozit vetë nga hyrja deri te vendi">🚗 Vozit</button>` : ""}
          <button type="button" class="tool" data-v="full" title="Ekran i plotë" aria-label="Ekran i plotë">⛶</button>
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
    q("phase").onclick = () => {
      const order = ["auto", "day", "dusk", "night"];
      this.phase = order[(order.indexOf(this.phase) + 1) % 4];
      localStorage.setItem("pi_phase", this.phase);
      this.scene?.setPhase(this.phase);
      this.syncTools();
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
    q("full").hidden = !document.fullscreenEnabled;
    q("full").onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else host.requestFullscreen().catch(() => UI.toast("Ekrani i plotë nuk u hap në këtë shfletues", "error"));
    };
    await this.build();
  },

  async build() {
    const my = ++this.token;
    const stage = this.host?.querySelector('[data-v="stage"]');
    if (!stage) return;
    if (this.scene) { this.scene.dispose(); this.scene = null; }
    stage.classList.remove("is2d", "islist");
    stage.innerHTML = this.mode === "3d" ? `<div class="viewer-loading"><span class="spinner"></span> Duke ngarkuar pamjen 3D…</div>` : "";

    if (this.mode === "3d") {
      try {
        const mod = await this.load();
        if (my !== this.token || !stage.isConnected) return;
        if (!mod.webglAvailable()) throw new Error("WebGL s'mbështetet");
        stage.innerHTML = "";
        this.scene = new mod.ParkingScene(stage, {
          lotId: this.lotId, phase: this.opts.cinema && this.phase === "auto" && document.documentElement.dataset.theme === "dark" && mod.phaseNow() === "day" ? "dusk" : this.phase, ...(this.opts.cinema ? { offset: 0.17, fit: 0.02 } : stage.closest(".stage-map") ? { offset: -0.12, fit: 0.1 } : {}),
          onSelect: (key) => { this.selected = key; this.opts.onSelect?.(key); },
          onPark: (key) => this.opts.onPark?.(key),
          getPlate: () => API.identity()?.plate,
          onLevel: (n) => { if (n >= 0) { this.level = n; this.syncTools(); } },
          onDrive: (on) => { this.host?.querySelector('[data-v="drive"]')?.classList.toggle("on", on); document.body.classList.toggle("driving", on); },
        });
        if (LOTS[this.lotId].floors > 1) this.scene.setLevel(this.opts.cinema ? -1 : this.level, false);
        this.scene.setFeatures(Data.features);
        if (this.opts.cinema) {                        // rrota e miut lëviz faqen, jo kamerën
          this.scene.controls.enableZoom = false;
          this.scene.renderer.domElement.style.touchAction = "pan-y";
          if (!matchMedia("(prefers-reduced-motion: reduce)").matches) { this.scene.setAutoRotate(true); this.scene.controls.autoRotateSpeed = 0.28; }
        }
        this.applyGates();
        this.note = "Tërhiq për të rrotulluar · rrotëz/dy gishta për zmadhim";
      } catch (e) {
        console.warn("Pamja 3D s'u ngarkua:", e);
        this.mode = "2d";
        this.note = "Pamja 3D s'u ngarkua në këtë pajisje — po shfaqet planimetria 2D";
      }
    } else this.note = "Kliko një vend për detaje, rrugë ose rezervim"; // 2D dhe lista
    if (my !== this.token) return;
    if (this.mode !== "3d") this.render2d();
    this.refresh();
    if (this.selected) this.scene?.select(this.selected);
    if (this.route2d && this.scene) this.scene.navigateTo(this.route2d, { fly: false });
    this.syncTools();
    this.opts.onReady?.(this);
  },

  async setMode(mode) {
    if (mode === this.mode) return;
    const stage = this.host?.querySelector('[data-v="stage"]'), scene = this.scene;
    this.mode = mode;
    localStorage.setItem("pi_view_mode", mode);
    this.syncTools();
    // 3D → plan: kamera ngrihet mbi parking dhe planimetria shfaqet në vend të saj
    if (scene && !scene.drive?.on && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const my = ++this.token;
      scene.topView(620);
      stage.classList.add("leaving");
      await new Promise((ok) => setTimeout(ok, 640));
      stage.classList.remove("leaving");
      if (my !== this.token) return;
    }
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
    const ph = this.host.querySelector('[data-v="phase"]');
    if (ph) { ph.textContent = { auto: "◐ Auto", day: "☀ Ditë", dusk: "◒ Muzg", night: "☾ Natë" }[this.phase]; ph.classList.add("wide"); }
    for (const n of ["rotate", "drive", "phase"]) {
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
    else if (this.mode !== "3d") this.render2d();
  },

  // Harta 2D (SVG) — js/map2d.js · Lista e vendeve — js/listview.js
  render2d() {
    const stage = this.host?.querySelector('[data-v="stage"]');
    if (!stage || this.mode === "3d") return;   // skena 3D po ngarkohet
    if (this.mode === "list") {
      SpotList.render(stage, {
        lotId: this.lotId, level: this.level, selected: this.selected, states: this.states(),
        onSelect: (key) => this.select(key, true),
      });
      return;
    }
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
    if (this.mode === "list") {              // rruga vizatohet vetëm në hartë
      this.selected = key;
      this.level = ParkGeo.levelOf(key);
      this.setMode("3d");
    }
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
    document.body.classList.remove("driving");
    if (this.scene) { try { this.scene.dispose(); } catch { /* ignorohet */ } this.scene = null; }
    this.host = null;
    this.route2d = null;
  },
});

/* ---------- SSE: përditësimet në kohë reale ---------- */
const Live = (window.Live = {
  es: null, timer: null, barrier: "closed",
  gates: { in: "closed", out: "closed" }, // barriera e hyrjes / e daljes (Parking 1)

  setGates(b) {
    if (!b) return;
    this.barrier = b.status || this.barrier;
    this.gates = b.gates || { in: this.barrier, out: this.barrier };
  },

  connect() {
    this.es = new EventSource("/api/realtime"); // rilidhje automatike nga shfletuesi
    let lost = false;
    this.es.onopen = () => { this.setStatus(true); if (lost) this.refreshAnd(true); lost = false; };   // ngjarjet e humbura merren sërish
    this.es.onerror = () => { lost = true; this.setStatus(false); };
    const on = (name, fn) => this.es.addEventListener(name, (e) => { let d = null; try { d = JSON.parse(e.data); } catch { /* bosh */ } fn(d || {}); });

    on("spot_update", (d) => {
      Data.state.spots[d.key] = { status: d.status, cm: d.cm, verified: !!d.verified };
      // Vendi im u lirua nga sensori (ose u zu pas skanimit) → rifresko "parkimin tim"
      if (API.identity() && (Data.isMine(d.key) || Data.mine.pending?.key === d.key || Data.myReservation(d.key))) this.refreshAnd(true);
      else this.push("spot");
    });
    on("features", () => Data.loadFeatures());
    on("pricing", (d) => { UI.pricing = d; });
    on("stats", (d) => { Data.stats = d; this.push("stats"); Advisor.capacity(); });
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
    UI.$("liveChip").classList.toggle("on", on);
    UI.$("liveText").textContent = on ? "Live" : "Pa lidhje";
    document.body.classList.toggle("is-offline", !on);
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
    const nav = { p: "qr", r: "reserve", demo: "" }[r.route] || r.route;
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
    window.Demo?.close();
    Viewer.destroy();
    Shell.renderTabs();
    v.className = `view route-${r.route}`;
    document.body.dataset.route = r.route;
    try {
      switch (r.route) {
        case "home": await Views.board(v, "home"); break;
        case "map": await Views.board(v, "map"); break;
        case "p": await Views.spot(v, r.sub); break;
        case "find": await Views.find(v, r.q); break;
        case "reserve": await Views.reserve(v, r.q); break;
        case "r": await Views.reservation(v, r.sub); break;
        case "qr": await Views.qr(v); break;
        case "demo": await Demo.open(v); break;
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
    if (!el) return;
    const route = Router.current?.route;
    const show = route === "home" || route === "map";
    el.hidden = !show;
    if (!show) return;
    el.innerHTML = Object.values(LOTS).map((lot) => {
      const c = Data.lotCounts(lot.id);
      return `<button type="button" role="tab" class="lot-tab ${lot.id === Views.lot ? "on" : ""}" data-lot="${lot.id}" aria-selected="${lot.id === Views.lot}">
        <i class="lt-n">P${lot.n}</i><span><b>${lot.title}</b><small>${c.unknown === c.total ? "Pa sinjal" : c.free + " vende të lira"}</small></span>
        <em style="--p:${c.unknown === c.total ? 0 : Math.round((100 * (c.total - c.free - c.unknown)) / (c.total - c.unknown))}%"></em></button>`;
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

    v.innerHTML = mode === "home" ? `
      <section class="stage stage-home">
        <div id="viewer"></div>
        <div class="hero">
          <p class="hero-live" id="availability"></p>
          <h1>Parko pa kërkuar.</h1>
          <p class="hero-sub">390 vende, një pamje e gjallë. Sistemi të zgjedh vendin dhe të çon deri aty.</p>
          <div class="hero-cta"><button class="btn btn-primary btn-lg" id="quickPark">Gjej vendin tim</button><a class="btn btn-lg" href="#/map">Hap hartën</a></div>
        </div>
        <div class="lot-tabs" id="lotTabs" role="tablist" aria-label="Parkingjet"></div>
      </section>
      <div class="flow">
        <section class="mine" id="minePanel"></section>
        <section class="advisor" id="advisor"></section>
        <section class="duo"><div class="panel" id="forecast"></div><div class="panel" id="assistPanel"></div></section>
        <section class="pulse" id="homeStats"></section>
      </div>` : `
      <section class="stage stage-map">
        <h1 class="sr">Harta e parkingut</h1>
        <div id="viewer"></div>
        <div class="lot-tabs" id="lotTabs" role="tablist" aria-label="Parkingjet"></div>
        <aside class="sheet" id="sheet"><div id="spotPanel"></div><div id="minePanel"></div></aside>
      </section>`;
    Shell.renderTabs();

    const paint = () => {
      if (mode === "home") { this.paintAvailability(); this.paintHomeStats(); }
      this.paintSpotPanel();
      this.paintMinePanel();
    };
    paint();
    if (mode === "home") {
      this.paintAssistant();
      UI.$("quickPark").onclick = () => Advisor.focus();
      Advisor.mount(UI.$("advisor"));
      Advisor.forecast(UI.$("forecast"), this.lot);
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
      gates: Live.gates, cinema: mode === "home",
      onSelect: (key) => { if (mode === "home") { this.sel = key; location.hash = "#/map"; return; } this.sel = key; this.routeInfo = null; this.paintSpotPanel(); },
      onPark: (key) => this.parkHere(key),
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

  paintAvailability() {
    const el = UI.$("availability");
    if (!el) return;
    const all = Object.keys(LOTS).map((id) => Data.lotCounts(id)).reduce((a, c) => ({ free: a.free + c.free, known: a.known + c.total - c.unknown }), { free: 0, known: 0 });
    el.innerHTML = `<b>${all.free}</b><span>vende të lira tani</span>`;
  },

  // Pulsi i qytetit: çdo vend i vërtetë i sistemit si një pikë, live
  paintHomeStats() {
    const el = UI.$("homeStats");
    if (!el) return;
    if (!el.children.length) {
      el.innerHTML = `<header><h2>Çdo vend, tani</h2><p>Një shenjë për secilin nga 390 vendet. Ndryshon në çastin kur një veturë hyn ose del.</p></header>
        <div class="pulse-lots">${Object.values(LOTS).map((lot) => `<a class="pulse-lot" data-lot="${lot.id}" href="#/map"><h3>${lot.name}<small>${lot.title}</small></h3>
          <div class="pulse-grid">${ParkGeo.keys(lot.id).map((k) => `<i data-k="${k}"></i>`).join("")}</div><p></p></a>`).join("")}</div>`;
      el.querySelectorAll("[data-lot]").forEach((a) => (a.onclick = () => { this.lot = a.dataset.lot; localStorage.setItem("pi_lot", this.lot); this.sel = null; }));
    }
    el.querySelectorAll("[data-k]").forEach((i) => {
      const st = Data.isMine(i.dataset.k) ? "mine" : Data.displayStatus(i.dataset.k);
      if (i.className === st) return;
      const live = !!i.className;
      i.className = st;
      if (live) i.animate([{ transform: "scale(2.1)" }, { transform: "scale(1)" }], { duration: 700, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
    el.querySelectorAll("[data-lot]").forEach((a) => {
      const c = Data.lotCounts(a.dataset.lot), t = UI.tariffOf(a.dataset.lot);
      a.querySelector("p").textContent = c.unknown === c.total ? "Pa sinjal nga Arduino" : `${c.free} vende të lira · ${UI.money(t.rate_cents)}/orë`;
    });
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
        <h3>${lot.name} · ${lot.title}</h3>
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
        ${Data.features[key] ? `<div class="row-item"><span>Lloji</span><b>${UI.KIND[Data.features[key]]}</b></div>` : ""}
        <div class="row-item"><span>Tarifa</span><b>${UI.money(UI.tariffOf(key).rate_cents)}/orë</b></div>
        ${physical && sp.cm != null ? `<div class="row-item"><span>Sensori</span><b>${sp.cm.toFixed(1)} cm</b></div>` : ""}
        ${physical && st === "occupied" ? `<div class="row-item"><span>QR-kodi i vendit</span>
          <span class="badge ${sp.verified ? "free" : "reserved"}">${sp.verified ? "✓ i njohur" : "pa skanim"}</span></div>` : ""}
        ${res ? `<div class="row-item"><span>${myRes ? "Rezervimi im" : "Rezervuar"}</span><b>${res.end ? "deri " + UI.hm(res.end) : "pa orar daljeje"}</b></div>` : ""}
        ${due ? `<div class="row-item"><span>Fatura <span class="mono small">${UI.esc(due.invoice_no || "")}</span></span>
          <span class="row-btns"><b>${UI.money(due.amount_cents)}</b><span class="badge occupied">E papaguar</span></span></div>` : ""}
        ${paidRes ? `<div class="row-item"><span>Fatura <span class="mono small">${UI.esc(paidRes.invoice_no || "")}</span></span>
          <span class="row-btns"><b>${UI.money(paidRes.amount_cents)}</b><span class="badge free">E paguar</span></span></div>` : ""}
        ${route ? `<div class="row-item"><span>Rruga nga hyrja</span><b>≈ ${route.meters} m</b></div>` : ""}
      </div>
      ${due ? `<p class="hint mt due">Fatura e rezervimit s'është paguar — ${physical ? "barriera e daljes nuk hapet pa pagesë" : "rampa nuk hapet pa pagesë"}.</p>` : ""}
      ${physical && st === "occupied" && !sp.verified && !due ? `<p class="hint mt">${
        othersRes ? "Në këtë vend të rezervuar ka parkuar një veturë pa rezervim — skanimi i QR-kodit i refuzohet dhe shoferi njoftohet të ndërrojë vend."
        : myRes ? "Te vendi yt i rezervuar ka një veturë. Nëse je ti, skano QR-kodin e vendit që të verifikohesh."
        : "Shoferi s'e ka skanuar ende QR-kodin — barriera e daljes nuk do të hapet për të."}</p>` : ""}
      ${physical && st === "unknown" ? `<p class="hint mt">Arduino s'është i lidhur — gjendja e këtij vendi nuk dihet.</p>` : ""}
      ${myRes && physical && st === "reserved" && !due ? `<p class="hint mt">Vendi shfaqet me «R» në LCD. Parko aty dhe skano QR-kodin e vendit — vetëm ti mund ta verifikosh.</p>` : ""}
      ${othersRes && st === "reserved" ? `<p class="hint mt">Ky vend është i rezervuar: kush parkon këtu pa rezervim nuk verifikohet dot dhe njoftohet të ndërrojë vend. Zgjidh një vend të lirë.</p>` : ""}
      <div class="sp-actions">
        ${due ? `<button class="btn btn-primary" data-act="pay">Paguaj faturën ${UI.money(due.amount_cents)}</button>` : ""}
        ${mine ? `<a class="btn btn-primary" href="#/find?key=${encodeURIComponent(key)}">Më ço te vetura</a>
                  ${lot.online ? `<button class="btn btn-danger" data-act="leave">Po largohem</button>` : ""}` : ""}
        ${!mine && st === "free" ? `<button class="btn btn-primary" data-act="reserve">Rezervo</button>` : ""}
        ${!mine && !due && lot.online && (st === "free" || (myRes && st === "reserved")) ? `<button class="btn${st === "free" ? "" : " btn-primary"}" data-act="park">Parko këtu</button>` : ""}
        ${!mine && physical && st !== "unknown" && !sp.verified && !othersRes && (!due || st === "occupied") ? `<a class="btn${st === "occupied" ? " btn-primary" : ""}" href="#/p/${encodeURIComponent(key)}">Parkova këtu (QR)</a>` : ""}
        ${canCancel ? `<button class="btn btn-danger" data-act="cancel">Anulo rezervimin</button>` : ""}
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
        if (act === "cancel") { await API.cancelReserve(key); UI.toast("Rezervimi u anulua", "ok"); await Live.refreshAnd(true); }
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
      // 402 = rezervimi im ka faturë të papaguar → hap pagesën (rampa s'hapet pa të)
      if (e.status !== 402) throw e;
      UI.toast("Fatura e rezervimit s'është paguar — rampa hapet pas pagesës", "error", 5000);
      Flow.payFor(key);
      const silent = new Error("");
      silent.status = 402;
      throw silent;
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
          const due = Data.myDue(p.key);
          const f = p.fee, now = Date.now();
          const run = f && !f.covered ? (now < f.free_until ? `Falas edhe ${Math.ceil((f.free_until - now) / 60000)} min` : UI.money(f.cents || 0)) : f?.covered && UI.lotOf(p.key)?.online ? "Mbuluar nga rezervimi" : "";
          return `
          <div class="session"><div class="session-top"><span><b class="mono">${UI.esc(p.key)}</b> <span class="muted">${UI.lotOf(p.key)?.name || ""} · ${ParkGeo.floorLabel(p.key)}</span></span><b class="session-clock" data-since="${p.started_at}">${UI.clock(now - p.started_at)}</b></div>
            <p class="session-fee">${run}${p.planned_until ? ` · deri ${UI.hm(p.planned_until)}` : ""}</p></div>
          <div class="row-item"><span>
              ${due ? `<span class="badge occupied">pa pagesë</span>` : ""}</span>
            <span class="row-btns">${due ? `<button class="btn btn-sm btn-primary" data-pay="${UI.esc(p.key)}">Paguaj ${UI.money(due.amount_cents)}</button>` : ""}
              <a class="btn btn-sm${due ? "" : " btn-primary"}" href="#/find?key=${encodeURIComponent(p.key)}">Gjej veturën</a>
              ${UI.lotOf(p.key)?.online ? `<button class="btn btn-sm" data-leave="${UI.esc(p.key)}">Po largohem</button>` : ""}</span></div>`;
        }).join("")}
        ${pending ? `<div class="row-item"><span><b class="mono">${UI.esc(pending.key)}</b> <span class="muted small">QR i skanuar — në pritje të sensorit</span></span></div>` : ""}
        ${waiting.map((r) => {
          const due = r.paid === false && r.amount_cents > 0;
          return `
          <div class="row-item"><span><b class="mono">${UI.esc(r.key)}</b> <span class="muted small">rezervuar · ${UI.fmtDt(r.starts_at)}</span>
              ${r.amount_cents > 0 ? `<span class="badge ${due ? "occupied" : "free"}">${due ? "pa pagesë" : "e paguar"}</span>` : ""}</span>
            <span class="row-btns">${due ? `<button class="btn btn-sm btn-primary" data-pay="${UI.esc(r.key)}">Paguaj ${UI.money(r.amount_cents)}</button>` : ""}
              <a class="btn btn-sm" href="#/find?key=${encodeURIComponent(r.key)}">Rruga</a>
              ${API.store.visitor || API.reservationTokenOf(r.key) ? `<button class="btn btn-sm btn-ghost" data-cancel="${UI.esc(r.key)}">Anulo</button>` : ""}</span></div>`;
        }).join("")}
        ${!parking.length && !pending && !waiting.length ? `<p class="muted small" style="padding:6px 0">S'ke veturë të parkuar dhe as rezervim. Zgjidh një vend në hartë.</p>` : ""}
      </div>
      <div class="sp-actions"><a class="btn btn-ghost btn-sm" href="#/reserve">Rezervo</a><a class="btn btn-ghost btn-sm" href="#/qr">QR · Faturat</a>
        <button class="btn btn-ghost btn-sm" id="mineEdit" type="button">Ndrysho veturën</button></div>`;
    UI.$("mineEdit").onclick = () => Account.open();
    el.querySelectorAll("[data-leave]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { if (await Flow.leave(b.dataset.leave)) { UI.toast(`U largove nga ${b.dataset.leave} — rrugë të mbarë!`, "ok"); await Live.refreshAnd(true); } }
      catch (e) { UI.toast(e.message, "error"); }
      b.disabled = false;
    }));
    el.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => Flow.payFor(b.dataset.pay)));
    el.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await API.cancelReserve(b.dataset.cancel); UI.toast("Rezervimi u anulua", "ok"); await Live.refreshAnd(true); }
      catch (e) { UI.toast(e.message, "error"); b.disabled = false; }
    }));
  },

  /* ----- Asistenti (rregulla të thjeshta, pa AI të jashtme) ----- */
  paintAssistant() {
    const el = UI.$("assistPanel");
    if (!el) return;
    if (!this.chat.length) this.chat = [{ who: "bot", text: "Përshëndetje! Më pyet për vendet e lira, çmimin, rezervimin ose veturën tënde." }];
    el.innerHTML = `
      <h3>Asistenti i parkingut</h3>
      <div class="chat" id="chatLog">${this.chat.slice(-6).map((m) => `<p class="${m.who}">${m.text}</p>`).join("")}</div>
      <div class="chips">
        ${["Sa vende të lira ka?", "Vendi më i afërt", "Ku është vetura ime?", "Sa kushtojnë 3 orë?"].map((q) => `<button type="button" class="chip" data-q="${q}">${q}</button>`).join("")}
      </div>
      <form id="chatForm" class="chat-form"><input id="chatIn" maxlength="120" placeholder="Shkruaj pyetjen…" aria-label="Pyetja për asistentin"><button class="btn btn-primary btn-sm" type="submit">Dërgo</button></form>`;
    const ask = (q) => {
      q = q.trim();
      if (!q) return;
      this.chat.push({ who: "me", text: UI.esc(q) }, { who: "bot", text: Assistant.reply(q) });
      this.paintAssistant();
    };
    el.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => ask(b.dataset.q)));
    UI.$("chatForm").onsubmit = (e) => { e.preventDefault(); ask(UI.$("chatIn").value); };
    const log = UI.$("chatLog");
    log.scrollTop = log.scrollHeight;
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
            ? "Fatura e rezervimit s'është paguar — barriera e daljes nuk hapet pa pagesë."
            : mine ? "QR-kodi u verifikua: kur të largohesh, barriera e daljes hapet vetë për ty."
            : "Sapo sensori ta shohë veturën, vendi verifikohet dhe barriera e daljes hapet për ty."}</p>` : ""}
          <div class="sp-actions">
            ${due ? `<button class="btn btn-primary" id="spPay">Paguaj faturën ${UI.money(due.amount_cents)}</button>` : ""}
            <a class="btn${due ? "" : " btn-primary"}" href="#/find?key=${encodeURIComponent(key)}">Gjej veturën në hartë</a>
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
            ${due ? `<button class="btn btn-primary" id="spPay">Paguaj faturën ${UI.money(due.amount_cents)}</button>` : ""}
            ${st === "free" ? `<a class="btn btn-primary" href="#/reserve?key=${encodeURIComponent(key)}">Rezervo këtë vend</a>` : ""}
            <a class="btn" href="#/find?key=${encodeURIComponent(key)}">Shih vendin në hartë</a>
            <a class="btn btn-ghost" href="#/qr">Faturat e mia</a>
          </div>`;
      } else {
        const myRes = Data.myReservation(key) || (reservedHere() ? Data.reservationOf(key) : null);
        body = `
          ${claim ? `<div class="alert info">Shkruaj targën me të cilën është bërë rezervimi i këtij vendi.</div>` : ""}
          ${!claim && myRes ? `<div class="alert ${due ? "error" : "ok"}">${due
            ? "Ky është vendi yt i rezervuar, por fatura s'është paguar ende — pa pagesë barriera e daljes nuk hapet."
            : "Ky është vendi yt i rezervuar. Ruaje skanimin që të verifikohesh."}</div>` : ""}
          <div id="spAlert">${note ? `<div class="alert error">${UI.esc(note)}</div>` : ""}</div>
          <form id="spForm" novalidate>
            ${Who.html("sp", { ask: claim ? "A është kjo vetura e rezervimit?" : "A je me këtë veturë?" })}
            <button class="btn btn-primary btn-block btn-lg" id="spBtn" type="submit">✓ ${me ? "Po, ruaje vendin" : "Ruaje — parkova këtu"}</button>
          </form>
          ${due ? `<button class="btn btn-block mt" id="spPay" type="button">Paguaj faturën ${UI.money(due.amount_cents)}</button>` : ""}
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
        try { await API.leaveParking(key); UI.toast(`U largove nga ${key}`, "ok"); result = null; await Live.refreshAnd(true); paint(); }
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
          <div class="row-item"><span>Rruga nga hyrja</span><b>≈ ${meters} m · ${Math.max(1, Math.round(meters / 75))} min në këmbë</b></div>
        </div>
        ${mine && lot.id === "A" ? `<p class="hint mt${Data.myDue(key) ? " due" : ""}">${Data.myDue(key)
          ? "Fatura e rezervimit s'është paguar — barriera e daljes nuk hapet pa pagesë."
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
              <li>Zgjidh vendin dhe shtyp «Rezervo» — vendi mbahet për ty dhe del fatura.</li>
              <li>Paguaj faturën online: menjëherë, ose më vonë duke skanuar QR-në e saj. <b>Pa pagesë rampa nuk hapet.</b></li>
              <li>Parking 2–4: kur të mbërrish shtyp «Parko këtu» — rampa hapet me faturë të paguar.</li>
              <li>Parking 1 (maketa): vendi shfaqet me «R» në LCD; parko aty dhe skano QR-kodin e vendit. Kushdo tjetër që parkon aty merr njoftimin «ndërro vendin».</li>
            </ol>
          </div>
        </div>
      </div>`;

    const paintMine = () => {
      const el = UI.$("resMine");
      if (!el) return;
      const list = Data.mine.reservations;
      el.innerHTML = `
        <h3>Rezervimet e mia</h3>
        <div class="list-rows">
          ${list.length ? list.map((r) => {
            const tk = API.reservationTokenOf(r.key);
            const due = r.paid === false && r.amount_cents > 0;
            return `<div class="row-item"><span><b class="mono">${UI.esc(r.key)}</b> <span class="muted small">${UI.fmtDt(r.starts_at)}${r.until ? " – " + UI.hm(r.until) : " · pa orar"} · <span class="mono">${UI.esc(r.plate || "")}</span></span>
                ${r.amount_cents > 0 ? `<span class="muted small">· ${UI.money(r.amount_cents)}</span> <span class="badge ${due ? "occupied" : "free"}">${due ? "pa pagesë" : "e paguar"}</span>` : ""}</span>
              <span class="row-btns">${UI.badge(r.status === "active" ? "occupied" : "reserved")}
                ${due && tk ? `<button class="btn btn-sm btn-primary" data-pay="${UI.esc(r.key)}">Paguaj</button>` : ""}
                <a class="btn btn-sm" href="#/find?key=${encodeURIComponent(r.key)}">Rruga</a>
                ${tk ? `<a class="btn btn-sm" href="#/r/${encodeURIComponent(tk)}">Fatura</a>` : ""}
                ${r.status === "reserved" && (tk || API.store.visitor) ? `<button class="btn btn-sm btn-ghost" data-cancel="${UI.esc(r.key)}">Anulo</button>` : ""}</span></div>`;
          }).join("") : `<p class="muted small" style="padding:8px 0">Rezervimet e tua shfaqen këtu.</p>`}
        </div>`;
      el.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => Flow.payFor(b.dataset.pay)));
      el.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try { await API.cancelReserve(b.dataset.cancel); UI.toast("Rezervimi u anulua", "ok"); await Live.refreshAnd(true); }
        catch (e) { UI.toast(e.message, "error"); b.disabled = false; }
      }));
    };
    paintMine();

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
    const payable = due && ["reserved", "active", "completed"].includes(r.status);
    const ST = {
      reserved: ["reserved", "Rezervuar — në pritje të ardhjes"],
      active: ["occupied", "Aktiv — vetura është në parking"],
      completed: ["free", "Përfunduar — faleminderit!"],
      cancelled: ["unknown", "Anuluar"],
      expired: ["unknown", "Skaduar — rezervimi nuk u përdor në kohë"],
    }[r.status] || ["unknown", r.status];
    const payBadge = inv.amount_cents <= 0 ? `<span class="badge free">Falas</span>`
      : inv.paid ? `<span class="badge free">E paguar</span>`
      : payable ? `<span class="badge occupied">E papaguar</span>`
      : `<span class="badge unknown">E anuluar</span>`;
    const desc = inv.hours
      ? `${inv.hours} orë × ${UI.money(Math.round(inv.amount_cents / inv.hours))}`
      : "tarifë fikse · pa orar daljeje";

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
            <div class="price-line big"><span>Totali</span><b>${UI.money(inv.amount_cents)}</b></div>
          </div>
          ${payable ? `<button class="btn btn-primary btn-block btn-lg" id="btnPay" type="button">Paguaj online ${UI.money(inv.amount_cents)}</button>
            <p class="hint center mt due">Pa pagesë rampa nuk hapet${r.has_sensor ? " (barriera e daljes së maketës)" : ""}.</p>` : ""}
          ${inv.paid && inv.amount_cents > 0 && ["reserved", "active"].includes(r.status) ? `<div class="alert ok" style="margin-top:12px">✓ Fatura është paguar — rampa hapet për veturën tënde.</div>` : ""}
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
              ${r.status === "reserved" && !r.has_sensor && !due ? `<button class="btn btn-primary" id="btnCheckin">✓ Mbërrita — hap rampën</button>` : ""}
              ${r.status === "active" && !r.has_sensor ? `<button class="btn btn-danger" id="btnCheckout">Po dal — liro vendin</button>` : ""}
              ${["reserved", "active"].includes(r.status) ? `<a class="btn" href="#/find?key=${encodeURIComponent(r.key)}">Trego rrugën te vendi</a>` : ""}
              ${r.status === "reserved" ? `<button class="btn btn-ghost" id="btnCancelR">Anulo rezervimin</button>` : ""}
              ${["completed", "cancelled", "expired"].includes(r.status) ? `<a class="btn btn-primary" href="#/reserve">Rezervim i ri</a>` : ""}
            </div>
            ${r.status === "reserved" && !r.has_sensor && due ? `<p class="hint mt due">Paguaj faturën që të hapet rampa — pastaj shtyp «Mbërrita».</p>` : ""}
            ${r.has_sensor && r.status === "reserved" ? `<p class="hint mt">Maketa fizike: vendi shfaqet me «R» në LCD. ${due ? "Paguaj faturën — pa pagesë barriera e daljes nuk hapet." : "Parko në këtë vend dhe skano QR-kodin e tij — vetëm kështu verifikohesh dhe barriera e daljes hapet."}</p>` : ""}
            ${r.has_sensor && r.status === "active" ? `<p class="hint mt">Vetura është në vend dhe QR-kodi u skanua. ${due ? "Barriera e daljes hapet sapo të paguhet fatura." : "Rezervimi mbyllet vetë kur vetura largohet."}</p>` : ""}
            ${!r.has_sensor && r.status === "reserved" && !due ? `<p class="hint mt">Vendi mbahet për ty 2 orë nga ora e hyrjes. Kur të mbërrish, shtyp «Mbërrita».</p>` : ""}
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
    const co = UI.$("btnCheckout");
    if (co) co.onclick = () => act(() => API.reservationCheckout(token), "Check-out u krye — rrugë të mbarë!");
    const cx = UI.$("btnCancelR");
    if (cx) cx.onclick = () => act(() => API.reservationCancel(token), "Rezervimi u anulua");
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
          const unpaidDone = r.status === "completed" && r.invoice && !r.invoice.paid && r.invoice.amount_cents > 0;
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
          <div class="sp-actions mt"><button type="button" class="btn btn-primary" id="qrCam">Skano me kamerë</button>
          <label class="btn btn-ghost" for="qrImage">Lexo QR nga fotografia</label></div>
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
            <li>Ke rezervuar? Parko te vendi yt dhe skano QR-kodin e tij — me faturë të paguar dalja hapet.</li>
            <li>Vend i rezervuar nga dikush tjetër? Skanimi refuzohet: <b>ndërro vendin e parkimit</b>.</li>
          </ol>
        </div>
        <div class="card card-pad">
          <span class="kicker">Parking 2 · 3 · 4</span>
          <h3>QR-ja = fatura dhe pagesa online</h3>
          <p class="muted small">Këtu nuk ka QR te vendet. Kur rezervon, merr QR-në e faturës: e hap me telefon, e sheh shumën dhe e paguan online.</p>
          <ol class="steps mt">
            <li>Rezervo vendin nga harta ose te «Rezervo».</li>
            <li>Paguaj faturën menjëherë, ose skano QR-në e saj më vonë.</li>
            <li>Kur të mbërrish shtyp «Parko këtu» — <b>rampa hapet vetëm me faturë të paguar</b>.</li>
          </ol>
          <div class="sp-actions"><a class="btn btn-primary" href="#/reserve">Rezervo</a><a class="btn" href="#/map">Harta</a></div>
        </div>
      </div>
      <div class="page-head" style="margin-top:26px"><div><h3>Faturat e mia</h3><p>QR-kodet e rezervimeve të bëra nga kjo pajisje — hape faturën ose paguaje online.</p></div></div>
      <div id="qrInvoices"></div>
      <div class="card card-pad mt" id="qrMine"></div>`;

    // ParkSmart3D: lexo lokalisht vetëm kodet e vendeve dhe faturave.
    // Kthen false kur kodi nuk është i AutoParking-ut.
    const openCode = (text) => {
      const route = text.trim().split("#/").pop();
      if (/^r[/]rt_[a-f0-9]{64}$/.test(route)) location.hash = "#/" + route;
      else if (/^(p[/])?A-P[1-6]$/.test(route)) {
        UI.$("codeIn").value = route.split("/").pop();
        UI.$("codeForm").requestSubmit();
      } else {
        UI.$("codeAlert").textContent = "Ky kod nuk i përket një vendi ose fature AutoParking.";
        return false;
      }
      return true;
    };
    // Kamera live. Ndalet kur lexohet një kod, me butonin ose kur ndërrohet faqja.
    let camera = null;
    const stopCamera = async () => {
      const cam = camera;
      camera = null;
      window.removeEventListener("hashchange", stopCamera);
      if (UI.$("qrCam")) UI.$("qrCam").textContent = "Skano me kamerë";
      if (cam) try { await cam.stop(); cam.clear(); } catch { /* ishte ndalur */ }
    };
    UI.$("qrCam").onclick = async () => {
      if (camera) return stopCamera();
      const feedback = UI.$("codeAlert"), button = UI.$("qrCam");
      feedback.textContent = "";
      if (!navigator.mediaDevices?.getUserMedia) {
        feedback.textContent = "Kamera punon vetëm me HTTPS ose në localhost. Lexo QR-në nga një fotografi ose shkruaj kodin.";
        return;
      }
      button.disabled = true;
      const cam = new Html5Qrcode("photoReader");
      try {
        await cam.start({ facingMode: "environment" }, { fps: 8, qrbox: { width: 220, height: 220 } },
          (text) => { if (camera === cam && openCode(text)) stopCamera(); }, () => {});
        camera = cam;
        if (Router.stale(seq)) { stopCamera(); return; }
        window.addEventListener("hashchange", stopCamera);
        button.textContent = "Ndalo kamerën";
      } catch {
        feedback.textContent = "Kamera nuk u hap. Lejo kamerën në shfletues, lexo QR-në nga një fotografi ose shkruaj kodin.";
      } finally { button.disabled = false; }
    };
    UI.$("qrImage").onchange = async ({target}) => {
      const file = target.files[0];
      if (!file) return;
      const feedback = UI.$("codeAlert");
      await stopCamera();
      feedback.textContent = "Duke lexuar QR…";
      target.disabled = true;
      try {
        const reader = new Html5Qrcode("photoReader");
        const text = await reader.scanFile(file, false);
        if (Router.stale(seq)) return;
        openCode(text);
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
            <div class="inv-amount"><b>${UI.money(inv.amount_cents)}</b>
              <span class="badge ${due ? "occupied" : "free"}">${due ? "E papaguar" : inv.amount_cents > 0 ? "E paguar" : "Falas"}</span></div>
            ${due ? `<button class="btn btn-sm btn-primary" data-pay="${UI.esc(token)}" type="button">Paguaj</button>` : ""}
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
  await Data.refreshMine();
  Router.liveUpdate("state");
});

Data.loadFeatures = async () => {
  try { Data.features = (await API.features()).data; } catch { return; }
  Viewer.scene?.setFeatures(Data.features);
};
Data.loadFeatures();
// Pagesa e qëndrimit rritet me kohën: rifreskohet çdo minutë kur ka veturë të parkuar
setInterval(async () => {
  if (!Data.mine.parking.length || document.hidden) return;
  await Data.refreshMine().catch(() => {});
  Router.liveUpdate("state");
  Advisor.remind();
}, 60_000);

Theme.init();
Shell.init();
Account.renderCard();
Live.connect();

// Merr URL-në publike nga serveri (PUBLIC_BASE_URL) për kodet QR.
API.config()
  .then((c) => {
    UI.serverPublicUrl = (c?.public_base_url || "").replace(/\/+$/, "");
    if (c?.tariff && Number.isFinite(c.tariff.rate_cents)) UI.tariff = c.tariff;
    if (c?.pricing) UI.pricing = c.pricing;
  })
  .catch(() => { /* zhvillim lokal pa konfigurim — përdoret location.origin */ });
Router.go();

// Aplikacion i instalueshëm (PWA): faqe "pa lidhje" dhe buton instalimi
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch((e) => console.warn("PWA:", e.message));
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  const button = UI.$("installApp");
  button.hidden = false;
  button.onclick = async () => { button.hidden = true; await e.prompt(); };
});
window.addEventListener("appinstalled", () => { UI.$("installApp").hidden = true; });
