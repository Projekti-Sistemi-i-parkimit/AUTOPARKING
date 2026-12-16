"use strict";

/* ============================================================
   Harta 2D e parkingut — planimetri SVG e vizatuar nga e njëjta
   gjeometri si pamja 3D (js/lots.js → ParkGeo).

   - Çdo vend vizatohet I PLOTË dhe harta shkallëzohet vetë sipas ekranit.
     Parkingjet e mëdha (72–192 vende) kanë butona zmadhimi (+ / − / përshtat):
     harta e zmadhuar rrëshqet brenda kornizës dhe vendi i zgjedhur mbahet
     në pamje.
   - Ngjyrat: e gjelbër = i lirë, e kuqe = i zënë, portokalli = i rezervuar,
     blu = vetura ime, gri = pa sinjal.
   - Rrugët me shigjeta drejtimi dhe tabela «KORSIA n · P..–P..», HYRJA / DALJA
     me barrierat (Parking 1 ka dy barriera si maketa, plus ekranin LCD),
     ashensori dhe rampa e veturave mes kateve (Parking 4).
   - Navigimi: rruga nga hyrja deri te vendi vizatohet mbi hartë.

   Përdorimi:
     Map2D.render(stage, {
       lotId, level, selected, routeKey,
       states: { "B-P7": { status, mine, verified, cm, held } },
       gates:  { in: "open"|"closed", out: "open"|"closed" },
       onSelect(key)
     });
     Map2D.lcdMessage(["P3 I REZERVUAR", "Ndërro vendin!"], 6000)   // LCD-ja e maketës
   ============================================================ */

