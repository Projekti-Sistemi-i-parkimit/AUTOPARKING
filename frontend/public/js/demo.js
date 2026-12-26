"use strict";

/* ============================================================
   Demonstrimi (#/demo) — prezantimi në ekran të plotë.

   Skeda 1 · «Cikli i plotë»: një veturë e SIMULUAR kalon gjithë rrugën, nga
     afrimi deri te dalja. Asgjë nuk shkruhet në server. Reale janë vetëm dy
     llogaritje: rekomandimi i vendit dhe çmimi (vijnë nga serveri).
   Skeda 2 · «Sensorët realë»: vetëm të dhëna nga Arduino. Pa lidhje thuhet
     hapur që s'ka lidhje; asgjë nuk shpiket.

   Çdo hap është funksion i pastër i përparimit p (0…1). Kështu ndalimi,
   kthimi dhe kërcimi te cilido hap japin gjithmonë të njëjtën pamje.
   ============================================================ */
const Demo = (window.Demo = {
  scene: null, root: null, i: 0, t: 0, playing: true, auto: true, lot: "C", seq: 0,
  PLATE: "01-247-AB", STAY_H: 2.4,

  async open(v, tab = "cycle") {
    const my = ++this.seq;
    v.innerHTML = `
      <section class="demo" id="demo">
        <div class="demo-stage" id="demoStage"><div class="viewer-loading"><span class="spinner"></span> Duke ngarkuar pamjen 3D…</div></div>
        <header class="demo-top">
          <div class="demo-tabs" role="tablist"><button data-tab="cycle" role="tab">Cikli i plotë</button><button data-tab="real" role="tab">Sensorët realë</button></div>
          <span class="truth" id="demoTruth"></span>
          <div class="demo-tools"><label id="demoLotWrap">Parkingu <select id="demoLot">${["B", "C", "D"].map((k) => `<option value="${k}" ${k === this.lot ? "selected" : ""}>${LOTS[k].title}</option>`).join("")}</select></label>
            <button class="btn btn-sm" id="demoFull">Ekran i plotë</button><a class="btn btn-sm" href="#/">Dil</a></div>
        </header>
        <div class="demo-body" id="demoBody"></div>
      </section>`;
    this.root = UI.$("demo");
    UI.$("demoFull").hidden = !document.fullscreenEnabled;
    UI.$("demoFull").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : this.root.requestFullscreen().catch(() => {}));
    UI.$("demoLot").onchange = (e) => { this.lot = e.target.value; this.start("cycle"); };
    this.root.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => this.start(b.dataset.tab)));
    this.onKey = (e) => {
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || this.tab !== "cycle") return;
      if (e.key === " ") { e.preventDefault(); this.toggle(); }
      if (e.key === "ArrowRight") this.go(this.i + 1);
      if (e.key === "ArrowLeft") this.go(this.i - 1);
    };
    window.addEventListener("keydown", this.onKey);
    try { await Data.refreshState(); } catch { /* vazhdon me gjendjen e fundit */ }
    if (my === this.seq) await this.start(tab);
  },

  close() {
    this.seq++;
    if (this.onKey) window.removeEventListener("keydown", this.onKey);
    clearInterval(this.poll);
    this.es?.close(); this.es = null;
    try { this.scene?.dispose(); } catch { /* ishte mbyllur */ }
    this.scene = this.root = this.onKey = null;
  },

  async start(tab) {
    const my = ++this.seq;
    this.tab = tab;
    clearInterval(this.poll); this.es?.close(); this.es = null;
    this.root.dataset.tab = tab;
    this.root.querySelectorAll("[data-tab]").forEach((b) => { b.classList.toggle("on", b.dataset.tab === tab); b.setAttribute("aria-selected", String(b.dataset.tab === tab)); });
    UI.$("demoLotWrap").hidden = tab !== "cycle";
    const truth = UI.$("demoTruth");
    truth.className = `truth ${tab === "cycle" ? "sim" : "real"}`;
    truth.textContent = tab === "cycle" ? "Simulim · vetura, kamera dhe sensorët janë të simuluar" : "Reale · vetëm të dhëna nga Arduino";
    try { this.scene?.dispose(); } catch { /* s'kishte */ }
    this.scene = null;
    const stage = UI.$("demoStage"), id = tab === "cycle" ? this.lot : "A";
    let mod;
    try {
      mod = await Viewer.load();
      if (my !== this.seq) return;
      if (!mod.webglAvailable()) throw new Error("WebGL");
    } catch { stage.innerHTML = `<div class="empty"><b>Demonstrimi kërkon pamjen 3D.</b><p>Ky shfletues ose kjo pajisje nuk e mbështet WebGL.</p></div>`; return; }
    stage.innerHTML = "";
    this.scene = new mod.ParkingScene(stage, { lotId: id, phase: tab === "cycle" ? "dusk" : Viewer.phase, onSelect() {} });
    this.scene.setFeatures(Data.features);
    this.carPath = mod.carPath;
    if (tab === "real") return this.real(my);
    this.scene.controls.enabled = false;
    await this.prepare(my);
  },

  /* ============ Skeda 1 · cikli ============ */
  async prepare(my) {
    const s = this.scene, lot = LOTS[this.lot], d = ParkGeo.dims(lot);
    this.base = {};
    for (const k of ParkGeo.keys(lot.id)) { const st = Data.displayStatus(k); this.base[k] = { status: st === "unknown" ? "free" : st }; }
    // Rekomandimi i vërtetë i serverit për këtë parking
    this.reco = null;
    try { this.reco = await API.recommend({ sector: lot.id, hours: 3 }); } catch { /* rezervë: më i afërti */ }
    if (my !== this.seq) return;
    const freeKeys = ParkGeo.keys(lot.id).filter((k) => this.base[k].status === "free");
    if (!freeKeys.length) { const k = ParkGeo.keys(lot.id)[4]; this.base[k] = { status: "free" }; freeKeys.push(k); }
    const byWalk = (a, b) => ParkGeo.routeLength(ParkGeo.route(a)) - ParkGeo.routeLength(ParkGeo.route(b));
    this.key = this.reco?.data[0]?.key || freeKeys.sort(byWalk)[0];
    this.tariff = UI.tariffOf(this.key);
    s.update(this.base);

    let car;
    try { car = await s.heroModel("bmw_m8"); } catch { car = null; }
    if (my !== this.seq || s.disposed) return;
    this.car = car || s.traffic.mesh({ model: 0, paint: 0xe9ebee });
    this.car.rotation.order = "YXZ";
    s.scene.add(this.car);

    const x = d.spineX, z0 = d.entryZ + 11, spot = s.spots.get(this.key), R = 1.7;
    const route = ParkGeo.driveRoute(this.key).map((p) => [p[0] === x ? x + R : p[0], p[1], p[2]]);
    route[0] = [x + R, 0, d.entryZ + 5]; route[route.length - 1] = [spot.pos.x, spot.pos.y, spot.pos.z];
    const back = ParkGeo.driveRoute(this.key).slice(0, -1).reverse().map((p) => [p[0] === x ? x - R : p[0], p[1], p[2]]);
    back[back.length - 1] = [x - R, 0, z0 + 6.6]; back.push([x - R + 40, 0, z0 + 6.6]);
    this.paths = {
      inn: this.carPath([[x + 48, 0, z0 + 2.3], [x + R, 0, z0 + 2.3], [x + R, 0, d.entryZ + 5]], 6),
      park: this.carPath(route), rev: this.carPath([route.at(-1), back[0]]), out: this.carPath(back, 4),
    };
    this.spot = spot; this.d = d;
    this.steps = this.script();
    this.root.querySelector("#demoBody").innerHTML = `
      <div class="demo-caption" aria-live="polite"><small id="dmKind"></small><h2 id="dmTitle"></h2><p id="dmText"></p></div>
      <div class="demo-card" id="dmCard" hidden></div>
      <ol class="demo-log" id="dmLog"></ol>
      <footer class="demo-bar">
        <button class="btn btn-sm" id="dmPrev" aria-label="Hapi i mëparshëm">←</button><button class="btn btn-primary btn-sm" id="dmPlay"></button><button class="btn btn-sm" id="dmNext" aria-label="Hapi tjetër">→</button>
        <div class="demo-steps">${this.steps.map((st, n) => `<button data-step="${n}" title="${st.title}" aria-label="${st.title}"><i></i></button>`).join("")}</div>
        <label class="demo-auto"><input type="checkbox" id="dmAuto" ${this.auto ? "checked" : ""}> Automatik</label><button class="btn btn-sm" id="dmRestart">Nga fillimi</button>
      </footer>`;
    UI.$("dmPrev").onclick = () => this.go(this.i - 1);
    UI.$("dmNext").onclick = () => this.go(this.i + 1);
    UI.$("dmPlay").onclick = () => this.toggle();
    UI.$("dmRestart").onclick = () => { this.playing = true; this.go(0); };
    UI.$("dmAuto").onchange = (e) => { this.auto = e.target.checked; if (this.auto) this.playing = true; this.paintBar(); };
    this.root.querySelectorAll("[data-step]").forEach((b) => (b.onclick = () => this.go(+b.dataset.step)));
    this.playing = true;
    this.go(0);
    s.tickers.add((dt) => this.tick(dt));
  },

  toggle() {
    if (this.t >= 1) { this.playing = true; if (this.i < this.steps.length - 1) this.go(this.i + 1); else this.go(0); return; }
    this.playing = !this.playing;
    this.paintBar();
  },

  // Kërcimi: zbatohen hapat e mëparshëm deri në fund, pastaj nis ky
  go(i) {
    if (!this.steps || i < 0 || i >= this.steps.length) return;
    this.scene.clearRoute(); this.scene.select(null);
    this.scene.animateArm(false);
    this.sim = { status: "free", gate: false };
    UI.$("dmLog").innerHTML = "";
    for (let n = 0; n < i; n++) { this.steps[n].enter?.(true); this.steps[n].set?.(1); this.log(this.steps[n]); }
    this.i = i; this.t = 0; this.snap = true;
    this.enter();
  },
  enter() {
    const st = this.steps[this.i];
    UI.$("dmCard").hidden = true;
    UI.$("dmTitle").textContent = st.title; UI.$("dmText").textContent = st.text;
    const kind = UI.$("dmKind");
    kind.className = st.real ? "real" : "sim"; kind.textContent = `${this.i + 1} / ${this.steps.length} · ${st.real ? "Llogaritje reale e serverit" : "Simulim"}`;
    const cap = this.root.querySelector(".demo-caption");
    cap.getAnimations().forEach((a) => a.cancel());
    cap.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" });
    st.enter?.(false);
    this.log(st);
    this.paintBar();
  },
  log(st) { UI.$("dmLog").insertAdjacentHTML("afterbegin", `<li><i class="${st.real ? "real" : "sim"}"></i>${UI.esc(I18n.t(st.log || st.title))}</li>`); },
  paintBar() {
    UI.$("dmPlay").textContent = this.t >= 1 ? (this.i < this.steps.length - 1 ? "Vazhdo" : "Përsërit") : this.playing ? "Pauzë" : "Vazhdo";
    this.root.querySelectorAll("[data-step]").forEach((b) => { const n = +b.dataset.step; b.classList.toggle("done", n < this.i); b.classList.toggle("on", n === this.i); if (n === this.i) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
  },

  tick(dt) {
    if (!this.steps || !this.root) return;
    const st = this.steps[this.i], s = this.scene;
    if (this.playing && this.t < 1) {
      this.t = Math.min(1, this.t + dt / st.dur);
      if (this.t >= 1 && !(this.auto && this.i < this.steps.length - 1)) { st.set?.(1); this.paintBar(); }
      else if (this.t >= 1) { st.set?.(1); this.i++; this.t = 0; this.enter(); return; }
    }
    st.set?.(this.t);
    const bar = this.root.querySelector("[data-step].on i");
    if (bar) bar.style.width = `${this.t * 100}%`;
    // Kamera: lëvizje e butë drejt pozicionit të hapit
    const shot = st.cam(this.t), k = this.snap ? 1 : 1 - Math.exp(-2.6 * dt);
    this.snap = false;
    s.camera.position.x += (shot.p[0] - s.camera.position.x) * k; s.camera.position.y += (shot.p[1] - s.camera.position.y) * k; s.camera.position.z += (shot.p[2] - s.camera.position.z) * k;
    const c = s.controls.target;
    c.x += (shot.l[0] - c.x) * k; c.y += (shot.l[1] - c.y) * k; c.z += (shot.l[2] - c.z) * k;
    s.camera.lookAt(c);
    s.dirty = true;
  },

  place(path, d, reverse = false) {
    const p = path.at(d);
    this.car.position.set(p.x, p.y + 0.06, p.z);
    this.car.rotation.set(reverse ? -p.pitch : p.pitch, p.heading + (reverse ? Math.PI : 0), 0);
    if (LOTS[this.lot].floors > 1) {
      const L = Math.max(0, Math.min(LOTS[this.lot].floors - 1, Math.floor((p.y + 1.2) / ParkGeo.LEVEL_H)));
      if (this.scene.topShown !== L) { this.scene.level = L; this.scene.showLevels(L, true); this.scene.layoutCars(true); }
    }
    this.scene.shadowDirty = true;
  },
  setSpot(status) {
    if (this.sim.status === status) return;
    this.sim.status = status;
    this.scene.fleetHold = true;
    const st = this.scene.spots.get(this.key);
    st.moving = true;                                  // veturën e demos e vizatojmë vetë
    this.scene.traffic.clear(); st.moving = true;
    this.scene.update({ ...this.base, [this.key]: { status, mine: status === "occupied" } });
  },
  card(html) { const c = UI.$("dmCard"); if (c.hidden) { c.hidden = false; c.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" }); } if (c.dataset.h !== html) { c.dataset.h = html; c.innerHTML = html; } },

  script() {
    const { d, paths: P, spot } = this, s = this.scene, x = d.spineX, ez = d.entryZ, lot = LOTS[this.lot], S = spot.pos;
    const ease = (p) => p * p * (3 - 2 * p), car = () => this.car.position;
    const chase = (back, up, side = 0) => () => { const c = car(), h = this.car.rotation.y; return { p: [c.x - Math.sin(h) * back + Math.cos(h) * side, c.y + up, c.z - Math.cos(h) * back - Math.sin(h) * side], l: [c.x + Math.sin(h) * 3, c.y + 0.8, c.z + Math.cos(h) * 3] }; };
    const wide = (p) => ({ p: [x + 26 + p * 6, S.y + 34, ez + 26], l: [x + 16, S.y, 2] });
    const bay = (p) => ({ p: [S.x - 7 + p * 2, S.y + 7.5, S.laneZ - S.side * 7], l: [S.x, S.y, S.z] });
    const hours = Math.ceil(this.STAY_H), price = hours * this.tariff.rate_cents;
    const count = () => { const v = Object.values(this.base); return { total: v.length, occ: v.filter((q) => q.status === "occupied").length }; };
    const clock = (p) => UI.clock(p * this.STAY_H * 3600_000);
    const hold = () => { this.place(P.park, P.park.length); };
    return [
      { title: "Vetura afrohet", text: "Një shofer kërkon parking. Sistemi po e pret.", dur: 6, set: (p) => this.place(P.inn, ease(p) * P.inn.length * 0.8),
        cam: (p) => ({ p: [car().x + 9 - p * 5, 2.6, car().z + 8.5], l: [car().x - 2, 1, car().z] }) },
      { title: "Sensori e sheh veturën", text: "Sensori i hyrjes e vëren praninë para barrierës.", dur: 4, set: (p) => { const k = P.inn.length; this.place(P.inn, k * (0.8 + 0.2 * ease(p))); const cm = Math.round(320 - 262 * ease(p)); this.card(`<small>Sensori i hyrjes · simuluar</small><strong>${cm} cm</strong><p>${cm < 90 ? "Veturë para barrierës" : "Rruga e lirë"}</p>`); },
        cam: () => ({ p: [x + 10, 3.4, ez + 11], l: [x + 1.7, 0.8, ez + 4] }) },
      { title: "Lexohet targa", text: "Kamera e lexon targën dhe e krahason me rezervimet.", dur: 5, set: (p) => { this.place(P.inn, P.inn.length); const n = Math.floor(Math.min(1, p * 1.6) * this.PLATE.length); this.card(`<small>Kamera e hyrjes · simuluar</small><div class="demo-plate">${this.PLATE.slice(0, n)}<i>${"•".repeat(this.PLATE.length - n)}</i></div><p>${p > 0.7 ? "Hyrja lejohet · pa rezervim" : "Duke lexuar targën…"}</p>`); },
        cam: (p) => ({ p: [x - 2.2 + p * 0.9, 1.35, ez + 0.7], l: [x + 1.8, 0.75, ez + 4.2] }) },
      { title: "Barriera hapet", text: "Ka vend të lirë, prandaj hyrja hapet vetë.", dur: 3.5, enter: () => s.animateArm(true), set: () => this.place(P.inn, P.inn.length),
        cam: () => ({ p: [x + 8.5, 4.4, ez + 10.5], l: [x, 1.4, ez] }) },
      { title: "Zgjidhet vendi më i mirë", real: !!this.reco, text: "Serveri i krahason të gjitha vendet e lira sipas afërsisë, çmimit dhe hapësirës.", dur: 7, enter: () => { s.animateArm(true); s.select(this.key); }, set: () => {
        const r = this.reco?.data || []; if (r.length) this.card(`<small>${this.reco.considered} vende të krahasuara</small>${r.map((q, n) => `<div class="demo-rank ${n ? "" : "top"}"><b>${q.key}</b><span>${q.meters} m</span><em>${q.score}</em></div>`).join("")}`); }, cam: wide },
      { title: "Shfaqet rruga", real: true, text: "Rruga më e shkurtër për veturë, e llogaritur nëpër korsitë e parkingut.", dur: 5, enter: () => { s.animateArm(true); s.select(this.key); s.drawRoute(ParkGeo.driveRoute(this.key), { color: 0x4da3ff, walker: false }); this.card(`<small>Deri te vendi ${this.key}</small><strong>${Math.round(P.park.length)} m</strong><p>${ParkGeo.floorLabel(this.key)}</p>`); }, cam: wide },
      { title: "Vetura ndjek rrugën", text: "Shigjetat e çojnë shoferin drejt te vendi.", dur: Math.max(7, Math.min(20, P.park.length / 7.5)), enter: () => { s.animateArm(true); s.drawRoute(ParkGeo.driveRoute(this.key), { color: 0x4da3ff, walker: false }); }, set: (p) => { this.place(P.park, ease(p) * P.park.length); if (p > 0.35) s.animateArm(false); }, cam: chase(9, 4.6, 1.2) },
      { title: "Sensori e konfirmon", text: "Distanca bie nën prag: vendi është i zënë.", dur: 4.5, enter: () => { s.clearRoute(); hold(); }, set: (p) => { hold(); const cm = (9.4 - 7.2 * ease(Math.min(1, p * 1.5))).toFixed(1); this.card(`<small>Sensori i vendit · simuluar</small><strong>${cm} cm</strong><p>${cm <= 3 ? "I zënë (pragu ≤ 3 cm)" : "Duke matur…"}</p>`); }, cam: bay },
      { title: "Harta përditësohet", text: "Vendi ndërron ngjyrë në çdo ekran të lidhur, në të njëjtin çast.", dur: 5, enter: () => { hold(); this.setSpot("occupied"); s.select(null); }, set: hold, cam: (p) => ({ p: [S.x + 3, S.y + 16 + p * 16, S.z + 14], l: [S.x, S.y, S.z] }) },
      { title: "Nis kohëmatësi", text: "Koha ecën 1700 herë më shpejt për demonstrim.", dur: 5, set: (p) => { hold(); this.card(`<small>Qëndrimi · ${this.PLATE}</small><strong>${clock(p)}</strong><p>Koha e përshpejtuar</p>`); }, cam: bay },
      { title: "Ndryshojnë statistikat", text: "Zënia dhe vendet e lira rillogariten menjëherë.", dur: 5, set: (p) => { hold(); const c = count(), o = c.occ + (p > 0.35 ? 1 : 0); this.card(`<small>${lot.name}</small><strong>${c.total - o}</strong><p>vende të lira</p><div class="demo-meter"><i style="width:${(100 * o) / c.total}%"></i></div><p>${((100 * o) / c.total).toFixed(1)}% e zënë</p>`); }, cam: wide },
      { title: "Llogaritet pagesa", real: true, text: "Me tarifën e vërtetë të këtij parkingu. Ora e nisur paguhet e plotë.", dur: 6, set: () => { hold(); this.card(`<small>${this.STAY_H.toFixed(1)} orë → ${hours} orë × ${UI.money(this.tariff.rate_cents)}</small><strong>${UI.money(price)}</strong><p>Pagesë demonstruese</p>`); }, cam: bay },
      { title: "Vetura largohet", text: "Fatura është paguar, prandaj barriera hapet.", dur: 10, enter: () => { this.setSpot("free"); }, set: (p) => { const a = P.rev.length, D = a * 2.2 + P.out.length, q = ease(p) * D; if (q < a * 2.2) this.place(P.rev, q / 2.2, true); else this.place(P.out, q - a * 2.2); const near = Math.abs(car().z - ez) < 13 && Math.abs(car().x - x) < 4; if (near !== !!this.sim.gate) { this.sim.gate = near; s.animateArm(near); } }, cam: chase(10, 5.2, -1.5) },
      { title: "Vendi është përsëri i lirë", text: "Cikli mbyllet dhe vendi i ofrohet shoferit tjetër.", dur: 6, enter: () => { this.setSpot("free"); this.place(P.out, P.out.length); s.select(this.key); s.animateArm(false); }, cam: wide },
    ];
  },

  /* ============ Skeda 2 · sensorët realë ============ */
  async real(my) {
    const s = this.scene, body = this.root.querySelector("#demoBody");
    this.steps = null;
    body.innerHTML = `
      <div class="real-panel">
        <h2 id="rlTitle"></h2><p id="rlText" class="muted"></p>
        <div class="real-grid" id="rlGrid"></div>
        <h3>Ngjarjet e sensorëve</h3><ol class="demo-log still" id="rlLog"><li class="muted">Lëviz një veturë te maketa: ndryshimi shfaqet këtu.</li></ol>
      </div>`;
    let events = 0, last = null;
    const states = () => Object.fromEntries(ParkGeo.keys("A").map((k) => [k, { status: Data.displayStatus(k), verified: Data.state.spots[k]?.verified, cm: Data.state.spots[k]?.cm }]));
    const paint = async () => {
      let data;
      try { data = (await API.sensors()).data; } catch { data = null; }
      if (my !== this.seq || !this.root) return;
      const ages = (data || []).map((r) => (r.last_reading_at ? (Date.now() - new Date(r.last_reading_at.replace(" ", "T") + "Z")) / 1000 : Infinity)), age = Math.min(...ages, Infinity);
      const live = age < 30;
      UI.$("rlTitle").textContent = !data ? "Serveri nuk u arrit" : live ? "Maketa është e lidhur" : "Maketa nuk është e lidhur";
      UI.$("rlText").textContent = live ? `Matja e fundit para ${Math.max(0, Math.round(age))} s` : "Lidhe Arduino-n me USB dhe hape «Lidhja Arduino» te paneli i adminit (Chrome ose Edge). Këtu nuk shfaqet asnjë vlerë e simuluar.";
      UI.$("rlGrid").innerHTML = (data || []).map((r, n) => { const ok = ages[n] < 30 && r.sensor_ok !== false; return `<div class="real-cell ${ok ? r.status : "unknown"}"><b>${r.spot_key.split("-")[1]}</b><strong>${ok && r.distance_cm != null ? r.distance_cm.toFixed(1) : "—"}<small> cm</small></strong><span>${ok ? UI.STATUS_SQ[r.status] : "Pa sinjal"}</span></div>`; }).join("");
    };
    s.update(states());
    await paint();
    if (my !== this.seq) return;
    this.poll = setInterval(paint, 2000);
    this.es = new EventSource("/api/realtime");
    this.es.addEventListener("spot_update", (e) => {
      const d = JSON.parse(e.data);
      if (!d.key.startsWith("A-") || !this.root) return;
      Data.state.spots[d.key] = { status: d.status, cm: d.cm, verified: d.verified };
      s.update(states());
      paint();
      if (d.prev === d.status && last === d.key) return;
      last = d.key;
      if (!events++) UI.$("rlLog").innerHTML = "";
      UI.$("rlLog").insertAdjacentHTML("afterbegin", `<li><i class="real"></i><b class="mono">${UI.esc(d.key)}</b> ${UI.esc(I18n.t(UI.STATUS_SQ[d.status] || d.status))}${d.cm != null ? ` · ${d.cm.toFixed(1)} cm` : ""} <span class="muted">${new Date().toTimeString().slice(0, 8)}</span></li>`);
    });
  },
});
