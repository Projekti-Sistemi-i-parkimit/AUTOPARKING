"use strict";

/* ============================================================
   Paneli administrativ — seksionet (korniza: admin/index.html + main.js).
   Shërbehet nga serveri i adminit, i ndarë nga faqja publike.
   - Hyrja përmes POST /api/admin/login (autentikimi real i backend-it).
   - Token-i Bearer ruhet nga API.store; RBAC-ja zbatohet nga serveri —
     UI vetëm fsheh seksionet që roli s'i përdor dot (jo si siguri).
   - Asnjë kredencial, çelës apo sekret s'është i koduar këtu.
   ============================================================ */

const Admin = (window.Admin = {
  section: "overview",

  /* ---------- Hyrja (faqe më vete — e vetmja gjë që shihet pa u kyçur) ---------- */
  site: { mode: "local", public_url: "" }, // nga /admin-site.json (main.js)
  // Me cilin server është lidhur ky panel — që të mos ngatërrohen fjalëkalimet
  serverNote() {
    if (this.site.mode !== "gateway") return "";
    const host = UI.esc(String(this.site.public_url || "").replace(/^https?:\/\//, ""));
    return `<div class="alert login-server">Ky panel është i lidhur me <b>serverin ONLINE</b> (${host}).
      Këtu vlen fjalëkalimi i atij serveri — jo ai i projektit në këtë kompjuter.</div>`;
  },

  async showLogin(message, { skipSetup = false } = {}) {
    UI.$("adminShell").hidden = true;
    const box = UI.$("loginScreen");
    box.hidden = false;
    // Hyrja e parë: s'ka ende llogari → përdoruesi e cakton vetë emrin dhe fjalëkalimin
    let firstRun = false;
    if (!skipSetup) { try { firstRun = !!(await API.adminSetupStatus()).needed; } catch { /* server i vjetër / pa lidhje */ } }
    if (API.store.admin && !API.store.admin.must_change_password) return; // u kyç ndërkohë
    if (firstRun) return this.showSetup();

    const remembered = API.store.rememberedUser;
    box.innerHTML = `
      <div class="card login-card">
        <div class="login-brand">
          <img class="brand-logo" src="assets/logo.png" alt="" width="46" height="46">
          <span><b>AutoParking</b><small>Paneli i adminit</small></span>
        </div>
        <h1>Hyrja e administratorit</h1>
        <p class="login-sub">Qasje vetëm për stafin e autorizuar. Të gjitha veprimet regjistrohen.</p>
        ${this.serverNote()}
        <div id="loginAlert">${message ? `<div class="alert error">${UI.esc(message)}</div>` : ""}</div>
        <form id="loginForm">
          <div class="field">
            <label for="lgUser">Emri i përdoruesit</label>
            <input id="lgUser" autocomplete="username" value="${UI.esc(remembered)}" required>
          </div>
          <div class="field">
            <label for="lgPass">Fjalëkalimi</label>
            <div class="pw-wrap">
              <input id="lgPass" type="password" autocomplete="current-password" required>
              <button type="button" class="pw-toggle" id="pwToggle" aria-label="Shfaq fjalëkalimin">👁</button>
            </div>
          </div>
          <div class="field checkbox-row">
            <input type="checkbox" id="lgRemember" ${remembered ? "checked" : ""}>
            <label for="lgRemember" style="margin:0">Mbaj mend emrin e përdoruesit</label>
          </div>
          <button class="btn btn-primary btn-block" id="lgBtn" type="submit">Kyçu</button>
        </form>
        <p class="login-foot">${this.site.mode === "gateway"
          ? "Fjalëkalimin e serverit online e ka ai që e ka hostuar."
          : `Serveri i administrimit në këtë kompjuter — i ndarë nga faqja publike.<br>
             E harrove fjalëkalimin? Mbylle serverin dhe ekzekuto <span class="mono">npm run admin:reset</span> te dosja <span class="mono">backend</span>.`}</p>
      </div>`;

    UI.$("pwToggle").onclick = () => {
      const p = UI.$("lgPass");
      p.type = p.type === "password" ? "text" : "password";
    };
    UI.$(remembered ? "lgPass" : "lgUser").focus();

    UI.$("loginForm").onsubmit = async (e) => {
      e.preventDefault();
      const username = UI.$("lgUser").value.trim();
      const password = UI.$("lgPass").value;
      if (!username || !password) return;
      const btn = UI.$("lgBtn");
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Duke u kyçur…`;
      try {
        const r = await API.adminLogin(username, password);
        API.store.rememberedUser = UI.$("lgRemember").checked ? username : "";
        if (r.must_change_password) {
          // Fjalëkalimi fillestar duhet ndryshuar para çdo veprimi tjetër
          btn.disabled = false; btn.textContent = "Kyçu";
          Admin.openChangePassword({ forced: true, currentPassword: password });
          return;
        }
        UI.toast(`Mirë se erdhe, ${username}!`, "ok");
        document.dispatchEvent(new CustomEvent("admin:changed"));
      } catch (err) {
        // Mesazh i njëjtë pavarësisht se cila fushë ishte gabim.
        UI.$("loginAlert").innerHTML = `<div class="alert error">${
          err.status === 401 ? "Kredencialet janë të pasakta." : UI.esc(err.message)
        }</div>`;
        btn.disabled = false; btn.textContent = "Kyçu";
      }
    };
  },

  /* ---------- Hyrja e parë: cakto emrin dhe fjalëkalimin ---------- */
  showSetup() {
    const box = UI.$("loginScreen");
    box.hidden = false;
    box.innerHTML = `
      <div class="card login-card">
        <div class="login-brand">
          <img class="brand-logo" src="assets/logo.png" alt="" width="46" height="46">
          <span><b>AutoParking</b><small>Paneli i adminit</small></span>
        </div>
        <h1>Mirë se erdhe — hyrja e parë</h1>
        <p class="login-sub">Ende s'ka llogari admini. Cakto vetë emrin e përdoruesit dhe fjalëkalimin — me këto do të kyçesh herën tjetër.</p>
        <div id="setupAlert"></div>
        <form id="setupForm">
          <div class="field">
            <label for="suUser">Emri i përdoruesit</label>
            <input id="suUser" autocomplete="username" value="admin" minlength="3" maxlength="50" required>
          </div>
          <div class="field">
            <label for="suPass">Fjalëkalimi (të paktën 8 karaktere)</label>
            <div class="pw-wrap">
              <input id="suPass" type="password" autocomplete="new-password" minlength="8" required>
              <button type="button" class="pw-toggle" id="suToggle" aria-label="Shfaq fjalëkalimin">👁</button>
            </div>
          </div>
          <div class="field">
            <label for="suPass2">Përsërite fjalëkalimin</label>
            <input id="suPass2" type="password" autocomplete="new-password" minlength="8" required>
          </div>
          <button class="btn btn-primary btn-block" id="suBtn" type="submit">Krijo llogarinë dhe hyr</button>
        </form>
        <p class="login-foot">Fjalëkalimi ruhet vetëm si hash në databazën e këtij kompjuteri. Shënoje diku — nuk shfaqet më.<br>
          <a href="#" id="suHaveLogin">Kam tashmë fjalëkalim (nga skedari .env) → kyçu</a></p>
      </div>`;
    UI.$("suHaveLogin").onclick = (e) => { e.preventDefault(); Admin.showLogin("", { skipSetup: true }); };

    UI.$("suToggle").onclick = () => {
      for (const id of ["suPass", "suPass2"]) { const p = UI.$(id); p.type = p.type === "password" ? "text" : "password"; }
    };
    UI.$("suPass").focus();

    UI.$("setupForm").onsubmit = async (e) => {
      e.preventDefault();
      const alertBox = UI.$("setupAlert");
      const username = UI.$("suUser").value.trim();
      const password = UI.$("suPass").value;
      if (password !== UI.$("suPass2").value) {
        alertBox.innerHTML = `<div class="alert error">Dy fjalëkalimet nuk përputhen.</div>`;
        return;
      }
      const btn = UI.$("suBtn");
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Duke krijuar…`;
      try {
        await API.adminSetup(username, password);
        API.store.rememberedUser = username;
        UI.toast(`Llogaria u krijua — mirë se erdhe, ${username}!`, "ok", 5000);
        document.dispatchEvent(new CustomEvent("admin:changed"));
      } catch (err) {
        if (err.status === 409) return Admin.showLogin("Llogaria e adminit ekziston tashmë — kyçu me të.");
        alertBox.innerHTML = `<div class="alert error">${UI.esc(err.message)}</div>`;
        btn.disabled = false; btn.textContent = "Krijo llogarinë dhe hyr";
      }
    };
  },

  async logout() {
    await API.adminLogout();
    UI.toast("U çkyçe me sukses");
    document.dispatchEvent(new CustomEvent("admin:changed"));
  },

  /* ---------- Ndryshimi i fjalëkalimit ---------- */
  // forced: hyrja e parë me fjalëkalim fillestar — serveri bllokon çdo
  // veprim tjetër derisa fjalëkalimi të ndryshohet.
  openChangePassword({ forced = false, currentPassword = "" } = {}) {
    UI.modal(`
      <h3>Ndrysho fjalëkalimin</h3>
      <p class="m-sub">${
        forced
          ? "Ky është fjalëkalimi fillestar — për siguri duhet ta ndryshoni para se të vazhdoni."
          : "Vendosni fjalëkalimin aktual dhe të riun (min. 8 karaktere)."
      }</p>
      <div id="cpAlert"></div>
      <form id="cpForm">
        <div class="field">
          <label for="cpCurrent">Fjalëkalimi aktual</label>
          <input id="cpCurrent" type="password" autocomplete="current-password"
                 value="${UI.esc(currentPassword)}" required>
        </div>
        <div class="field">
          <label for="cpNew">Fjalëkalimi i ri (min. 8 karaktere)</label>
          <input id="cpNew" type="password" autocomplete="new-password" minlength="8" required>
        </div>
        <div class="field">
          <label for="cpNew2">Përsërit fjalëkalimin e ri</label>
          <input id="cpNew2" type="password" autocomplete="new-password" minlength="8" required>
        </div>
        <button class="btn btn-primary btn-block" id="cpBtn" type="submit">Ruaj fjalëkalimin</button>
      </form>`);
    UI.$(currentPassword ? "cpNew" : "cpCurrent").focus();

    UI.$("cpForm").onsubmit = async (e) => {
      e.preventDefault();
      const alertBox = UI.$("cpAlert");
      const neu = UI.$("cpNew").value;
      if (neu !== UI.$("cpNew2").value) {
        alertBox.innerHTML = `<div class="alert error">Fjalëkalimet e reja nuk përputhen.</div>`;
        return;
      }
      const btn = UI.$("cpBtn");
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Duke ruajtur…`;
      try {
        await API.adminChangePassword(UI.$("cpCurrent").value, neu);
        UI.closeModal();
        UI.toast("Fjalëkalimi u ndryshua me sukses", "ok");
        document.dispatchEvent(new CustomEvent("admin:changed"));
      } catch (err) {
        alertBox.innerHTML = `<div class="alert error">${UI.esc(err.message)}</div>`;
        btn.disabled = false; btn.textContent = "Ruaj fjalëkalimin";
      }
    };
  },

  /* ---------- Menyja e panelit (vizatohet nga main.js) ---------- */
  NAV: [
    { id: "overview", label: "Qendra e kontrollit", icon: `<rect x="4" y="4" width="7" height="7" rx="1.500"/><rect x="13" y="4" width="7" height="7" rx="1.500"/><rect x="4" y="13" width="7" height="7" rx="1.500"/><rect x="13" y="13" width="7" height="7" rx="1.500"/>` },
    { id: "spots", label: "Vendet e parkimit", icon: `<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M10 16.500V8h3a2.500 2.500 0 0 1 0 5h-3"/>` },
    { id: "visitors", label: "Vizitorët", icon: `<circle cx="9" cy="9" r="3"/><path d="M3.500 19a5.500 5.500 0 0 1 11 0"/><circle cx="17" cy="10" r="2.300"/><path d="M16.500 14.600a4.500 4.500 0 0 1 4 4.400"/>` },
    { id: "reservations", label: "Rezervimet · Faturat", icon: `<rect x="4" y="5" width="16" height="15.500" rx="2.500"/><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4"/>` },
    { id: "qr", label: "QR-kodet (Parking 1)", icon: `<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.500v2.500H14zM18 18h2v2h-2zM18 14h2M14 19.500h1.500"/>` },
    { id: "sensors", label: "Sensorët", icon: `<circle cx="12" cy="12" r="2"/><path d="M8.500 8.500a5 5 0 0 0 0 7M15.500 8.500a5 5 0 0 1 0 7M5.600 5.600a9 9 0 0 0 0 12.800M18.400 5.600a9 9 0 0 1 0 12.800"/>` },
    { id: "arduino", label: "Lidhja Arduino", icon: `<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5"/>` },
    { id: "analytics", label: "Analitika · Raportet", icon: `<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6"/>` },
    { id: "pricing", label: "Çmimet · Oraret", icon: `<circle cx="12" cy="12" r="8.500"/><path d="M14.800 9.200a3.500 3.500 0 1 0 0 5.600M7.500 11h5M7.500 13.200h5"/>` },
    { id: "gate", label: "Kontrolli i barrierës", icon: `<path d="M6 21V8M6 10h14v4H6M10 10l-2 4M14 10l-2 4M18 10l-2 4"/>` },
    { sep: true, adminOnly: true },
    { id: "users", label: "Përdoruesit", adminOnly: true, icon: `<circle cx="12" cy="8" r="3.500"/><path d="M5 20a7 7 0 0 1 14 0"/>` },
    { id: "keys", label: "Çelësat API", adminOnly: true, icon: `<circle cx="8" cy="15" r="3.500"/><path d="M10.500 12.500 19 4M15.500 7.500 18 10M18 5l2 2"/>` },
    { id: "audit", label: "Audit Log", adminOnly: true, icon: `<path d="M7 3.500h8l3 3v14H7z"/><path d="M10 10h5M10 13.500h5M10 17h3"/>` },
    { sep: true },
    { id: "settings", label: "Cilësimet", icon: `<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100"/>` },
  ],
  // Seksionet që i sheh ky rol (RBAC-ja e vërtetë zbatohet nga serveri)
  navFor(role) { return this.NAV.filter((n) => !n.adminOnly || role === "admin"); },
  labelOf(id) { return this.NAV.find((n) => n.id === id)?.label || "Paneli i adminit"; },

  // Vizaton seksionin te #view. Kthen false kur sesioni s'është më i vlefshëm.
  async render(v, sub) {
    if (!API.store.admin) return false;
    // Verifiko që sesioni është ende i vlefshëm (skadimi trajtohet nga API).
    try { await API.adminMe(); } catch (e) {
      if (!API.store.admin) return false; // sesioni skadoi
      v.innerHTML = `<div class="alert error">${UI.esc(e.message)}</div>`; // p.sh. s'ka lidhje
      return true;
    }

    const me = API.store.admin;
    const allowed = this.navFor(me.role).filter((n) => n.id).map((n) => n.id);
    this.section = allowed.includes(sub) ? sub : allowed.includes(this.section) ? this.section : "overview";

    v.innerHTML = `<div id="adminContent"></div>`;
    const c = UI.$("adminContent");
    // Seksioni që di të rifreskohet vetë (pa u rivizatuar i gjithi) e vendos onLive
    this.onLive = null;
    try {
      await this.sections[this.section].call(this, c);
    } catch (e) {
      c.innerHTML = `<div class="alert error">${UI.esc(e.message)}</div>`;
    }
    return true;
  },

  /* ---------- Seksionet ---------- */
  sections: {
    /* === Përmbledhja === */
    async overview(c) {
      const [stats, state, sensors, events, barrier] = await Promise.all([
        API.stats(), API.state(), API.sensors(), API.gateEvents({ limit: 6 }), API.barrier(),
      ]);
      const offline = sensors.data.filter((s) => s.sensor_ok === false || s.status === "unknown").length;
      const activeSessions = state.sessions.filter((s) => !s.end).length;
      // Gjendja REALE sipas parkingut: vendi i lirë por i rezervuar numërohet
      // "rezervuar" (jo "i lirë"), njësoj si në hartë dhe në LCD.
      Data.state = state;
      const lots = Object.values(LOTS).map((lot) => ({ lot, c: Data.lotCounts(lot.id) }));
      const sum = (k) => lots.reduce((n, x) => n + x.c[k], 0);
      const tot = { total: sum("total"), free: sum("free"), occupied: sum("occupied"), reserved: sum("reserved"), unknown: sum("unknown") };
      const num = (n, cls) => `<span class="num ${n ? cls : "zero"}">${n}</span>`;
      const gatesNow = barrier.gates || { in: barrier.status, out: barrier.status };
      const gateBadge = (g, name) => `<span class="badge ${gatesNow[g]}">${name}: ${gatesNow[g] === "open" ? "e hapur" : gatesNow[g] === "closed" ? "e mbyllur" : "gabim"}</span>`;
      const EV = { entry: ["entry", "Hyrje"], exit: ["exit", "Dalje"], denied: ["closed", "Refuzuar"], full: ["error", "Plot"] };
      const uniqueVisitors = new Set(state.sessions.map((s) => s.plate).filter((p) => p !== "-")).size;

      c.innerHTML = `
        <div class="page-head"><div><h1>Përmbledhja</h1><p>Gjendja e sistemit në kohë reale.</p></div>
          <span class="gate-pair">${gateBadge("in", "Hyrja")}${gateBadge("out", "Dalja")}</span></div>
        <div class="stats-grid">
          <div class="card stat-card"><span class="s-label">Vende gjithsej</span><span class="s-value">${tot.total}</span><span class="s-icon">🅿️</span></div>
          <div class="card stat-card c-free"><span class="s-label">Të lira</span><span class="s-value">${tot.free}</span><span class="s-icon">✓</span></div>
          <div class="card stat-card c-occ"><span class="s-label">Të zëna</span><span class="s-value">${tot.occupied}</span><span class="s-icon">🚗</span></div>
          <div class="card stat-card c-warn"><span class="s-label">Të rezervuara</span><span class="s-value">${tot.reserved}</span><span class="s-icon">🕒</span></div>
          <div class="card stat-card c-off"><span class="s-label">Pa sinjal</span><span class="s-value">${tot.unknown}</span><span class="s-sub">${offline} sensorë offline</span><span class="s-icon">📡</span></div>
          <div class="card stat-card"><span class="s-label">Qëndrime aktive</span><span class="s-value">${activeSessions}</span><span class="s-icon">⏱</span></div>
          <div class="card stat-card"><span class="s-label">Vizitorë gjithsej</span><span class="s-value">${uniqueVisitors}</span><span class="s-icon">👥</span></div>
        </div>
        <div class="card mt">
          <div class="card-bar"><h2>Gjendja sipas parkingut<small>live — e njëjta gjendje si në hartë dhe në LCD-në e maketës</small></h2></div>
          <div class="table-scroll"><table class="lot-table">
            <thead><tr><th>Parkingu</th><th>Gjithsej</th><th>Të lira</th><th>Të zëna</th><th>Rezervuar</th><th>Pa sinjal</th><th>Zënia</th></tr></thead>
            <tbody>${lots.map(({ lot, c }) => {
              const bar = (c) => {
                const w = (n) => (c.total ? (n / c.total) * 100 : 0).toFixed(1);
                return `<div class="lt-bar" title="${c.occupied} të zëna · ${c.reserved} rezervuar · ${c.free} të lira">
                  <i class="o" style="width:${w(c.occupied)}%"></i><i class="r" style="width:${w(c.reserved)}%"></i><i class="f" style="width:${w(c.free)}%"></i></div>`;
              };
              const cells = (c) => `<td><b>${c.total}</b></td><td>${num(c.free, "free")}</td><td>${num(c.occupied, "occupied")}</td>
                <td>${num(c.reserved, "reserved")}</td><td>${num(c.unknown, "unknown")}</td><td>${bar(c)}</td>`;
              // Ndërtesa me kate: një rresht për çdo kat (klikimi hap vendet e atij kati)
              const floors = lot.floors > 1 ? Array.from({ length: lot.floors }, (_, level) => {
                const fc = { total: 0, free: 0, occupied: 0, reserved: 0, unknown: 0 };
                for (const key of ParkGeo.keys(lot.id, level)) { fc.total++; fc[Data.displayStatus(key)]++; }
                return `<tr class="lt-sub" data-open-lot="${lot.id}" data-open-level="${level}" tabindex="0" title="Shiko vendet e Katit ${level + 1}">
                  <td><span class="muted">↳ Kati ${level + 1}</span></td>${cells(fc)}</tr>`;
              }).join("") : "";
              return `<tr data-open-lot="${lot.id}" tabindex="0" title="Shiko vendet e ${lot.name}">
                <td><b>${lot.name}</b> <span class="muted small">· ${lot.title}</span></td>${cells(c)}
              </tr>${floors}`;
            }).join("")}
            <tr><td><b>Gjithsej</b></td><td><b>${tot.total}</b></td><td>${num(tot.free, "free")}</td><td>${num(tot.occupied, "occupied")}</td>
              <td>${num(tot.reserved, "reserved")}</td><td>${num(tot.unknown, "unknown")}</td><td></td></tr>
            </tbody>
          </table></div>
        </div>
        <div class="grid-3 mt">
          <div class="card card-pad">
            <h3>Zënia (${stats.occupancy_pct}%)</h3>
            <div class="ring" style="--p:${stats.occupancy_pct}"><div><span><b>${stats.occupancy_pct}%</b><small>e zënë</small></span></div></div>
            <div class="bars">${Object.keys(LOTS).map((k) => {
              const sp = Object.entries(state.spots).filter(([key]) => key.startsWith(k + "-"));
              const occ = sp.filter(([, s]) => s.status === "occupied").length;
              const known = sp.filter(([, s]) => s.status !== "unknown").length;
              const pct = known ? Math.round((occ / known) * 100) : 0;
              return `<div class="bar-row"><span>${LOTS[k].name}</span><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div><b>${pct}%</b></div>`;
            }).join("")}</div>
          </div>
          <div class="card card-pad">
            <h3>Aktiviteti i fundit i vizitorëve</h3>
            <div class="list-rows">${state.sessions.slice(0, 7).map((s) => `
              <div class="row-item"><span>${UI.esc(s.name)} · <b>${UI.esc(s.key)}</b></span>
              <span class="muted small">${UI.fmtDur((s.end || Date.now()) - s.start)}${s.end ? "" : " ●"}</span></div>`).join("") ||
              `<p class="muted small">Ende pa aktivitet.</p>`}</div>
          </div>
          <div class="card card-pad">
            <h3>Hyrje / dalje të fundit</h3>
            <div class="list-rows">${events.data.map((e) => `
              <div class="row-item"><span><span class="badge ${(EV[e.type] || EV.entry)[0]}">${(EV[e.type] || [0, UI.esc(e.type)])[1]}</span>
              ${e.details ? `<span class="mono small">${UI.esc(e.details)}</span>` : ""}${e.plate ? ` <span class="mono small">${UI.esc(e.plate)}</span>` : ""}</span>
              <span class="muted small">${UI.fmtDt(e.created_at)}</span></div>`).join("") ||
              `<p class="muted small">Ende pa ngjarje.</p>`}</div>
            <h3 class="mt">Sensorët</h3>
            <div class="list-rows">${sensors.data.map((s) => `
              <div class="row-item"><span class="mono">${UI.esc(s.spot_key)}</span>
              <span>${s.sensor_ok === false || s.status === "unknown" ? `<span class="badge unknown">Offline</span>` : `<span class="badge free">OK</span>`}</span></div>`).join("")}</div>
          </div>
        </div>`;

      // Klikimi mbi një parking (ose kat) hap "Vendet e parkimit" të filtruara për të
      c.querySelectorAll("[data-open-lot]").forEach((tr) => {
        const open = () => {
          Object.assign(Admin.spotsView.f, {
            lot: tr.dataset.openLot, level: tr.dataset.openLevel ?? "", lane: "", status: "", q: "", page: 1,
          });
          location.hash = "#/spots";
        };
        tr.onclick = open;
        tr.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
      });
    },

    /* === Vendet e Parkimit ===
       390 vende në 4 parkingje: merren të gjitha njëherësh dhe filtrohen në
       shfletues, prandaj kërkimi dhe filtrat (parkingu, kati, korsia, statusi)
       punojnë mbi TË GJITHA vendet — jo vetëm mbi faqen e hapur. Dy pamje:
       tabelë me faqe dhe hartë sipas korsive. Logjika: Admin.spotsView. */
    async spots(c) {
      await Admin.spotsView.open(c);
    },

    /* === Vizitorët: llogaritë + qëndrimet === */
    // Parkingjet e mëdha kanë qindra vetura njëkohësisht: lista "Në parking
    // tani" ka kërkim (targë, emër, vend), filtër sipas parkingut dhe faqe.
    async visitors(c) {
      const V = Admin.visitorsView;
      let state, acc;
      const load = async () => { [state, acc] = await Promise.all([API.state(), API.adminVisitors()]); };
      await load();

      const head = `<thead><tr><th>Emri</th><th>Targa</th><th>Vendi</th><th>QR-kodi</th><th>Hyri</th><th>Kohëzgjatja</th></tr></thead>`;
      const row = (s) => `
        <tr><td>${UI.esc(s.name || "Vizitor")}</td><td class="mono">${UI.esc(s.plate)}</td>
        <td><span class="mono"><b>${UI.esc(s.key)}</b></span> <span class="muted small">${UI.esc(Admin.placeOf(s.key))}</span></td>
        <td>${s.key.startsWith("A-") ? `<span class="badge ${s.verified ? "free" : "reserved"}">${s.verified ? "QR ✓" : "pa QR"}</span>` : `<span class="muted small">online</span>`}</td>
        <td class="muted small">${UI.fmtDt(s.start)}</td>
        <td>${s.end ? `<span class="muted small">${UI.fmtDur(s.end - s.start)}</span>` : `<b>${UI.fmtDur(Date.now() - s.start)}</b> <span class="badge active">Aktiv</span>`}</td></tr>`;

      c.innerHTML = `
        <div class="page-head"><div><h1>Vizitorët</h1><p id="vSub"></p></div></div>
        <div class="card">
          <div class="card-bar">
            <h2>Në parking tani<small>Në Parking 1, "pa QR" = barriera e daljes nuk hapet</small></h2>
            <div class="filters">
              <input id="vSearch" type="search" placeholder="Kërko targën, emrin ose vendin…" value="${UI.esc(V.q)}" aria-label="Kërko veturën">
              <select id="vLot" aria-label="Parkingu">
                <option value="">Të gjitha parkingjet</option>
                ${Object.values(LOTS).map((l) => `<option value="${l.id}" ${V.lot === l.id ? "selected" : ""}>${l.name}</option>`).join("")}
              </select>
            </div>
          </div>
          <div id="vOpen"></div>
        </div>
        <div class="card mt">
          <div class="card-bar"><h2>Llogaritë e regjistruara<small>emër (opsional) · telefon · targë</small></h2></div>
          <div id="vAcc"></div>
        </div>
        <div class="card mt">
          <div class="card-bar"><h2>Historiku i qëndrimeve<small>qëndrimet e mbyllura së fundi</small></h2></div>
          <div id="vDone"></div>
        </div>`;

      const paint = () => {
        const open = state.sessions.filter((s) => !s.end);
        const done = state.sessions.filter((s) => s.end);
        const q = V.q.trim().toUpperCase();
        const shown = open.filter((s) => (!V.lot || s.key.startsWith(V.lot + "-")) &&
          (!q || `${s.plate} ${s.name || ""} ${s.key}`.toUpperCase().includes(q)));
        const pg = Admin.pageOf(shown, V.page, V.size);
        V.page = pg.page;
        UI.$("vSub").textContent = `${acc.data.length} llogari · ${open.length} vetura në parking tani.`;
        UI.$("vOpen").innerHTML = `
          <div class="table-wrap"><table class="tbl">${head}
            <tbody>${pg.rows.map(row).join("") || `<tr><td colspan="6" class="tbl-empty">${open.length ? "Asnjë veturë nuk përputhet me kërkimin." : "Askush në parking për momentin."}</td></tr>`}</tbody>
          </table></div>
          ${shown.length > V.size || V.size !== 20 ? Admin.pagerHtml(pg, V.size, [20, 50, 100]) : ""}`;
        UI.$("vAcc").innerHTML = `
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Emri</th><th>Telefoni</th><th>Targa</th><th>I parkuar te</th><th>Regjistruar</th></tr></thead>
            <tbody>${acc.data.map((v) => `
              <tr><td>${UI.esc(v.name || "—")}</td><td class="mono">${UI.esc(v.phone)}</td><td class="mono"><b>${UI.esc(v.plate)}</b></td>
              <td class="mono">${v.parked_at ? UI.esc(v.parked_at) : `<span class="muted">—</span>`}</td>
              <td class="muted small">${UI.fmtDt(v.created_at)}</td></tr>`).join("") ||
              `<tr><td colspan="5" class="tbl-empty">Ende pa llogari.</td></tr>`}</tbody>
          </table></div>`;
        UI.$("vDone").innerHTML = `
          <div class="table-wrap"><table class="tbl">${head}
            <tbody>${done.slice(0, 20).map(row).join("") || `<tr><td colspan="6" class="tbl-empty">Ende pa historik.</td></tr>`}</tbody>
          </table></div>`;
      };

      let typing;
      UI.$("vSearch").oninput = (e) => { clearTimeout(typing); typing = setTimeout(() => { V.q = e.target.value; V.page = 1; paint(); }, 220); };
      UI.$("vLot").onchange = (e) => { V.lot = e.target.value; V.page = 1; paint(); };
      UI.$("vOpen").onclick = (e) => { const b = e.target.closest("[data-pg]"); if (b) { V.page = +b.dataset.pg; paint(); } };
      UI.$("vOpen").onchange = (e) => { if (e.target.matches("[data-size]")) { V.size = +e.target.value; V.page = 1; paint(); } };
      // Live: vetëm të dhënat — fusha e kërkimit nuk preket
      Admin.onLive = async () => {
        try { await load(); } catch { return; }
        if (c.isConnected && UI.$("vOpen")) paint();
      };
      paint();
    },

    /* === Rezervimet === */
    async reservations(c) {
      const [r, inv] = await Promise.all([API.adminReservations(), API.adminInvoices()]);
      const t = inv.totals;
      const R = Admin.resView, pg = Admin.pageOf(r.data, R.page, R.size);
      R.page = pg.page;
      const payCell = (x) => !(x.amount_cents > 0) ? `<span class="muted small">falas</span>`
        : x.paid ? `<span class="badge free">E paguar</span> <span class="muted small">${UI.esc(UI.PAY_METHOD[x.pay_method] || "")}</span>`
        : `<span class="badge occupied">E papaguar</span>`;
      c.innerHTML = `
        <div class="page-head"><div><h1>Rezervimet dhe faturat</h1>
          <p>${r.data.length} rezervime në fuqi. Çdo rezervim ka faturë që paguhet online me QR — pa pagesë rampa nuk hapet.</p></div></div>
        <div class="grid-3">
          <div class="card stat-card c-free"><span class="s-label">Të arkëtuara</span><span class="s-value">${UI.money(t.paid_cents)}</span><span class="s-sub">${t.paid_count} fatura të paguara</span><span class="s-icon">✓</span></div>
          <div class="card stat-card c-occ"><span class="s-label">Të papaguara</span><span class="s-value">${UI.money(t.due_cents)}</span><span class="s-sub">${t.due_count} fatura në pritje</span><span class="s-icon">🕒</span></div>
          <div class="card stat-card"><span class="s-label">Tarifa</span><span class="s-value">${UI.money(UI.tariff.rate_cents)}<small> / orë</small></span><span class="s-sub">${UI.money(UI.tariff.open_cents)} fikse pa orar daljeje</span><span class="s-icon">€</span></div>
        </div>
        <div class="card mt">
          <div class="card-bar"><h2>Rezervimet në fuqi<small>në pritje ose me veturën brenda</small></h2></div>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Vendi</th><th>Emri</th><th>Telefoni</th><th>Targa</th><th>Nga</th><th>Deri në</th><th>Statusi</th><th>Fatura</th><th>Pagesa</th><th></th></tr></thead>
            <tbody>${pg.rows.map((x) => `
              <tr><td class="mono"><b>${UI.esc(x.key)}</b></td><td>${UI.esc(x.name || "—")}</td>
              <td class="mono">${UI.esc(x.phone || "—")}</td><td class="mono">${UI.esc(x.plate)}</td>
              <td class="muted small">${UI.fmtDt(x.starts_at)}</td><td><b>${x.until ? UI.fmtDt(x.until) : "pa orar"}</b></td>
              <td>${x.status === "active" ? `<span class="badge active">Në parking</span>` : UI.badge("reserved")}</td>
              <td><b>${UI.money(x.amount_cents)}</b> <span class="mono small muted">${UI.esc(x.invoice_no || "")}</span></td>
              <td>${payCell(x)}</td>
              <td>${x.amount_cents > 0 && !x.paid ? `<button class="btn btn-sm" data-cash="${x.id}" data-label="${UI.esc(x.key)} · ${UI.money(x.amount_cents)}">Pagoi kesh</button>` : ""}</td></tr>`).join("") ||
              `<tr><td colspan="10" class="tbl-empty">S'ka rezervime në fuqi.</td></tr>`}</tbody>
          </table></div>
          ${r.data.length > R.size || R.size !== 20 ? `<div id="resPager">${Admin.pagerHtml(pg, R.size, [20, 50, 100])}</div>` : ""}
        </div>
        <div class="card mt">
          <div class="card-bar"><h2>Faturat e fundit<small>100 të fundit — të gjitha parkingjet</small></h2></div>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Fatura</th><th>Vendi</th><th>Targa</th><th>Lëshuar</th><th>Shuma</th><th>Pagesa</th><th>Paguar më</th></tr></thead>
            <tbody>${inv.data.map((x) => `
              <tr><td class="mono">${UI.esc(x.invoice_no || "—")}</td><td class="mono"><b>${UI.esc(x.key)}</b></td>
              <td class="mono">${UI.esc(x.plate)}</td><td class="muted small">${UI.fmtDt(x.created_at)}</td>
              <td><b>${UI.money(x.amount_cents)}</b></td>
              <td>${x.paid ? payCell(x) : ["reserved", "active"].includes(x.status) ? payCell(x) : `<span class="badge unknown">${x.status === "completed" ? "Pa pagesë" : "E anuluar"}</span>`}</td>
              <td class="muted small">${x.paid_at ? UI.fmtDt(x.paid_at) : "—"}</td></tr>`).join("") ||
              `<tr><td colspan="7" class="tbl-empty">Ende s'ka fatura.</td></tr>`}</tbody>
          </table></div>
        </div>
        <p class="muted small mt">Pagesa online është demonstruese (simulim). «Pagoi kesh» e shënon faturën të paguar te sporteli dhe hap rampën për atë veturë. Anulimi i rezervimit bëhet vetëm nga vetë vizitori.</p>`;
      const pager = UI.$("resPager");
      if (pager) {
        pager.onclick = (e) => { const b = e.target.closest("[data-pg]"); if (b) { R.page = +b.dataset.pg; Admin.sections.reservations.call(Admin, c); } };
        pager.onchange = (e) => { if (e.target.matches("[data-size]")) { R.size = +e.target.value; R.page = 1; Admin.sections.reservations.call(Admin, c); } };
      }
      c.querySelectorAll("[data-cash]").forEach((b) => (b.onclick = async () => {
        if (!confirm(`Të shënohet e paguar kesh fatura për ${b.dataset.label}?`)) return;
        b.disabled = true;
        try { await API.adminPayReservation(b.dataset.cash); UI.toast("Fatura u shënua e paguar (kesh)", "ok"); Admin.sections.reservations.call(Admin, c); }
        catch (e) { UI.toast(e.message, "error"); b.disabled = false; }
      }));
    },

    /* === Menaxhimi i QR: fleta për printim === */
    async qr(c) {
      // QR te vendet ka VETËM Parking 1 (maketa fizike). Te Parking 2–4 QR-ja
      // është fatura e rezervimit — e merr vetë shoferi kur rezervon.
      const lot = LOTS.A;
      let net = { lan_urls: [] };
      try { net = await API.adminNetwork(); } catch { /* opsionale */ }
      const base = UI.qrBase();
      const isLocal = /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(base);
      const total = ParkGeo.total(lot);
      const keys = Array.from({ length: total }, (_, i) => `${lot.id}-P${i + 1}`);

      c.innerHTML = `
        <div class="page-head"><div><h1>QR-kodet e vendeve · Parking 1</h1>
          <p>Printoji dhe ngjiti te 6 vendet e maketës. Shoferi e skanon kodin kur parkon — pa skanim dhe verifikim, barriera e daljes nuk hapet.</p></div>
          <button class="btn btn-primary" id="qrPrint">🖨 Printo ${total} QR-kodet</button></div>

        <div class="card card-pad">
          <h3>1 · Adresa që hapin telefonat</h3>
          ${isLocal ? `<div class="alert error">⚠ QR-kodet po gjenerohen me <b>${UI.esc(base)}</b>. Telefonat s'e hapin dot "localhost" — zgjidh adresën e rrjetit më poshtë (telefoni dhe kompjuteri në të njëjtin Wi-Fi).</div>`
            : `<div class="alert ok">QR-kodet hapin: <b>${UI.esc(base)}</b></div>`}
          <div class="qr-url-row">
            <input id="qrBaseIn" placeholder="p.sh. http://192.168.1.50:3000" value="${UI.esc(localStorage.getItem("pi_public_url") || "")}" aria-label="Adresa bazë për QR-kodet">
            <button class="btn" id="qrBaseSave">Ruaj</button>
            ${(net.public_base_url ? [] : net.lan_urls).map((u) => `<button class="btn btn-ghost btn-sm" data-lan="${UI.esc(u)}">Përdor ${UI.esc(u)}</button>`).join("")}
          </div>
          <p class="hint" style="margin-top:8px">Bosh = përdoret PUBLIC_BASE_URL e serverit ose adresa e faqes publike. Nëse ndryshon adresa, QR-kodet duhen printuar sërish.</p>
        </div>

        <div class="card mt">
          <div class="card-bar">
            <h2>2 · ${lot.name} — ${total} QR-kode<small>Maketa fizike: një kod për secilin nga 6 vendet me sensor</small></h2>
          </div>
          <div class="card-pad print-area">
            <div class="qr-sheet">
              ${keys.map((key) => `
                <div class="qr-print-card">
                  <div class="qp-top">AutoParking · ${lot.name}</div>
                  <div class="qp-key">${key}</div>
                  <div class="qp-qr">${UI.qrSvg(UI.spotUrl(key), 4)}</div>
                  <div class="qp-how">📱 Skano kur të parkosh — pa skanim barriera s'hapet</div>
                  <div class="qp-url">${UI.esc(UI.spotUrl(key))}</div>
                </div>`).join("")}
            </div>
          </div>
        </div>

        <div class="card card-pad mt">
          <h3>3 · Parking 2 · 3 · 4 — QR vetëm për faturën dhe pagesën</h3>
          <p class="muted small">Këto parkingje nuk kanë QR te vendet. Kur shoferi rezervon, merr QR-në e <b>faturës</b>: e hap me telefon, e sheh shumën dhe e paguan online.
            Pa pagesë rampa nuk hapet. Faturat dhe pagesat i sheh te <a href="#/reservations">Rezervimet dhe faturat</a>.</p>
        </div>`;

      UI.$("qrPrint").onclick = () => window.print();
      const setBase = (v) => {
        v = String(v || "").trim().replace(/\/+$/, "");
        if (v) localStorage.setItem("pi_public_url", v); else localStorage.removeItem("pi_public_url");
        Admin.sections.qr.call(Admin, c);
      };
      UI.$("qrBaseSave").onclick = () => setBase(UI.$("qrBaseIn").value);
      c.querySelectorAll("[data-lan]").forEach((b) => (b.onclick = () => setBase(b.dataset.lan)));
    },

    /* === Sensorët === */
    async sensors(c) {
      const r = await API.sensors();
      c.innerHTML = `
        <div class="page-head"><div><h1>Sensorët</h1><p>6 sensorët HC-SR04 të vendeve të Parking 1 (maketa me Arduino).</p></div></div>
        <div class="card">
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Sensori</th><th>Vendi</th><th>Distanca</th><th>Shëndeti</th><th>Matja e fundit</th><th>Statusi</th><th></th></tr></thead>
            <tbody>${r.data.map((s, i) => `
              <tr>
                <td class="mono">HC-SR04 #${i + 1}</td>
                <td class="mono"><b>${UI.esc(s.spot_key)}</b></td>
                <td>${s.distance_cm != null ? `<b>${s.distance_cm.toFixed(1)} cm</b>` : "—"}</td>
                <td>${s.sensor_ok == null ? `<span class="badge unknown">Pa matje ende</span>`
                     : s.sensor_ok ? `<span class="badge free">Shëndoshë</span>`
                     : `<span class="badge occupied">Pa echo</span>`}</td>
                <td class="muted small">${UI.fmtDt(s.last_reading_at)}</td>
                <td>${UI.badge(s.status)}</td>
                <td><button class="btn btn-sm" data-hist="${s.spot_key}">Historiku</button></td>
              </tr>`).join("") || `<tr><td colspan="7" class="tbl-empty">S'ka sensorë të konfiguruar.</td></tr>`}</tbody>
          </table></div>
        </div>
        <div class="card card-pad mt" id="histCard" hidden>
          <h3 id="histTitle"></h3>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Distanca</th><th>Statusi</th><th>Sensor OK</th><th>Koha</th></tr></thead>
            <tbody id="histBody"></tbody>
          </table></div>
        </div>`;
      c.querySelectorAll("[data-hist]").forEach((b) => (b.onclick = async () => {
        const key = b.dataset.hist;
        const h = await API.readings(key, { limit: 15 });
        UI.$("histCard").hidden = false;
        UI.$("histTitle").textContent = `Matjet e fundit — ${key} (${h.total} gjithsej)`;
        UI.$("histBody").innerHTML = h.data.map((x) => `
          <tr><td>${x.distance_cm != null ? x.distance_cm.toFixed(1) + " cm" : "—"}</td>
          <td>${UI.badge(x.status)}</td><td>${x.sensor_ok ? "✓" : "✗"}</td>
          <td class="muted small">${UI.fmtDt(x.created_at)}</td></tr>`).join("");
        UI.$("histCard").scrollIntoView({ behavior: "smooth" });
      }));
    },

    /* === Lidhja Arduino === */
    async arduino(c) {
      const supported = SerialBridge.supported();
      c.innerHTML = `
        <div class="page-head"><div><h1>Lidhja Arduino</h1><p>Ura USB ⇄ webfaqe: sensorët vijnë te serveri, skanimet e QR-kodeve shkojnë te Arduino. Mbaje këtë faqe hapur në kompjuterin e lidhur me Arduino.</p></div></div>
        ${supported ? "" : `<div class="alert error">Ky shfletues s'e mbështet Web Serial API — përdor Chrome ose Edge në desktop.</div>`}
        <div class="grid-2">
          <div class="card card-pad">
            <h3>Lidhja USB</h3>
            <div class="list-rows" style="margin-bottom:14px">
              <div class="row-item"><span>Gjendja</span><b id="serStatus">${SerialBridge.isConnected() ? "I lidhur" : "I shkëputur"}</b></div>
              <div class="row-item"><span>Shpejtësia</span><span class="mono small">115200 baud</span></div>
              <div class="row-item"><span>Firmware</span><span class="mono small" id="fwName">${UI.esc(SerialBridge.firmware || "arduino/parkimi-8-sensore")}</span></div>
              <div class="row-item"><span>Demo</span><b id="demoStatus">${SerialBridge.isDemo() ? "Aktiv (simulim)" : "Joaktiv"}</b></div>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <button class="btn btn-primary" id="serConnect" ${!supported || SerialBridge.isConnected() ? "disabled" : ""}>Lidh USB</button>
              <button class="btn" id="serDisconnect" ${SerialBridge.isConnected() ? "" : "disabled"}>Shkëput</button>
              <button class="btn ${SerialBridge.isDemo() ? "btn-danger" : ""}" id="demoToggle">${SerialBridge.isDemo() ? "Ndalo demon" : "Fillo demon"}</button>
            </div>
            <div class="field mt">
              <label for="bridgeKey">Çelësi API i urës (ruhet vetëm në këtë pajisje)</label>
              <div class="pw-wrap">
                <input id="bridgeKey" type="password" autocomplete="off" value="${UI.esc(API.store.bridgeKey)}" placeholder="pk_…">
                <button type="button" class="pw-toggle" id="bkToggle">👁</button>
              </div>
              <div class="hint">Gjenerohet me "npm run seed" ose te seksioni "Çelësat API". Mos e publiko askund.</div>
            </div>
          </div>
          <div class="card card-pad">
            <h3>Log serial</h3>
            <div class="log-box" id="serLog">Në pritje…</div>
            <p class="muted small mt">Legjenda: <span class="mono">P3■✓</span> i zënë, QR i skanuar · <span class="mono">P3■?</span> i zënë pa QR (barriera s'hapet) · <span class="mono">□</span> i lirë · <span class="mono">×</span> sensor pa sinjal · <span class="mono">Hyrja●</span> veturë para barrierës.</p>
            <p class="muted small">Komandat drejt Arduino-s: <span class="mono">S3</span> QR i vendit 3 u pranua · <span class="mono">X3</span> QR i refuzuar (vend i rezervuar → LCD «Ndërro vendin!») · <span class="mono">M101000</span> vendet e verifikuara · <span class="mono">R012030</span> rezervimet (1 e paguar, 2 e papaguar, 3 rezervuesi në vend pa pagesë) · <span class="mono">P3</span> fatura u pagua · <span class="mono">O</span>/<span class="mono">I</span>/<span class="mono">C</span> barrierat nga admini.</p>
          </div>
        </div>

        <div class="card mt">
          <div class="card-bar"><h2>Diagnostika e maketës<small id="diagAge">të dhëna live nga Arduino — 8 sensorët, LCD-ja dhe veturat në lëvizje</small></h2></div>
          <div class="card-pad">
            <div class="diag-grid" id="diagGrid"></div>
            <div class="list-rows mt" id="diagRows"></div>
          </div>
        </div>

        <div class="card card-pad mt">
          <h3>Si punon maketa</h3>
          <ol class="steps-list">
            <li><b>Hyrja</b> — vetura para sensorit të hyrjes: barriera hapet kur ka vend; LCD-ja sugjeron një vend të lirë.</li>
            <li><b>Parkimi + QR</b> — shoferi parkon dhe skanon QR-kodin e ngjitur te vendi. Vetëm skanimi e verifikon veturën (sensori vetëm e sheh që vendi u zu).</li>
            <li><b>Dalja</b> — kur vetura e lë vendin dhe afrohet te sensori i daljes, barriera hapet vetëm nëse vendi i saj ishte i verifikuar. Përndryshe LCD: «NDAL! PA QR-KOD».</li>
            <li><b>Vend i rezervuar</b> — kush parkon në vendin e dikujt tjetër dhe e skanon QR-në merr njoftimin «vendi është i rezervuar — ndërro vendin e parkimit» (në telefon dhe në LCD) dhe s'verifikohet.</li>
          </ol>
        </div>`;

      const logBox = UI.$("serLog");
      const log = (msg, cls) => {
        if (!logBox.isConnected) return;
        const line = document.createElement("div");
        if (cls) line.className = cls;
        line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
        logBox.appendChild(line);
        logBox.scrollTop = logBox.scrollHeight;
        while (logBox.childNodes.length > 150) logBox.removeChild(logBox.firstChild);
      };

      // Diagnostika: 6 vendet + 2 sensorët e barrierave, siç i sheh Arduino
      const paintDiag = (d) => {
        const grid = UI.$("diagGrid"), rows = UI.$("diagRows");
        if (!grid || !rows) return;
        const fw = SerialBridge.fw;
        if (!d) {
          grid.innerHTML = `<p class="muted small" style="grid-column:1/-1">${SerialBridge.isConnected()
            ? "Në pritje të matjes së parë nga Arduino…"
            : "Lidhe Arduino-n me USB dhe shtyp «Lidh USB» — këtu shfaqen sensorët në kohë reale."}</p>`;
          rows.innerHTML = "";
          return;
        }
        const cm = (x) => (x.cm == null ? "—" : x.cm >= 99.8 ? "> 99 cm" : `${x.cm.toFixed(1)} cm`);
        const tile = (name, sub, x, cls, label) => `
          <div class="diag-tile ${cls}">
            <span class="dt-name">${name}</span><span class="dt-sub">${sub}</span>
            <b class="dt-cm">${cm(x)}</b><span class="badge ${cls}">${label}</span>
          </div>`;
        const spots = d.readings.map((r) => {
          const n = r.key.slice(3);
          const [cls, label] = !r.ok ? ["unknown", "Pa sinjal"]
            : r.status === "occupied" ? (r.verified ? ["exit", "I zënë · QR ✓"] : ["occupied", "I zënë · pa QR"])
            : ["free", "I lirë"];
          return tile(`P${n}`, `Vendi A-P${n}`, r, cls, label);
        });
        const gates = (d.gates || []).map((g, i) => {
          const [cls, label] = !g.ok ? ["unknown", "Pa sinjal"] : g.present ? ["reserved", "Veturë para barrierës"] : ["free", "Rruga e lirë"];
          return tile(i ? "Dalja" : "Hyrja", "Sensori i barrierës", g, cls, label);
        });
        grid.innerHTML = spots.concat(gates).join("");
        const PINS = { usb: "USB + QR (hyrja në A0/D12 — D0/D1 të lira)", foto: "Si në foto (hyrja në D0/D1 — pa USB)" };
        const lcd = !fw ? "—" : fw.lcd == null ? "—" : fw.lcd === 0
          ? `<span class="badge occupied">S'u gjet — kontrollo SDA/SCL</span>`
          : `<span class="badge free">OK · adresa 0x${fw.lcd.toString(16).toUpperCase()}</span>`;
        const bad = d.readings.filter((r) => !r.ok).length + (d.gates || []).filter((g) => !g.ok).length;
        rows.innerHTML = `
          <div class="row-item"><span>Sensorët</span><b>${bad ? `<span class="badge occupied">${bad} pa sinjal — kontrollo telat</span>` : `<span class="badge free">${d.readings.length + (d.gates || []).length} / ${d.readings.length + (d.gates || []).length} OK</span>`}</b></div>
          <div class="row-item"><span>LCD 16×2 (I2C)</span><b>${lcd}</b></div>
          <div class="row-item"><span>Lidhja e pineve</span><span class="small">${fw && fw.pins ? UI.esc(PINS[fw.pins] || fw.pins) : "—"}</span></div>
          <div class="row-item"><span>Vetura në lëvizje</span><span class="small">${d.moving ? `${d.moving.in} të hyra pa parkuar · ${d.moving.out} drejt daljes` : "—"}</span></div>`;
      };

      const syncButtons = () => {
        const connected = SerialBridge.isConnected(), demo = SerialBridge.isDemo();
        if (!UI.$("serStatus")) return; // faqja e Arduino-s s'është më e hapur
        UI.$("serStatus").textContent = connected ? "I lidhur" : "I shkëputur";
        UI.$("fwName").textContent = SerialBridge.firmware || "arduino/parkimi-8-sensore";
        UI.$("demoStatus").textContent = demo ? "Aktiv (simulim)" : "Joaktiv";
        UI.$("serConnect").disabled = !supported || connected;
        UI.$("serDisconnect").disabled = !connected;
        UI.$("demoToggle").textContent = demo ? "Ndalo demon" : "Fillo demon";
        UI.$("demoToggle").classList.toggle("btn-danger", demo);
        if (!connected) paintDiag(null);
      };
      SerialBridge.setHandlers({ onLog: log, onStatus: syncButtons, onDiag: paintDiag });
      paintDiag(SerialBridge.isConnected() ? SerialBridge.diag : null);

      UI.$("serConnect").onclick = async () => {
        try { await SerialBridge.connect(); } catch (e) { log(e.message, "err"); UI.toast(e.message, "error"); }
        syncButtons();
      };
      UI.$("serDisconnect").onclick = () => SerialBridge.disconnect();
      UI.$("demoToggle").onclick = () => (SerialBridge.isDemo() ? SerialBridge.stopDemo() : SerialBridge.startDemo());
      UI.$("bridgeKey").oninput = (e) => { API.store.bridgeKey = e.target.value.trim(); };
      UI.$("bkToggle").onclick = () => {
        const i = UI.$("bridgeKey");
        i.type = i.type === "password" ? "text" : "password";
      };
    },

    /* === Kontrolli i Barrierës === */
    async gate(c) {
      const [barrier, events, gates] = await Promise.all([API.barrier(), API.barrierEvents({ limit: 10 }), API.gateEvents({ limit: 12 })]);
      const GATE = { entry: ["free", "Hyrje"], exit: ["exit", "Dalje"], denied: ["occupied", "Dalje e refuzuar"], full: ["reserved", "Parkingu plot"] };
      const isOpen = barrier.status === "open";
      const gs = barrier.gates || { in: barrier.status, out: barrier.status };
      const gLabel = (g, name) => `<span class="badge ${gs[g]}">${name}: ${gs[g] === "open" ? "E HAPUR" : gs[g] === "closed" ? "E MBYLLUR" : "GABIM"}</span>`;
      c.innerHTML = `
        <div class="page-head"><div><h1>Kontrolli i Barrierës</h1><p>Maketa ka dy barriera (hyrje + dalje). "Hap" i hap të dyja dhe i lejon veturat e ndalura pa QR; regjistrohet në audit log.</p></div></div>
        <div class="grid-2">
          <div class="card card-pad">
            <div class="gate-visual">
              <div class="gate-arm-track">
                <div class="gate-arm ${isOpen ? "open" : ""}" id="gateArm"></div>
                <div class="gate-post"></div>
                <div class="gate-ground"></div>
              </div>
              <span class="gate-pair" id="gateBadge">${gLabel("in", "Hyrja")}${gLabel("out", "Dalja")}</span>
              <span class="muted small">Përditësuar: ${UI.fmtDt(barrier.updated_at)}</span>
            </div>
            <div style="display:flex;gap:10px;justify-content:center" class="mt">
              <button class="btn btn-success" id="gateOpen" ${gs.in === "open" && gs.out === "open" ? "disabled" : ""}>▲ Hap të dyja</button>
              <button class="btn btn-danger" id="gateClose" ${!isOpen ? "disabled" : ""}>▼ Mbyll të dyja</button>
            </div>
            <p class="muted small mt" style="text-align:center">Komanda arrin te Arduino vetëm kur ura USB është e lidhur (Lidhja Arduino).</p>
          </div>
          <div class="card">
            <div class="card-bar"><h2>Historiku i barrierës</h2></div>
            <div class="table-wrap"><table class="tbl">
              <thead><tr><th>Statusi</th><th>Arsyeja</th><th>Burimi</th><th>Koha</th></tr></thead>
              <tbody>${events.data.map((e) => `
                <tr><td><span class="badge ${e.status}">${e.status}</span></td>
                <td>${UI.esc(e.reason || "—")}</td><td class="mono small">${UI.esc(e.source)}</td>
                <td class="muted small">${UI.fmtDt(e.created_at)}</td></tr>`).join("") ||
                `<tr><td colspan="4" class="tbl-empty">Ende pa ngjarje.</td></tr>`}</tbody>
            </table></div>
          </div>
        </div>
        <div class="card mt">
          <div class="card-bar"><h2>Hyrjet, daljet dhe refuzimet<small>"Dalje e refuzuar" = vendi u la pa skanuar QR-kodin · "Skanim i refuzuar" = QR i një vendi të rezervuar nga dikush tjetër</small></h2></div>
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>Ngjarja</th><th>Vendi</th><th>Burimi</th><th>Koha</th></tr></thead>
            <tbody>${gates.data.map((e) => {
              // Refuzimi i skanimit në një vend të rezervuar ruhet si "denied" me arsyen te detajet
              const g = e.type === "denied" && /rezervuar/.test(e.details || "")
                ? ["reserved", "Skanim i refuzuar"] : (GATE[e.type] || ["unknown", UI.esc(e.type)]);
              return `
              <tr><td><span class="badge ${g[0]}">${g[1]}</span></td>
              <td class="mono">${UI.esc(e.details || "—")}</td><td class="mono small">${UI.esc(e.source || "—")}</td>
              <td class="muted small">${UI.fmtDt(e.created_at)}</td></tr>`; }).join("") ||
              `<tr><td colspan="4" class="tbl-empty">Ende pa ngjarje.</td></tr>`}</tbody>
          </table></div>
        </div>`;

      const control = async (status) => {
        try {
          await API.adminBarrier(status, "komandë manuale nga paneli");
          UI.toast(`Barrierat ${status === "open" ? "u hapën" : "u mbyllën"}`, "ok");
          Admin.sections.gate.call(Admin, c);
        } catch (e) { UI.toast(e.message, "error"); }
      };
      UI.$("gateOpen").onclick = () => control("open");
      UI.$("gateClose").onclick = () => control("closed");
    },

    /* === Përdoruesit (vetëm admin) === */
    async users(c) {
      const r = await API.adminUsers();
      c.innerHTML = `
        <div class="page-head"><div><h1>Përdoruesit</h1><p>Llogaria e parë caktohet në hyrjen e parë në panel. Llogaritë e ekipit krijohen në server ("npm run seed:admins").</p></div>
        <button class="btn btn-ghost" onclick="Admin.openChangePassword()">Ndrysho fjalëkalimin tim</button></div>
        <div class="card">
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>ID</th><th>Përdoruesi</th><th>Roli</th><th>Hyrja e fundit</th><th>Krijuar</th></tr></thead>
            <tbody>${r.data.map((u) => `
              <tr><td>${u.id}</td><td><b>${UI.esc(u.username)}</b></td>
              <td><span class="badge ${u.role}">${u.role}</span></td>
              <td class="muted small">${UI.fmtDt(u.last_login)}</td>
              <td class="muted small">${UI.fmtDt(u.created_at)}</td></tr>`).join("")}</tbody>
          </table></div>
        </div>
        <p class="muted small mt">Fjalëkalimin tënd e ndryshon me butonin sipër. Në serverin online (Render) admini caktohet te Render → Environment (ADMIN_USERNAME / ADMIN_PASSWORD).</p>`;
    },

    /* === Çelësat API (vetëm admin) === */
    async keys(c) {
      const r = await API.adminApiKeys();
      c.innerHTML = `
        <div class="page-head"><div><h1>Çelësat API</h1><p>Për urën e Arduino-s. Ruhen vetëm si hash — vlera e plotë shfaqet vetëm në krijim.</p></div>
          <button class="btn btn-primary" id="newKey">+ Çelës i ri</button></div>
        <div id="keyReveal"></div>
        <div class="card">
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>ID</th><th>Emri</th><th>Krijuar</th><th>Skadon</th><th>Statusi</th><th></th></tr></thead>
            <tbody>${r.data.map((k) => `
              <tr><td>${k.id}</td><td><b>${UI.esc(k.name)}</b></td>
              <td class="muted small">${UI.fmtDt(k.created_at)}</td>
              <td class="muted small">${k.expires_at ? UI.fmtDt(k.expires_at) : "Kurrë"}</td>
              <td><span class="badge ${k.is_active ? "active" : "inactive"}">${k.is_active ? "Aktiv" : "I çaktivizuar"}</span></td>
              <td>${k.is_active ? `<button class="btn btn-sm btn-danger" data-revoke="${k.id}">Çaktivizo</button>` : ""}</td></tr>`).join("")}</tbody>
          </table></div>
        </div>`;
      UI.$("newKey").onclick = () => {
        UI.modal(`
          <h3>Çelës API i ri</h3>
          <div id="nkAlert"></div>
          <form id="nkForm">
            <div class="field"><label for="nkName">Emri (p.sh. arduino-bridge-2)</label><input id="nkName" required maxlength="50"></div>
            <button class="btn btn-primary btn-block" type="submit">Gjenero çelësin</button>
          </form>`);
        UI.$("nkForm").onsubmit = async (e) => {
          e.preventDefault();
          try {
            const k = await API.adminCreateApiKey({ name: UI.$("nkName").value.trim() });
            UI.closeModal();
            Admin.sections.keys.call(Admin, c).then(() => {
              UI.$("keyReveal").innerHTML = `
                <div class="alert ok">Çelësi <b>${UI.esc(k.name)}</b> u krijua. Kopjoje TANI — s'do të shfaqet më kurrë:
                <div class="key-reveal">${UI.esc(k.key)}</div>
                <button class="btn btn-sm" onclick="navigator.clipboard.writeText('${UI.esc(k.key)}').then(()=>UI.toast('U kopjua','ok'))">📋 Kopjo</button></div>`;
            });
          } catch (err) {
            UI.$("nkAlert").innerHTML = `<div class="alert error">${UI.esc(err.message)}</div>`;
          }
        };
      };
      c.querySelectorAll("[data-revoke]").forEach((b) => (b.onclick = async () => {
        if (!confirm("Ta çaktivizoj këtë çelës? Ura që e përdor do të ndalojë së punuari.")) return;
        try { await API.adminRevokeApiKey(b.dataset.revoke); UI.toast("Çelësi u çaktivizua", "ok"); Admin.sections.keys.call(Admin, c); }
        catch (e) { UI.toast(e.message, "error"); }
      }));
    },

    /* === Audit Log (vetëm admin) === */
    async audit(c, page = 1) {
      const r = await API.adminAudit({ page, limit: 20 });
      const LABELS = {
        login: "Hyrje", login_failed: "Hyrje e dështuar", logout: "Dalje",
        user_created: "Përdorues i krijuar", api_key_created: "Çelës API i krijuar",
        api_key_revoked: "Çelës API i çaktivizuar", barrier_control: "Kontroll barriere",
      };
      c.innerHTML = `
        <div class="page-head"><div><h1>Audit Log</h1><p>${r.total} veprime të regjistruara.</p></div></div>
        <div class="card">
          <div class="table-wrap"><table class="tbl">
            <thead><tr><th>ID</th><th>Përdoruesi</th><th>Veprimi</th><th>Detajet</th><th>Koha</th></tr></thead>
            <tbody>${r.data.map((a) => `
              <tr><td>${a.id}</td><td><b>${UI.esc(a.username || "—")}</b></td>
              <td>${UI.esc(LABELS[a.action] || a.action)}</td>
              <td class="mono small muted">${UI.esc(a.details || "")}</td>
              <td class="muted small">${UI.fmtDt(a.created_at)}</td></tr>`).join("") ||
              `<tr><td colspan="5" class="tbl-empty">Ende pa veprime.</td></tr>`}</tbody>
          </table></div>
          <div class="pager">
            <span>Faqja ${r.page} / ${r.total_pages || 1}</span>
            <button class="btn btn-sm" id="auPrev" ${r.page <= 1 ? "disabled" : ""}>←</button>
            <button class="btn btn-sm" id="auNext" ${r.page >= r.total_pages ? "disabled" : ""}>→</button>
          </div>
        </div>`;
      UI.$("auPrev").onclick = () => Admin.sections.audit.call(Admin, c, r.page - 1);
      UI.$("auNext").onclick = () => Admin.sections.audit.call(Admin, c, r.page + 1);
    },

    /* === Cilësimet === */
    async settings(c) {
      const me = API.store.admin;
      c.innerHTML = `
        <div class="page-head"><div><h1>Cilësimet</h1><p>Preferencat lokale dhe informacioni i sesionit.</p></div></div>
        <div class="grid-2">
          <div class="card card-pad">
            <h3>Pamja</h3>
            <div class="field"><label>Tema</label>
              <div style="display:flex;gap:10px">
                <button class="btn" id="setGlass">☀ E çelët</button>
                <button class="btn" id="setDark">🌙 ParkSmart (e errët)</button>
              </div>
              <div class="hint">Ruhet në shfletues dhe rikthehet në çdo hapje.</div>
            </div>
            <div class="field">
              <label for="publicUrl">URL publike (për kodet QR)</label>
              <input id="publicUrl" placeholder="p.sh. http://192.168.1.50:3000 ose https://parkimi.shembull.com"
                value="${UI.esc(localStorage.getItem("pi_public_url") || "")}">
              <div class="hint">QR-të e printuara duhet të hapen nga telefonat — mos lër "localhost".
                Bosh = përdoret adresa e faqes publike${UI.serverPublicUrl ? ` (<b>${UI.esc(UI.serverPublicUrl)}</b>)` : ""}.</div>
            </div>
          </div>
          <div class="card card-pad">
            <h3>Sesioni</h3>
            <div class="list-rows">
              <div class="row-item"><span>Përdoruesi</span><b>${UI.esc(me.username)}</b></div>
              <div class="row-item"><span>Roli</span><span class="badge ${me.role}">${me.role}</span></div>
              <div class="row-item"><span>Skadon</span><b>${UI.fmtDt(me.expires_at)}</b></div>
            </div>
            <p class="muted small mt">Pragjet e klasifikimit (≤3 cm i zënë, ≤10 cm i lirë) konfigurohen në backend përmes .env (OCC_THRESHOLD_CM, MAX_RANGE_CM).</p>
          </div>
        </div>`;
      UI.$("setGlass").onclick = () => Theme.set("glass");
      UI.$("setDark").onclick = () => Theme.set("dark");
      UI.$("publicUrl").oninput = (e) => {
        const v = e.target.value.trim();
        if (v) localStorage.setItem("pi_public_url", v);
        else localStorage.removeItem("pi_public_url");
      };
    },
  },

  /* ---------- Faqëzim në shfletues për listat e gjata ---------- */
  pageOf(rows, page, size) {
    const pages = Math.max(1, Math.ceil(rows.length / size));
    const p = Math.min(Math.max(1, page | 0), pages);
    return {
      rows: rows.slice((p - 1) * size, p * size), page: p, pages, total: rows.length,
      from: rows.length ? (p - 1) * size + 1 : 0, to: Math.min(rows.length, p * size),
    };
  },
  // Butonat mbajnë faqen te data-pg; sizes = madhësitë e faqes që mund të zgjidhen
  pagerHtml(pg, size, sizes) {
    const btn = (to, label, title, off) => `<button class="btn btn-sm" data-pg="${to}" title="${title}" aria-label="${title}" ${off ? "disabled" : ""}>${label}</button>`;
    return `<div class="pager">
      ${sizes ? `<label class="pager-size">Rreshta për faqe
        <select data-size>${sizes.map((n) => `<option ${n === size ? "selected" : ""}>${n}</option>`).join("")}</select></label>` : ""}
      <span>${pg.from}–${pg.to} nga ${pg.total} · Faqja ${pg.page} / ${pg.pages}</span>
      ${btn(1, "«", "Faqja e parë", pg.page <= 1)}${btn(pg.page - 1, "←", "Faqja para", pg.page <= 1)}
      ${btn(pg.page + 1, "→", "Faqja tjetër", pg.page >= pg.pages)}${btn(pg.pages, "»", "Faqja e fundit", pg.page >= pg.pages)}
    </div>`;
  },
  // Ku ndodhet një vend: "Parking 4 · Kati 2 · Korsia 1"
  placeOf(key, { lotName = true } = {}) {
    const lot = ParkGeo.lotOf(key);
    if (!lot) return String(key).split("-")[0];
    const known = ParkGeo.numOf(key) <= ParkGeo.total(lot);
    return [
      lotName ? lot.name : "",
      known ? ParkGeo.floorLabel(key) : "",
      known && lot.aisles > 1 ? `Korsia ${ParkGeo.spotPos(key).lane}` : "",
    ].filter(Boolean).join(" · ");
  },

  // Vizitorët: kërkimi dhe faqja e listës "Në parking tani"
  visitorsView: { q: "", lot: "", page: 1, size: 20 },
  // Rezervimet në fuqi: faqja e hapur
  resView: { page: 1, size: 20 },

  /* ---------- Vendet e parkimit: të dhënat, filtrat dhe dy pamjet ---------- */
  spotsView: {
    // Filtrat mbahen mes vizitave të seksionit (dhe gjatë rifreskimeve live)
    f: { lot: "", level: "", lane: "", status: "", q: "", view: "table", page: 1, size: 20 },
    all: [],       // çdo vend: rreshti i serverit + kati, korsia, statusi i shfaqur dhe vetura
    sim: null,     // gjendja e simulimit të trafikut (null = serveri s'e ka)
    simDirty: false,
    box: null,
    seq: 0, last: 0, timer: null, html: {},

    // Serverët e vjetër s'e kanë simulimin (404) → karta thjesht nuk shfaqet
    fetchSim: () => API.adminSimulator().catch(() => null),

    // Vendet merren me faqe nga 200 (kufiri i serverit): 390 vende = 2 kërkesa.
    async fetchAll() {
      const first = await API.spots({ page: 1, limit: 200 });
      const [state, ...more] = await Promise.all([
        API.state(),
        ...Array.from({ length: Math.max(0, (first.total_pages || 1) - 1) }, (_, i) => API.spots({ page: i + 2, limit: 200 })),
      ]);
      Data.state = state;
      const parked = new Map(state.sessions.filter((s) => !s.end).map((s) => [s.key, s]));
      const order = Object.keys(LOTS);
      return [first, ...more].flatMap((r) => r.data).map((s) => {
        const lot = LOTS[s.sector] || null;
        const n = ParkGeo.numOf(s.spot_key);
        const pos = lot && n <= ParkGeo.total(lot) ? ParkGeo.spotPos(s.spot_key) : null;
        const res = Data.reservationOf(s.spot_key);
        return {
          ...s, n, lot,
          level: pos ? pos.level : 0, lane: pos ? pos.lane : 1,
          // "Rezervuar" = i lirë me rezervim në fuqi — njësoj si në hartë dhe në LCD
          show: s.status === "free" && res ? "reserved" : s.status,
          session: parked.get(s.spot_key) || null, res,
        };
      }).sort((a, b) => order.indexOf(a.sector) - order.indexOf(b.sector) || a.n - b.n);
    },

    counts(rows) {
      const c = { total: rows.length, free: 0, occupied: 0, reserved: 0, unknown: 0 };
      for (const s of rows) c[s.show] = (c[s.show] || 0) + 1;
      return c;
    },

    // Kërkimi: çelësi i vendit, targa ose emri i shoferit (të parkuar ose rezervues)
    filtered() {
      const f = this.f, q = f.q.trim().toUpperCase();
      return this.all.filter((s) =>
        (!f.lot || s.sector === f.lot) &&
        (f.level === "" || s.level === +f.level) &&
        (f.lane === "" || s.lane === +f.lane) &&
        (!f.status || s.show === f.status) &&
        (!q || s.spot_key.toUpperCase().includes(q) ||
          [s.session, s.res].some((p) => p && `${p.plate} ${p.name || ""}`.toUpperCase().includes(q))));
    },

    async open(c) {
      [this.all, this.sim] = await Promise.all([this.fetchAll(), this.fetchSim()]);
      this.box = c;
      this.html = {};
      this.simDirty = false;
      const f = this.f;
      c.innerHTML = `
        <div class="page-head"><div><h1>Vendet e Parkimit</h1>
          <p>${this.all.length} vende në ${Object.keys(LOTS).length} parkingje — gjendja live. Kërkimi dhe filtrat punojnë mbi të gjitha vendet.</p></div>
          <div class="seg" id="spView" role="group" aria-label="Pamja">
            <button type="button" data-view="table">☰ Tabela</button>
            <button type="button" data-view="map">▦ Harta</button>
          </div></div>
        <div class="sp-lots" id="spLots" role="group" aria-label="Parkingu"></div>
        <div class="card sim-card" id="simCard" hidden>
          <div class="sim-row">
            <b class="sim-title">🚗 Simulimi i trafikut <span id="simBadge"></span></b>
            <label for="simTarget">Zënia e synuar <b id="simPct"></b></label>
            <input type="range" id="simTarget" min="10" max="95" step="5">
            <button type="button" class="btn btn-sm btn-primary" id="simStart"></button>
            <button type="button" class="btn btn-sm" id="simStop">■ Ndalo</button>
            <button type="button" class="btn btn-sm btn-ghost" id="simClear">Largo veturat e simuluara</button>
          </div>
          <p class="muted small"><span id="simInfo"></span> Mbush Parking 2–4 me vetura që hyjnë e dalin vetë, si në një parking real ku vendi i lirë duhet kërkuar.
            Maketa (Parking 1), rezervimet dhe veturat e shoferëve të vërtetë nuk preken.</p>
        </div>
        <div class="card">
          <div class="card-bar">
            <div class="filters">
              <input id="fSearch" type="search" placeholder="Kërko vendin, targën ose emrin…" value="${UI.esc(f.q)}" aria-label="Kërko">
              <select id="fLevel" aria-label="Kati"></select>
              <select id="fLane" aria-label="Korsia"></select>
              <select id="fStatus" aria-label="Statusi">
                ${[["", "Çdo status"], ["free", "I lirë"], ["occupied", "I zënë"], ["reserved", "Rezervuar"], ["unknown", "Pa sinjal"]]
                  .map(([v, t]) => `<option value="${v}" ${f.status === v ? "selected" : ""}>${t}</option>`).join("")}
              </select>
              <button type="button" class="btn btn-sm btn-ghost" id="fClear">Pastro filtrat</button>
            </div>
          </div>
          <div class="sp-sum" id="spSum"></div>
          <div id="spBody"></div>
        </div>
        <p class="muted small mt">Numri i vendeve caktohet në një vend të vetëm — <span class="mono">frontend/shared/js/lots.js</span> (kolona × korsi × kate). Serveri i shton vetë vendet e reja në databazë kur niset.
          «Liro» / «Zëre» e vendos statusin me dorë; te Parking 1 e mbishkruan matja e radhës e sensorit.</p>`;

      const $ = (sel) => c.querySelector(sel);
      const set = (patch) => { Object.assign(f, patch, { page: patch.page || 1 }); this.paint(); };
      $("#spLots").onclick = (e) => {
        const b = e.target.closest("[data-lot]");
        if (b) set({ lot: b.dataset.lot, level: "", lane: "" });
      };
      $("#spView").onclick = (e) => {
        const b = e.target.closest("[data-view]");
        if (b) set({ view: b.dataset.view, page: f.page });
      };
      $("#fLevel").onchange = (e) => set({ level: e.target.value });
      $("#fLane").onchange = (e) => set({ lane: e.target.value });
      $("#fStatus").onchange = (e) => set({ status: e.target.value });
      let typing;
      $("#fSearch").oninput = (e) => { clearTimeout(typing); typing = setTimeout(() => set({ q: e.target.value }), 220); };
      $("#fClear").onclick = () => {
        $("#fSearch").value = ""; $("#fStatus").value = "";
        set({ lot: "", level: "", lane: "", status: "", q: "" });
      };
      // Rreshtat dhe pllakat rivizatohen shpesh → një dëgjues i vetëm për të gjithë butonat
      $("#spBody").onclick = (e) => this.click(e);
      $("#spBody").onchange = (e) => { if (e.target.matches("[data-size]")) set({ size: +e.target.value }); };
      // Simulimi i trafikut
      const sim = async (action) => {
        c.querySelectorAll("#simCard button").forEach((b) => (b.disabled = true));
        try {
          this.sim = await API.adminSimulatorAction(action, action === "start" ? +$("#simTarget").value : undefined);
          this.simDirty = false;
          UI.toast(action === "start" ? `Simulimi po punon — zënia e synuar ${this.sim.target_pct}%`
            : action === "stop" ? "Simulimi u ndal — veturat mbeten në vend" : "Veturat e simuluara u larguan", "ok");
        } catch (e) { UI.toast(e.message, "error"); }
        this.paintSim();
        this.refresh(true);
      };
      $("#simTarget").oninput = (e) => { this.simDirty = true; $("#simPct").textContent = e.target.value + "%"; };
      $("#simStart").onclick = () => sim("start");
      $("#simStop").onclick = () => sim("stop");
      $("#simClear").onclick = () => {
        if (confirm("Të largohen të gjitha veturat e simuluara nga Parking 2–4?")) sim("clear");
      };
      Admin.onLive = () => this.refresh();
      this.paint();
    },

    paintSim() {
      const c = this.box, s = this.sim;
      const card = c && c.querySelector("#simCard");
      if (!card) return;
      card.hidden = !s;
      if (!s) return;
      const $ = (id) => card.querySelector("#" + id);
      $("simBadge").innerHTML = `<span class="badge ${s.running ? "active" : "inactive"}">${s.running ? "Aktiv" : "I ndalur"}</span>`;
      const slider = $("simTarget");
      if (!this.simDirty && document.activeElement !== slider) slider.value = s.target_pct;
      $("simPct").textContent = slider.value + "%";
      $("simStart").textContent = s.running ? "↻ Zbato zënien" : "▶ Nis simulimin";
      $("simStart").disabled = false;
      $("simStop").disabled = !s.running;
      $("simClear").disabled = !s.running && !s.simulated;
      $("simInfo").textContent = `${s.simulated} vetura të simuluara · zënia tani ${s.occupancy_pct}% (${s.online.occupied} nga ${s.online.total} vende online).`;
    },

    // Ngjarje live (sensor, rezervim, skanim): merren të dhënat e reja dhe
    // rivizatohen vetëm numrat, rreshtat dhe pllakat — filtrat s'preken.
    async refresh(force = false) {
      if (!this.box || !this.box.isConnected) return;
      const wait = 1200 - (Date.now() - this.last);
      clearTimeout(this.timer);
      if (!force && wait > 0) { this.timer = setTimeout(() => this.refresh(), wait); return; } // breshëri → një rifreskim
      this.last = Date.now();
      const seq = ++this.seq;
      let data, sim;
      try { [data, sim] = await Promise.all([this.fetchAll(), this.fetchSim()]); } catch { return; }
      if (seq !== this.seq || !this.box || !this.box.isConnected) return;
      this.all = data;
      this.sim = sim;
      this.paint();
    },

    // Vizaton vetëm pjesët që kanë ndryshuar (krahasim i HTML-së) — pa dridhje
    put(id, html) {
      if (this.html[id] === html) return;
      this.html[id] = html;
      this.box.querySelector("#" + id).innerHTML = html;
    },

    paint() {
      const c = this.box, f = this.f;
      if (!c || !c.isConnected) return;
      const lot = LOTS[f.lot] || null;

      // Parkingjet me numrat live
      const card = (id, name, sub, rows) => {
        const n = this.counts(rows), w = (x) => (n.total ? (x / n.total) * 100 : 0).toFixed(1);
        return `<button type="button" class="sp-lot ${f.lot === id ? "on" : ""}" data-lot="${id}" aria-pressed="${f.lot === id}">
          <span><b>${name}</b><small>${sub} · ${n.total} vende</small></span>
          <span class="sl-free">${n.free}<small>të lira</small></span>
          <span class="sp-bar" title="${n.occupied} të zëna · ${n.reserved} rezervuar · ${n.free} të lira${n.unknown ? ` · ${n.unknown} pa sinjal` : ""}">
            <i class="o" style="width:${w(n.occupied)}%"></i><i class="r" style="width:${w(n.reserved)}%"></i><i class="f" style="width:${w(n.free)}%"></i></span>
        </button>`;
      };
      this.put("spLots", card("", "Të gjitha", `${Object.keys(LOTS).length} parkingje`, this.all) +
        Object.values(LOTS).map((l) => card(l.id, l.name, l.title, this.all.filter((s) => s.sector === l.id))).join(""));

      // Kati dhe korsia: vetëm kur parkingu i zgjedhur i ka
      const opts = (n, all, label, cur) => `<option value="">${all}</option>` +
        Array.from({ length: n }, (_, i) => `<option value="${i + label[1]}" ${cur === String(i + label[1]) ? "selected" : ""}>${label[0]} ${i + 1}</option>`).join("");
      const lv = c.querySelector("#fLevel"), ln = c.querySelector("#fLane");
      lv.hidden = !(lot && lot.floors > 1);
      ln.hidden = !(lot && lot.aisles > 1);
      if (lv.hidden) f.level = "";
      if (ln.hidden) f.lane = "";
      this.put("fLevel", lv.hidden ? "" : opts(lot.floors, "Të gjitha katet", ["Kati", 0], f.level));
      this.put("fLane", ln.hidden ? "" : opts(lot.aisles, "Të gjitha korsitë", ["Korsia", 1], f.lane));
      c.querySelectorAll("#spView button").forEach((b) => b.classList.toggle("on", b.dataset.view === f.view));
      c.querySelector("#fClear").hidden = !(f.lot || f.level !== "" || f.lane !== "" || f.status || f.q.trim());

      this.paintSim();
      const rows = this.filtered();
      const n = this.counts(rows);
      const dot = (cls, num, text) => `<span><i class="sp-dot ${cls}"></i><b>${num}</b> ${text}</span>`;
      this.put("spSum", `<span><b>${n.total}</b> ${n.total === 1 ? "vend" : "vende"}${n.total === this.all.length ? "" : ` nga ${this.all.length}`}</span>
        ${dot("free", n.free, "të lira")}${dot("occupied", n.occupied, "të zëna")}${dot("reserved", n.reserved, "rezervuar")}${dot("unknown", n.unknown, "pa sinjal")}
        ${f.view === "map" ? `<span class="sp-hint">Kliko një pllakë për detajet dhe veprimet</span>` : ""}`);
      this.put("spBody", f.view === "map" ? this.mapHtml(rows) : this.tableHtml(rows));
    },

    carCell(s) {
      if (s.session) {
        const qr = s.has_sensor ? ` <span class="badge ${s.session.verified ? "free" : "reserved"}">${s.session.verified ? "QR ✓" : "pa QR"}</span>` : "";
        // Te maketa, vetura që e sheh vetëm sensori (pa skanim) s'ka targë ("-")
        const known = s.session.plate && s.session.plate !== "-";
        return (known
          ? `<span class="mono"><b>${UI.esc(s.session.plate)}</b></span>${s.session.name ? ` <span class="muted small">${UI.esc(s.session.name)}</span>` : ""}`
          : `<span class="muted small">veturë e paidentifikuar</span>`) + qr;
      }
      if (s.res) return `<span class="mono">${UI.esc(s.res.plate)}</span> <span class="muted small">rezervim${s.res.end ? ` deri ${UI.hm(s.res.end)}` : ""}</span>`;
      return `<span class="muted">—</span>`;
    },

    tableHtml(rows) {
      const f = this.f, pg = Admin.pageOf(rows, f.page, f.size);
      f.page = pg.page;
      return `
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Vendi</th><th>Vendndodhja</th><th>Statusi</th><th>Vetura</th><th>Distanca</th><th>Sensor</th><th>Përditësuar</th><th></th></tr></thead>
          <tbody>${pg.rows.map((s) => `
            <tr>
              <td class="mono"><b>${UI.esc(s.spot_key)}</b></td>
              <td>${UI.esc(s.lot ? s.lot.name : s.sector)}${s.lot ? ` <span class="muted small">· ${UI.esc(Admin.placeOf(s.spot_key, { lotName: false }))}</span>` : ""}</td>
              <td>${UI.badge(s.show)}</td>
              <td>${this.carCell(s)}</td>
              <td>${s.distance_cm != null ? s.distance_cm.toFixed(1) + " cm" : "—"}</td>
              <td>${s.has_sensor ? "📡 Arduino" : "🌐 Online"}</td>
              <td class="muted small">${UI.fmtDt(s.updated_at)}</td>
              <td style="white-space:nowrap">
                <button class="btn btn-sm" data-detail="${UI.esc(s.spot_key)}">Detajet</button>
                ${s.status !== "free" ? `<button class="btn btn-sm btn-success" data-setstatus="${UI.esc(s.spot_key)}|free" title="Shëno të lirë">Liro</button>` : ""}
                ${s.status !== "occupied" ? `<button class="btn btn-sm btn-danger" data-setstatus="${UI.esc(s.spot_key)}|occupied" title="Shëno të zënë">Zëre</button>` : ""}
              </td>
            </tr>`).join("") || `<tr><td colspan="8" class="tbl-empty">Asnjë vend nuk përputhet me filtrat.</td></tr>`}</tbody>
        </table></div>
        ${Admin.pagerHtml(pg, f.size, [20, 50, 100])}`;
    },

    // Harta: parkingu → kati → korsia, me dy rreshtat e vendeve anash rrugës
    // (si në planimetri). Pllakat që s'i përputhen filtrave zbehen, që radha
    // e vendeve të mbetet e plotë.
    mapHtml(rows) {
      const f = this.f;
      const hit = new Set(rows.map((s) => s.spot_key));
      const by = new Map(this.all.map((s) => [s.spot_key, s]));
      const tile = (key) => {
        const s = by.get(key), n = ParkGeo.numOf(key);
        if (!s) return `<span class="sp-tile unknown dim" title="${key} — mungon në server">${n}</span>`;
        const who = s.session ? ` · ${s.session.plate}` : s.res ? ` · rezervuar: ${s.res.plate}` : "";
        return `<button type="button" class="sp-tile ${s.show}${hit.has(key) ? "" : " dim"}" data-detail="${UI.esc(key)}"
          title="${UI.esc(`${key} · ${UI.STATUS_SQ[s.show] || s.show}${who}`)}">${n}</button>`;
      };
      const lots = f.lot ? [LOTS[f.lot]].filter(Boolean) : Object.values(LOTS);
      const html = lots.map((lot) => Array.from({ length: lot.floors }, (_, level) => level)
        .filter((level) => f.level === "" || +f.level === level)
        .map((level) => {
          const here = this.counts(ParkGeo.keys(lot.id, level).map((k) => by.get(k)).filter(Boolean));
          const lanes = Array.from({ length: lot.aisles }, (_, i) => i + 1).filter((no) => f.lane === "" || +f.lane === no);
          return `<section class="sp-floor">
            <h3>${lot.name} · ${lot.floors > 1 ? `Kati ${level + 1}` : lot.title}
              <small>${here.total} vende · ${here.free} të lira · ${here.occupied} të zëna · ${here.reserved} rezervuar</small></h3>
            <div class="sp-lanes">${lanes.map((no) => {
              const r = ParkGeo.laneRange(lot, lot.aisles - no, level);
              const keys = Array.from({ length: lot.cols * 2 }, (_, i) => `${lot.id}-P${r.from + i}`);
              const free = keys.filter((k) => by.get(k)?.show === "free").length;
              const row = (ks) => `<div class="sp-row" style="--cols:${lot.cols}">${ks.map(tile).join("")}</div>`;
              return `<div class="sp-lane">
                <header><b>${lot.aisles > 1 ? `Korsia ${no}` : "Rruga e parkingut"}</b><span>P${r.from}–P${r.to} · ${free} të lira</span></header>
                ${row(keys.slice(0, lot.cols))}<div class="sp-road" aria-hidden="true"></div>${row(keys.slice(lot.cols))}
              </div>`;
            }).join("")}</div>
          </section>`;
        }).join("")).join("");
      return `<div class="sp-map">${html || `<p class="tbl-empty">Asnjë vend nuk përputhet me filtrat.</p>`}</div>`;
    },

    async click(e) {
      const pg = e.target.closest("[data-pg]");
      if (pg) { this.f.page = +pg.dataset.pg; this.paint(); return; }
      const det = e.target.closest("[data-detail]");
      if (det) { Admin.spotDetail(det.dataset.detail); return; }
      const b = e.target.closest("[data-setstatus]");
      if (!b) return;
      const [key, status] = b.dataset.setstatus.split("|");
      b.disabled = true;
      if (await Admin.setSpotStatus(key, status)) this.refresh(true);
      else b.disabled = false;
    },
  },

  // Statusi manual i një vendi (parkingjet online; Parking 1 vetëm për demonstrime)
  async setSpotStatus(key, status) {
    try {
      await API.adminSetSpotStatus(key, status);
      UI.toast(`${key} u shënua ${status === "free" ? "i lirë" : "i zënë"}`, "ok");
      return true;
    } catch (err) {
      UI.toast(err.message, "error");
      return false;
    }
  },

  async spotDetail(key) {
    let d;
    try { [d, this.kinds] = await Promise.all([API.spot(key), API.features().then((r) => r.data)]); } catch (e) { UI.toast(e.message, "error"); return; }
    const st = d.status === "free" && d.reservation ? "reserved" : d.status;
    const ses = d.active_session, res = d.reservation;
    UI.modal(`
      <h3>${UI.esc(key)}</h3>
      <p class="m-sub">${UI.esc(this.placeOf(key))} · ${d.has_sensor ? "me sensor HC-SR04" : "pa sensor (online)"}</p>
      <div class="list-rows">
        <div class="row-item"><span>Statusi</span>${UI.badge(st)}</div>
        ${d.distance_cm != null ? `<div class="row-item"><span>Distanca</span><b>${d.distance_cm.toFixed(1)} cm</b></div>` : ""}
        <div class="row-item"><span>Përditësuar</span><b>${UI.fmtDt(d.updated_at)}</b></div>
        ${ses ? `<div class="row-item"><span>Në parking</span><b>${UI.esc(ses.name)} (${UI.esc(ses.plate)})</b></div>
          <div class="row-item"><span>Që prej</span><b>${UI.fmtDt(ses.started_at)} · ${UI.fmtDur(Date.now() - ses.started_at)}</b></div>` : ""}
        ${ses && d.has_sensor ? `<div class="row-item"><span>QR-kodi i vendit</span><span class="badge ${ses.verified ? "free" : "reserved"}">${ses.verified ? "i skanuar ✓" : "pa skanuar — barriera s'hapet"}</span></div>` : ""}
        ${res ? `<div class="row-item"><span>Rezervuar nga</span><b>${UI.esc(res.name)} (${UI.esc(res.plate)}) · ${res.until ? `deri ${UI.hm(res.until)}` : "pa orar daljeje"}</b></div>` : ""}
      </div>
      <div class="field mt"><label for="spKind">Lloji i vendit</label><select id="spKind">${[["standard", "I zakonshëm"], ["ev", "Karikim elektrik"], ["accessible", "Aftësi të kufizuara"]].map(([v, t]) => `<option value="${v}" ${(this.kinds[key] || "standard") === v ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="modal-actions mt">
        ${d.status !== "free" ? `<button class="btn btn-success" data-modal-status="free">Liro vendin</button>` : ""}
        ${d.status !== "occupied" ? `<button class="btn btn-danger" data-modal-status="occupied">Shëno të zënë</button>` : ""}
        <button class="btn btn-ghost" onclick="UI.closeModal()">Mbyll</button>
      </div>`, { wide: false });
    UI.$("spKind").onchange = async (e) => {
      try { await API.adminSpotKind(key, e.target.value); UI.toast(`Lloji i vendit ${key} u ruajt`, "ok"); }
      catch (err) { UI.toast(err.message, "error"); }
    };
    UI.$("modalBox").querySelectorAll("[data-modal-status]").forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      if (!(await this.setSpotStatus(key, b.dataset.modalStatus))) { b.disabled = false; return; }
      UI.closeModal();
      if (this.section === "spots") this.spotsView.refresh(true);
      else Router.render();
    }));
  },
});

/* ---------- Printimi i fletës së QR-kodeve ----------
   Para printimit (butoni ose Ctrl+P) fleta kopjohet te #printRoot, direkt nën
   <body>; stilet e printimit fshehin gjithçka tjetër. Pas printimit pastrohet. */
window.addEventListener("beforeprint", () => {
  const sheet = document.querySelector(".print-area .qr-sheet") || document.querySelector(".invoice-print .invoice") || (Admin.section === "analytics" ? document.getElementById("adminContent") : null);
  document.getElementById("printRoot")?.remove();
  if (!sheet) return;
  const root = document.createElement("div");
  root.id = "printRoot";
  root.appendChild(sheet.cloneNode(true));
  document.body.appendChild(root);
});
window.addEventListener("afterprint", () => document.getElementById("printRoot")?.remove());