const Map2D = (() => {
  const G = window.ParkGeo;
  const U = 10; // njësi SVG për metër
  const STATUS_SQ = { free: "I lirë", occupied: "I zënë", reserved: "Rezervuar", unknown: "Pa sinjal" };
  const WORD = { free: "i lirë", occupied: "i zënë", reserved: "rezervuar", unknown: "pa sinjal", mine: "vetura ime" };
  const ZOOMS = [1, 1.5, 2, 3, 4];

  const n = (v) => +(v * U).toFixed(1);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const zoomOf = {};   // lotId → zmadhimi i zgjedhur nga përdoruesi
  let last = null;     // vizatimi i fundit: { stage, o, lcd: {x, z}, lcdHtml }
  let lcdMsg = null;   // njoftimi i përkohshëm i LCD-së: { lines, until }

  // Shigjetë drejtimi (bazë: drejton lart, d.m.th. drejt −z)
  const arrow = (x, z, deg) =>
    `<path class="m2-arrow" d="M0,-9 L7,4 L2.2,2 L2.2,10 L-2.2,10 L-2.2,2 L-7,4Z" transform="translate(${n(x)} ${n(z)}) rotate(${deg})"/>`;

  // Veturë e parë nga lart (qendra në 0,0; hunda lart)
  const car = (x, z, flip) => `
    <g class="m2-car" transform="translate(${n(x)} ${n(z)})${flip ? " rotate(180)" : ""}">
      <rect x="-9.5" y="-17" width="19" height="34" rx="6.5"/>
      <rect class="glass" x="-7.2" y="-9.5" width="14.4" height="7.5" rx="2.6"/>
      <rect class="glass" x="-6.8" y="5.5" width="13.6" height="5.5" rx="2.2"/>
      <rect class="lamp" x="-8.2" y="-16.5" width="4.6" height="2" rx="1"/><rect class="lamp" x="3.6" y="-16.5" width="4.6" height="2" rx="1"/>
    </g>`;

  // Barriera: shtylla + krahu (i kuq i mbyllur / i gjelbër i ngritur)
  function gate(spineX, z, open) {
    const px = spineX - 3.3;
    return `
      <g class="m2-gate ${open ? "open" : "closed"}">
        <line class="bar" x1="${n(px)}" y1="${n(z)}" x2="${n(spineX + 3.3)}" y2="${n(z)}" transform="rotate(${open ? -72 : 0} ${n(px)} ${n(z)})"/>
        <circle class="post" cx="${n(px)}" cy="${n(z)}" r="5"/>
      </g>`;
  }

  /* ---------- LCD 16×2 e maketës (tekstet te js/lcd.js) ---------- */
  const LCD_W = 11.4, LCD_H = 5, CELL = 0.66;
  const lcdLines = (states) => (lcdMsg && Date.now() < lcdMsg.until ? lcdMsg.lines : ParkLcd.idle(states));

  // Çdo shkronjë në qelizën e vet, si në ekranin e vërtetë; tri shenjat e
  // posaçme (▢ ■ ▣) vizatohen si forma që të mos varen nga fonti.
  function lcdBody(lines, lx, lz) {
    let s = "";
    lines.slice(0, 2).forEach((line, row) => {
      const y = lz + 1.6 + row * 1.9;
      ParkLcd.cells(line).forEach((ch, i) => {
        if (ch === " ") return;
        const cx = lx + 0.42 + i * CELL + CELL / 2;
        if (ch === ParkLcd.FREE || ch === ParkLcd.FULL || ch === ParkLcd.WARN) {
          const w = 4.6, h = 6.6, x = n(cx) - w / 2, yy = n(y) - h / 2;
          s += `<rect class="g ${ch === ParkLcd.FULL ? "full" : "open"}" x="${x.toFixed(1)}" y="${yy.toFixed(1)}" width="${w}" height="${h}" rx="0.8"/>`;
          if (ch === ParkLcd.WARN) s += `<rect class="g full" x="${(x + 1.5).toFixed(1)}" y="${(yy + 2.2).toFixed(1)}" width="${w - 3}" height="${h - 4.4}"/>`;
        } else {
          s += `<text x="${n(cx)}" y="${n(y)}">${esc(ch)}</text>`;
        }
      });
    });
    return s;
  }

  function refreshLcd() {
    if (!last || !last.lcd || !last.stage.isConnected) return;
    const body = last.stage.querySelector(".m2-lcd-body");
    if (!body) return;
    const html = lcdBody(lcdLines(last.o.states || {}), last.lcd.x, last.lcd.z);
    if (html !== last.lcdHtml) { body.innerHTML = html; last.lcdHtml = html; }
  }
  // Ekrani i zakonshëm ndërron vetë (numërimi ↔ harta e vendeve), si në firmware
  setInterval(refreshLcd, 1000);

  function lcdMessage(lines, ms = 4000) {
    lcdMsg = { lines, until: Date.now() + ms };
    refreshLcd();
    setTimeout(refreshLcd, ms + 60);
  }

  /* ---------- Zmadhimi ---------- */
  // Gjerësia "përshtat" (zoom 1) e hartës në piksel: e gjithë harta futet në
  // kornizë (gjerësi + lartësia maksimale e CSS-it, kur ka).
  function fitWidth(scroll, vb) {
    const cs = getComputedStyle(scroll);
    const availW = scroll.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const mh = parseFloat(cs.maxHeight); // "none" (telefon) → pa kufi lartësie
    const availH = Number.isFinite(mh) ? mh - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) : Infinity;
    return Math.max(120, Math.min(availW, (availH * vb.w) / vb.h));
  }

  // Vendos madhësinë e hartës për zmadhimin z (1 = e gjitha në kornizë).
  function layout(scroll, svg, vb, z, keepCenter) {
    const cx = (scroll.scrollLeft + scroll.clientWidth / 2) / Math.max(1, scroll.scrollWidth);
    const cy = (scroll.scrollTop + scroll.clientHeight / 2) / Math.max(1, scroll.scrollHeight);
    scroll.classList.remove("zoomed");
    svg.style.width = "";
    const base = fitWidth(scroll, vb);
    svg.style.width = Math.round(base * z) + "px";
    scroll.classList.toggle("zoomed", z > 1);
    if (keepCenter) {
      scroll.scrollLeft = cx * scroll.scrollWidth - scroll.clientWidth / 2;
      scroll.scrollTop = cy * scroll.scrollHeight - scroll.clientHeight / 2;
    }
    return base;
  }

  // Kur ndryshon gjerësia e kornizës (dritarja, rrotullimi i telefonit) harta ripërshtatet
  const resizeObs = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
    if (!last || !last.stage.isConnected || !last.relayout) return;
    const w = last.stage.clientWidth;
    if (w && w !== last.w) { last.w = w; last.relayout(); }
  });

  // Sjell një element të hartës (vendin e zgjedhur) në mes të kornizës.
  function centerOn(scroll, el) {
    if (!el) return;
    const a = el.getBoundingClientRect(), b = scroll.getBoundingClientRect();
    scroll.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
    scroll.scrollTop += a.top + a.height / 2 - (b.top + b.height / 2);
  }

  function render(stage, o) {
    const lot = window.LOTS[o.lotId];
    if (!lot || !stage) return;
    const d = G.dims(lot);
    const level = o.level || 0;
    const states = o.states || {};
    const physical = lot.kind === "physical";
    const gates = o.gates || {};
    const ramp = G.ramp(lot);
    const upper = level > 0;          // kat i sipërm: s'ka hyrje — vjen nga rampa

    const xL = G.colX(lot, 0) - G.PITCH_X / 2;
    const xR = G.colX(lot, lot.cols - 1) + G.PITCH_X / 2;
    const left = d.spineX - 4.6, right = xR + 1.2;
    const top = -d.halfD, bottom = d.halfD;
    const padTop = physical ? 5.4 : 1;
    const padBottom = physical ? 7.4 : 5.6;
    const rampRight = ramp ? ramp.cx + ramp.r + ramp.w / 2 + 0.8 : right;
    const vb = { x: n(left - 1), y: n(top - padTop), w: n(Math.max(right, rampRight) - left + 2), h: n(bottom - top + padTop + padBottom) };

    let s = "";
    // Sipërfaqja + rrugët
    s += `<rect class="m2-ground" x="${n(left)}" y="${n(top)}" width="${n(right - left)}" height="${n(bottom - top)}" rx="12"/>`;

    // Rampa e veturave mes kateve (gjysmërreth jashtë anës së djathtë)
    if (ramp) {
      const ro = ramp.r + ramp.w / 2, ri = ramp.r - ramp.w / 2;
      const up = level < lot.floors - 1;
      s += `<path class="m2-road m2-ramp" d="M${n(ramp.cx)},${n(ramp.cz + ro)} A${n(ro)},${n(ro)} 0 0 0 ${n(ramp.cx)},${n(ramp.cz - ro)}
              L${n(ramp.cx)},${n(ramp.cz - ri)} A${n(ri)},${n(ri)} 0 0 1 ${n(ramp.cx)},${n(ramp.cz + ri)} Z"/>
            <path class="m2-dash" fill="none" d="M${n(ramp.cx)},${n(ramp.cz + ramp.r)} A${n(ramp.r)},${n(ramp.r)} 0 0 0 ${n(ramp.cx)},${n(ramp.cz - ramp.r)}"/>`;
      // shigjetat ndjekin drejtimin e ngjitjes (nga Korsia 1 lart te korsia e fundit)
      for (const t of [0.22, 0.5, 0.78]) {
        const p = G.rampPoint(lot, 0, t);
        s += arrow(p[0], p[2], 90 - 180 * t);
      }
      s += `<text class="m2-ramp-t" x="${n(ramp.cx + ramp.r * 0.42)}" y="${n(ramp.cz - 1)}">RAMPA</text>
            <text class="m2-ramp-s" x="${n(ramp.cx + ramp.r * 0.42)}" y="${n(ramp.cz + 1.1)}">${up ? `↑ Kati ${level + 2}` : `nga Kati ${level}`}</text>`;
      if (up && upper) s += `<text class="m2-ramp-s" x="${n(ramp.cx + ramp.r * 0.42)}" y="${n(ramp.cz + 2.8)}">↓ Kati ${level}</text>`;
    }

    const roadTop = physical ? top - 4.4 : G.aisleZ(lot, 0) - G.LANE / 2;
    // Kat i sipërm: rruga kryesore lidh vetëm korsitë (hyrja është në përdhesë)
    const roadBottom = upper ? G.aisleZ(lot, lot.aisles - 1) + G.LANE / 2 : bottom + 4.6;
    s += `<rect class="m2-road" x="${n(d.spineX - 3.2)}" y="${n(roadTop)}" width="${n(6.4)}" height="${n(roadBottom - roadTop)}" rx="4"/>`;
    for (let k = 0; k < lot.aisles; k++) {
      const z = G.aisleZ(lot, k);
      const endX = Math.max(xR + 0.6, G.laneEndX(lot, k, level) + (ramp ? 0.2 : 0));
      const dir = G.laneDir(lot, k, level);
      s += `<rect class="m2-road" x="${n(d.spineX)}" y="${n(z - G.LANE / 2)}" width="${n(endX - d.spineX)}" height="${n(G.LANE)}" rx="4"/>`;
      s += `<line class="m2-dash" x1="${n(d.spineX + 3.6)}" y1="${n(z)}" x2="${n(xR)}" y2="${n(z)}"/>`;
      const deg = dir > 0 ? 90 : 270;
      s += arrow(xL + 1.6, z, deg);
      if (lot.cols > 4) s += arrow(xR - 1.8, z, deg);
      // Tabela e korsisë (parkingjet me më shumë se një korsi): «KORSIA 2 · P31–P60»
      if (lot.aisles > 1) {
        const r = G.laneRange(lot, k, level);
        const text = `KORSIA ${G.laneNo(lot, k)} · P${r.from}–P${r.to}`;
        const w = text.length * 0.52 + 1.2, mx = (xL + xR) / 2;
        s += `<rect class="m2-lane-bg" x="${n(mx - w / 2)}" y="${n(z - 0.75)}" width="${n(w)}" height="${n(1.5)}" rx="4"/>
              <text class="m2-lane-t" x="${n(mx)}" y="${n(z)}">${esc(text)}</text>`;
      }
    }
    s += `<line class="m2-dash" x1="${n(d.spineX)}" y1="${n(physical ? top + 2.4 : roadTop + 1)}" x2="${n(d.spineX)}" y2="${n(Math.min(bottom - 0.8, roadBottom - 1))}"/>`;
    if (upper) {
      // qarkullimi në katet e sipërme: nga korsia e fundit poshtë drejt Korsisë 1
      if (lot.aisles > 1) s += arrow(d.spineX, (G.aisleZ(lot, 0) + G.aisleZ(lot, 1)) / 2, 180);
    } else {
      s += arrow(d.spineX, bottom - 2.4, 0);
      if (physical) s += arrow(d.spineX, top + 4.2, 0);
    }

    if (lot.floors > 1) {
      s += `<text class="m2-level" x="${n(right)}" y="${n(bottom + 2.8)}">KATI ${level + 1}${upper ? " · hyrja nga rampa" : ""}</text>`;
    }

    // Vendet
    for (const row of G.rows(o.lotId, level)) {
      for (const key of row) {
        const p = G.spotPos(key);
        const st = states[key] || { status: "unknown" };
        const cls = st.mine ? "mine" : st.status || "unknown";
        const x = p.x - G.SPOT_W / 2, z = p.z - G.SPOT_D / 2;
        const label = key.split("-")[1];
        // Etiketa (dhe fjala poshtë saj) rri nga ana e rrugës; vetura/shenja
        // në pjesën tjetër të vendit — asgjë nuk mbivendoset.
        const ty = p.side < 0 ? p.z + 1.45 : p.z - 1.95;
        const wy = ty + 0.9;
        const cy = p.z + p.side * 0.95;
        let inner = "";
        if (st.status === "occupied" || st.mine) inner += car(p.x, cy, p.side > 0);
        else if (st.status === "reserved") inner += `<text class="m2-mark" x="${n(p.x)}" y="${n(cy)}">R</text>`;
        else if (st.status === "unknown" || !st.status) inner += `<text class="m2-mark" x="${n(p.x)}" y="${n(cy)}">?</text>`;
        else inner += `<text class="m2-mark p" x="${n(p.x)}" y="${n(cy)}">P</text>`;
        if (st.mine) inner += `<text class="m2-star" x="${n(p.x)}" y="${n(cy)}">★</text>`;
        inner += `<text class="m2-id" x="${n(p.x)}" y="${n(ty)}">${esc(label)}</text>`;
        // Maketa: dikush ka parkuar te një vend i REZERVUAR (rezervuesi s'ka skanuar ende)
        const intruder = physical && st.status === "occupied" && st.held && !st.verified && !st.mine;
        if (physical) {
          // Maketa: sensori (cm) për vendet e lira, gjendja e QR-së për të zënat
          let word = WORD[cls];
          if (intruder) word = "i rezervuar!";
          else if (st.status === "occupied" && !st.mine) word = st.verified ? "QR ✓" : "pa QR";
          else if (st.status === "free" && typeof st.cm === "number") word = `${st.cm.toFixed(1)} cm`;
          inner += `<text class="m2-word" x="${n(p.x)}" y="${n(wy)}">${esc(word)}</text>`;
        }
        const title = `${key} — ${st.mine ? "Vetura ime" : intruder ? "I zënë · vend i rezervuar" : STATUS_SQ[st.status] || "Pa sinjal"}`;
        s += `<g class="m2-spot ${cls}${key === o.selected ? " sel" : ""}${physical && st.status === "occupied" && !st.verified ? " noqr" : ""}${intruder ? " held" : ""}" data-spot="${esc(key)}" tabindex="0" role="button" aria-label="${esc(title)}">
          <title>${esc(title)}</title>
          <rect class="base" x="${n(x)}" y="${n(z)}" width="${n(G.SPOT_W)}" height="${n(G.SPOT_D)}" rx="5"/>${inner}
          ${key === o.selected ? `<rect class="m2-ring" x="${n(x) - 3}" y="${n(z) - 3}" width="${n(G.SPOT_W) + 6}" height="${n(G.SPOT_D) + 6}" rx="7"/>` : ""}
        </g>`;
      }
    }

    // Rruga e navigimit (vetëm pjesa në këtë kat)
    if (o.routeKey && G.lotOf(o.routeKey) === lot && G.levelOf(o.routeKey) === level) {
      const y = level * G.LEVEL_H;
      const pts = G.route(o.routeKey).filter((p) => Math.abs(p[1] - y) < 0.01).map((p) => [p[0], p[2]]);
      if (pts.length > 1) {
        // Rruga mbaron te buza e vendit (nga ana e rrugës) — etiketa e vendit mbetet e lexueshme
        const tp = G.spotPos(o.routeKey);
        pts[pts.length - 1] = [tp.x, tp.z - tp.side * (G.SPOT_D / 2 + 0.15)];
        const line = pts.map((p) => `${n(p[0])},${n(p[1])}`).join(" ");
        const end = pts[pts.length - 1], start = pts[0];
        s += `<polyline class="m2-route-bg" points="${line}"/><polyline class="m2-route" points="${line}"/>
          ${level > 0 ? "" : `<circle class="m2-route-start" cx="${n(start[0])}" cy="${n(start[1])}" r="6"/>`}
          <circle class="m2-pin-pulse" cx="${n(end[0])}" cy="${n(end[1])}" r="7"/>
          <circle class="m2-pin" cx="${n(end[0])}" cy="${n(end[1])}" r="6"/>`;
      }
    }

    // Ashensori vizatohet mbi rrugë — rruga del prej tij dhe mbishkrimi mbetet i lexueshëm
    if (lot.floors > 1) {
      s += `<rect class="m2-core" x="${n(left + 0.25)}" y="${n(-2.4)}" width="${n(1.5)}" height="${n(4.8)}" rx="3"/>
            <text class="m2-core-t" x="${n(left + 1)}" y="${n(0)}" transform="rotate(-90 ${n(left + 1)} ${n(0)})">ASHENSOR</text>`;
    }

    // Hyrja / dalja
    const inOpen = gates.in === "open", outOpen = gates.out === "open";
    let lcd = null;
    if (physical) {
      s += gate(d.spineX, bottom, inOpen);
      s += gate(d.spineX, top + 1.6, outOpen);
      s += `<text class="m2-gate-t in" x="${n(d.spineX)}" y="${n(bottom + 2.6)}">▲ HYRJA</text>
            <text class="m2-gate-s ${inOpen ? "open" : ""}" x="${n(d.spineX)}" y="${n(bottom + 4.5)}">barriera ${inOpen ? "e hapur" : "e mbyllur"}</text>
            <text class="m2-gate-t out" x="${n(d.spineX)}" y="${n(top - 3.6)}">▲ DALJA</text>
            <text class="m2-gate-s ${outOpen ? "open" : ""}" x="${n(d.spineX)}" y="${n(top - 1.7)}">barriera ${outOpen ? "e hapur" : "e mbyllur"}</text>`;
      // Ekrani LCD i maketës — të njëjtat tekste si në ekranin e vërtetë
      lcd = { x: d.spineX + 5.2, z: bottom + 1.3 };
      const body = lcdBody(lcdLines(states), lcd.x, lcd.z);
      s += `<g class="m2-lcd"><rect class="box" x="${n(lcd.x)}" y="${n(lcd.z)}" width="${n(LCD_W)}" height="${n(LCD_H)}" rx="5"/>
              <g class="m2-lcd-body">${body}</g></g>
            <text class="m2-lcd-cap" x="${n(lcd.x + LCD_W)}" y="${n(lcd.z - 0.45)}">LCD e maketës</text>`;
      lcd.html = body;
    } else if (!upper) {
      s += gate(d.spineX, bottom, false);
      s += `<text class="m2-gate-t in start" x="${n(d.spineX + 3.7)}" y="${n(bottom + 2.8)}">▲ HYRJA · DALJA ▼</text>`;
    }

    // Korniza: harta rrëshqet brenda .m2-scroll; butonat e zmadhimit rrinë në qoshe
    const old = stage.querySelector(".m2-scroll");
    const sameMap = !!old && last && last.stage === stage && last.o.lotId === o.lotId && (last.o.level || 0) === level;
    const keepX = old ? old.scrollLeft : 0, keepY = old ? old.scrollTop : 0;
    stage.classList.add("is2d");
    stage.innerHTML = `
      <div class="m2-scroll">
        <svg class="map2d k-${lot.kind}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" style="aspect-ratio:${vb.w}/${vb.h}"
          preserveAspectRatio="xMidYMid meet" role="group" aria-label="Harta 2D · ${esc(lot.name)}">${s}</svg>
      </div>
      <div class="m2-tools" role="group" aria-label="Zmadhimi i hartës">
        <button type="button" data-z="in" title="Zmadho" aria-label="Zmadho">＋</button>
        <button type="button" data-z="out" title="Zvogëlo" aria-label="Zvogëlo">－</button>
        <button type="button" data-z="fit" title="Përshtat në ekran" aria-label="Përshtat në ekran">⤢</button>
      </div>`;
    const scroll = stage.querySelector(".m2-scroll"), svg = stage.querySelector("svg");

    // Zmadhimi: i përdoruesit, ose automatik kur vendet dalin shumë të vogla (telefon)
    let zoom = zoomOf[o.lotId];
    if (zoom == null) {
      const spotPx = (fitWidth(scroll, vb) / vb.w) * n(G.SPOT_W);
      zoom = spotPx >= 24 ? 1 : ZOOMS.find((z) => spotPx * z >= 28) || ZOOMS[ZOOMS.length - 1];
    }
    const syncTools = () => {
      stage.querySelector('[data-z="in"]').disabled = zoom >= ZOOMS[ZOOMS.length - 1];
      stage.querySelector('[data-z="out"]').disabled = zoom <= 1;
      stage.querySelector('[data-z="fit"]').disabled = zoom <= 1;
    };
    layout(scroll, svg, vb, zoom, false);
    syncTools();
    const selEl = o.selected ? stage.querySelector(`[data-spot="${CSS.escape(o.selected)}"]`) : null;
    if (sameMap) {
      scroll.scrollLeft = keepX; scroll.scrollTop = keepY;
      // zgjedhje e re (ose rrugë e re) → sille në pamje
      if (zoom > 1 && selEl && (last.o.selected !== o.selected || last.o.routeKey !== o.routeKey)) centerOn(scroll, selEl);
    } else if (zoom > 1) {
      if (selEl) centerOn(scroll, selEl);
      else { scroll.scrollLeft = 0; scroll.scrollTop = scroll.scrollHeight; } // nis te hyrja (poshtë majtas)
    }
    stage.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => {
      const i = ZOOMS.indexOf(zoom);
      zoom = b.dataset.z === "fit" ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + (b.dataset.z === "in" ? 1 : -1)))];
      zoomOf[o.lotId] = zoom;
      layout(scroll, svg, vb, zoom, true);
      syncTools();
    }));

    stage.querySelectorAll("[data-spot]").forEach((g) => {
      g.addEventListener("click", () => o.onSelect?.(g.dataset.spot));
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); o.onSelect?.(g.dataset.spot); }
      });
    });
    if (resizeObs && (!last || last.stage !== stage)) {
      if (last) resizeObs.unobserve(last.stage);
      resizeObs.observe(stage);
    }
    last = {
      stage, o, lcd, lcdHtml: lcd ? lcd.html : "", w: stage.clientWidth,
      relayout: () => layout(scroll, svg, vb, zoom, true),
    };
  }

  return { render, lcdMessage };
})();

window.Map2D = Map2D;
