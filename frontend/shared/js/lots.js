"use strict";

/* ============================================================
   Konfigurimi i parkingjeve dhe gjeometria e përbashkët (2D + 3D).

   KY SKEDAR ËSHTË BURIMI I VETËM për numrin e vendeve: e lexojnë harta 2D,
   skena 3D, paneli i adminit DHE serveri (backend/src/db/index.js e ngarkon
   me require). Për të ndryshuar madhësinë e një parkingu mjafton të
   ndryshohen "cols" / "aisles" / "floors" këtu.

   4 parkingje (sektorë në backend):
     A = Parking 1 · maketa FIZIKE me Arduino      3 × 1 × 2      =   6 vende
     B = Parking 2 · garazh i mbyllur             15 × 4 × 2      = 120 vende
     C = Parking 3 · parking i jashtëm            12 × 3 × 2      =  72 vende
     D = Parking 4 · ndërtesë me 4 kate           12 × 2 × 2 × 4  = 192 vende
                                                  (48 vende për kat)

   Planimetria: çdo "korsi" (aisle) ka një rrugë qarkullimi me nga një
   rresht vendesh në secilën anë; korsitë lidhen me një rrugë kryesore
   (spine) në anën e majtë, ku ndodhet edhe hyrja me barrierë.
   Korsia 1 është ajo MË AFËR HYRJES; numërimi P1, P2, … nis aty dhe mbush
   rreshtat nga e majta në të djathtë (rreshti majtas rrugës, pastaj djathtas).
   ============================================================ */

const LOTS = {
  A: {
    id: "A", n: 1, name: "Parking 1", title: "Maketa fizike", kind: "physical",
    tag: "Arduino IoT · live", icon: "microchip", floorName: "Përdhesë",
    cols: 3, aisles: 1, floors: 1, online: false,
  },
  B: {
    id: "B", n: 2, name: "Parking 2", title: "Garazhi i mbyllur", kind: "indoor",
    tag: "Online · rezervime", icon: "car", floorName: "Kati -1",
    cols: 15, aisles: 4, floors: 1, online: true,
  },
  C: {
    id: "C", n: 3, name: "Parking 3", title: "Parkingu i jashtëm", kind: "outdoor",
    tag: "Online · rezervime", icon: "tree", floorName: "Jashtë",
    cols: 12, aisles: 3, floors: 1, online: true,
  },
  D: {
    id: "D", n: 4, name: "Parking 4", title: "Ndërtesa me kate", kind: "building",
    tag: "Online · 4 kate", icon: "building", floorName: "Kati 1–4",
    cols: 12, aisles: 2, floors: 4, online: true,
  },
};

const ParkGeo = (() => {
  const PITCH_X = 4.0;      // gjerësia e një vendi (me vijat)
  const SPOT_W = 3.3;       // platforma e vendit
  const SPOT_D = 5.8;
  const LANE = 6.4;         // gjerësia e rrugës së korsisë
  const AISLE_PITCH = SPOT_D * 2 + LANE + 0.6;
  const ROW_OFFSET = LANE / 2 + SPOT_D / 2;
  const LEVEL_H = 4.8;      // lartësia e një kati (Parking 4)

  const lotOf = (key) => LOTS[String(key).split("-")[0]] || null;
  const numOf = (key) => parseInt(String(key).split("-P")[1], 10) || 1;
  const perFloor = (lot) => lot.cols * lot.aisles * 2;
  const total = (lot) => perFloor(lot) * lot.floors;

  // Kati i një vendi (0 = kati i parë); gjithmonë 0 për parkingjet njëkatëshe.
  function levelOf(key) {
    const lot = lotOf(key);
    if (!lot || lot.floors <= 1) return 0;
    return Math.min(lot.floors - 1, Math.floor((numOf(key) - 1) / perFloor(lot)));
  }

  // Emri i katit për përdoruesin.
  function floorLabel(key) {
    const lot = lotOf(key);
    if (!lot) return "—";
    return lot.floors > 1 ? `Kati ${levelOf(key) + 1}` : lot.floorName;
  }

  // Përmasat e planimetrisë së një parkingu (njësitë ≈ metra).
  function dims(lot) {
    const spineX = -lot.cols * 2 - 1;
    const halfD = (lot.aisles * AISLE_PITCH) / 2 + 1.2;
    return {
      spineX,
      halfW: lot.cols * 2 + 5.5,
      halfD,
      entryZ: halfD,
      coreX: spineX - 3.4, // bërthama e ashensorit/shkallëve (Parking 4)
    };
  }

  // k = indeksi gjeometrik i korsisë (0 = më larg hyrjes, z më e vogël)
  const aisleZ = (lot, k) => (k - (lot.aisles - 1) / 2) * AISLE_PITCH;
  const colX = (lot, col) => (col - (lot.cols - 1) / 2) * PITCH_X + 3.5;
  // Numri i korsisë për përdoruesin: 1 = korsia më afër hyrjes
  const laneNo = (lot, k) => lot.aisles - k;

  // Pozicioni i një vendi:
  //   { x, y, z, level, row, col, aisle, lane, side, laneZ }
  // aisle = indeksi gjeometrik i korsisë · lane = numri për përdoruesin (1 = te hyrja)
  // side: -1 = rreshti "sipër" rrugës (majtas kur vozit në korsi), +1 = "poshtë" (djathtas).
  function spotPos(key) {
    const lot = lotOf(key);
    const pf = perFloor(lot);
    const idx = (numOf(key) - 1) % pf;
    const row = Math.floor(idx / lot.cols);
    const col = idx % lot.cols;
    const aisle = lot.aisles - 1 - Math.floor(row / 2);
    const side = row % 2 === 0 ? -1 : 1;
    const laneZ = aisleZ(lot, aisle);
    const level = levelOf(key);
    return {
      x: colX(lot, col), y: level * LEVEL_H, z: laneZ + side * ROW_OFFSET,
      level, row, col, aisle, lane: laneNo(lot, aisle), side, laneZ,
    };
  }

  // Vendet e një korsie (për tabelat "Korsia 2 · P31–P60"): { from, to }
  function laneRange(lot, k, level = 0) {
    const first = level * perFloor(lot) + (lot.aisles - 1 - k) * lot.cols * 2 + 1;
    return { from: first, to: first + lot.cols * 2 - 1 };
  }

  // Rruga nga hyrja deri te vendi — listë pikash [x, y, z].
  // Në ndërtesë (kat > 1) rruga e këmbësorit kalon nga ashensori/shkallët.
  function route(key) {
    const lot = lotOf(key);
    const d = dims(lot);
    const p = spotPos(key);
    const pts = [[d.spineX, 0, d.entryZ + 5]];
    if (p.level > 0) {
      pts.push([d.spineX, 0, 0], [d.coreX, 0, 0], [d.coreX, p.y, 0], [d.spineX, p.y, 0]);
      if (p.laneZ !== 0) pts.push([d.spineX, p.y, p.laneZ]);
    } else {
      pts.push([d.spineX, 0, p.laneZ]);
    }
    pts.push([p.x, p.y, p.laneZ], [p.x, p.y, p.z - p.side * 1.6]);
    return pts;
  }

  function routeLength(pts) {
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    }
    return len;
  }

  /* ---------- Qarkullimi i veturave (vozitja 3D, shigjetat e hartave) ----------
     Përdhesja: vetura hyn nga hyrja, ecën në rrugën kryesore (drejt −z) dhe
     kthehet djathtas (+x) në korsinë e vendit.
     Ndërtesa me kate: rampa GJYSMËRRETHORE jashtë anës së djathtë. Ajo niset
     nga fundi i Korsisë 1 (më afër hyrjes) dhe mbërrin, një kat më lart, te
     fundi i korsisë së fundit. Në katet e sipërme vetura vjen pra nga rampa,
     ecën në korsinë e fundit drejt rrugës kryesore (−x), zbret nëpër të (+z)
     dhe merr korsinë e vendit (+x) — ose vazhdon te rampa për katin tjetër. */
  const RAMP_STEPS = 12;
  function ramp(lot) {
    if (!lot || lot.floors < 2 || lot.aisles < 2) return null;
    const zIn = aisleZ(lot, lot.aisles - 1), zOut = aisleZ(lot, 0);
    return { cx: dims(lot).halfW + 0.5, cz: (zIn + zOut) / 2, r: (zIn - zOut) / 2, w: 4.8, zIn, zOut };
  }
  // Pika e rampës që ngjitet nga kati `level`: t = 0 (poshtë) … 1 (një kat më lart)
  function rampPoint(lot, level, t) {
    const r = ramp(lot), a = Math.PI * t;
    return [r.cx + r.r * Math.sin(a), (level + t) * LEVEL_H, r.cz + r.r * Math.cos(a)];
  }
  // Drejtimi i qarkullimit në një korsi: +1 = largohet nga rruga kryesore (+x), −1 = drejt saj
  const laneDir = (lot, k, level = 0) => (level > 0 && ramp(lot) && k === 0 ? -1 : 1);
  // Ku mbaron rruga e një korsie në anën e djathtë (te rampa, kur lidhet me të)
  function laneEndX(lot, k, level = 0) {
    const r = ramp(lot);
    const toRamp = r && ((k === lot.aisles - 1 && level < lot.floors - 1) || (k === 0 && level > 0));
    return toRamp ? r.cx : colX(lot, lot.cols - 1) + 2;
  }

  // Rruga e VETURËS deri te vendi — listë pikash [x, y, z].
  //   from = null        → nga hyrja e parkingut
  //   from = [x, y, z]   → nga pozicioni aktual i veturës (kudo në parking)
  // Rrjeti i rrugëve: rruga kryesore + korsitë e çdo kati + rampat mes kateve;
  // zgjidhet rruga më e shkurtër (Dijkstra — rrjeti ka vetëm disa dhjetëra nyje).
  function driveRoute(key, from = null) {
    const lot = lotOf(key), d = dims(lot), p = spotPos(key), r = ramp(lot);
    if (p.level > 0 && !r) return route(key); // pa rampë s'ka rrugë veture për katet e sipërme
    const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const node = {}, adj = {}, edges = [];
    const add = (id, pt) => { node[id] = pt; adj[id] = []; };
    const link = (a, b, mid = []) => {
      const pts = [node[a], ...mid, node[b]];
      const len = routeLength(pts);
      adj[a].push({ to: b, pts, len });
      adj[b].push({ to: a, pts: pts.slice().reverse(), len });
      edges.push({ a, b, pts });
    };
    const S = (L, k) => `S${L}_${k}`, E = (L, k) => `E${L}_${k}`;
    add("IN", [d.spineX, 0, d.entryZ + 5]);
    for (let L = 0; L < lot.floors; L++) {
      for (let k = 0; k < lot.aisles; k++) {
        const y = L * LEVEL_H, z = aisleZ(lot, k);
        add(S(L, k), [d.spineX, y, z]);
        add(E(L, k), [laneEndX(lot, k, L), y, z]);
        link(S(L, k), E(L, k));
        if (k > 0) link(S(L, k - 1), S(L, k));
      }
    }
    link("IN", S(0, lot.aisles - 1));
    if (r) {
      for (let L = 0; L < lot.floors - 1; L++) {
        const mid = [];
        for (let i = 1; i < RAMP_STEPS; i++) mid.push(rampPoint(lot, L, i / RAMP_STEPS));
        link(E(L, lot.aisles - 1), E(L + 1, 0), mid);
      }
    }

    // Fillimi: hyrja, ose pika më e afërt e rrjetit nga pozicioni i veturës
    const best = {}, prev = {};
    let head = [];             // pikat para nyjës së parë (nga vetura deri te rruga)
    let startEdge = null, startPt = null;
    if (!from) best.IN = 0;
    else {
      let near = Infinity, segIdx = 0;
      for (const e of edges) {
        for (let i = 1; i < e.pts.length; i++) {
          const a = e.pts[i - 1], b = e.pts[i];
          const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
          const t = Math.max(0, Math.min(1, ((from[0] - a[0]) * ab[0] + (from[1] - a[1]) * ab[1] + (from[2] - a[2]) * ab[2]) / L2));
          const q = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
          const dd = dist3(from, q);
          if (dd < near) { near = dd; startEdge = e; startPt = q; segIdx = i; }
        }
      }
      head = near > 0.4 ? [from.slice(0, 3)] : [];
      // deri te dy skajet e asaj rruge
      const toA = [startPt, ...startEdge.pts.slice(0, segIdx).reverse()];
      const toB = [startPt, ...startEdge.pts.slice(segIdx)];
      best[startEdge.a] = routeLength(toA); prev[startEdge.a] = { via: null, pts: toA };
      best[startEdge.b] = routeLength(toB); prev[startEdge.b] = { via: null, pts: toB };
    }
    const done = new Set();
    for (;;) {
      let u = null;
      for (const id in best) if (!done.has(id) && (u === null || best[id] < best[u])) u = id;
      if (u === null) break;
      done.add(u);
      for (const e of adj[u]) {
        const nd = best[u] + e.len;
        if (best[e.to] === undefined || nd < best[e.to]) { best[e.to] = nd; prev[e.to] = { via: u, pts: e.pts }; }
      }
    }
    const pathTo = (id) => {
      const chunks = [];
      for (let cur = id; cur && prev[cur]; cur = prev[cur].via) chunks.unshift(prev[cur].pts);
      const out = [];
      if (!prev[id]) out.push(node[id]);
      for (const c of chunks) for (const pt of c) {
        const last = out[out.length - 1];
        if (!last || dist3(last, pt) > 0.01) out.push(pt);
      }
      return out;
    };

    // Mbërritja: nga cili skaj i korsisë së vendit është më afër
    const lanePt = [p.x, p.y, p.laneZ];
    const sId = S(p.level, p.aisle), eId = E(p.level, p.aisle);
    const viaS = (best[sId] ?? Infinity) + dist3(node[sId], lanePt);
    const viaE = (best[eId] ?? Infinity) + dist3(node[eId], lanePt);
    let pts;
    const sameLane = startEdge && ((startEdge.a === sId && startEdge.b === eId) || (startEdge.a === eId && startEdge.b === sId));
    if (sameLane && dist3(startPt, lanePt) <= Math.min(viaS, viaE)) pts = [startPt];
    else pts = pathTo(viaS <= viaE ? sId : eId);
    return [...head, ...pts, lanePt, [p.x, p.y, p.z - p.side * 1.6]].filter(
      (pt, i, all) => i === 0 || dist3(pt, all[i - 1]) > 0.01
    );
  }

  // Udhëzimet me fjalë (për ekranet pa 3D dhe për lexuesit e ekranit).
  function directions(key) {
    const lot = lotOf(key);
    const p = spotPos(key);
    const steps = [`Hyr në ${lot.name} nga hyrja kryesore`];
    if (lot.floors > 1) {
      steps.push(p.level > 0 ? `Merr ashensorin/shkallët (ose rampën me veturë) deri te Kati ${p.level + 1}` : "Qëndro në Katin 1");
    }
    if (lot.aisles > 1) {
      steps.push(p.lane === 1
        ? "Te korsia e parë (Korsia 1) kthehu djathtas"
        : `Ec drejt, kalo ${p.lane - 1 === 1 ? "një korsi" : `${p.lane - 1} korsi`} dhe te Korsia ${p.lane} kthehu djathtas`);
    } else {
      steps.push("Kthehu djathtas te rruga e parkingut");
    }
    const nth = p.col === 0 ? "i pari" : `i ${p.col + 1}-ti`;
    steps.push(`Vendi ${key} është ${nth} në anën e ${p.side < 0 ? "majtë" : "djathtë"}`);
    return steps;
  }

  // Rreshtat për pamjen 2D: [[çelësa…], …] për një kat.
  function rows(lotId, level = 0) {
    const lot = LOTS[lotId];
    const pf = perFloor(lot);
    const out = [];
    for (let r = 0; r < lot.aisles * 2; r++) {
      out.push(Array.from({ length: lot.cols }, (_, c) => `${lotId}-P${level * pf + r * lot.cols + c + 1}`));
    }
    return out;
  }

  // Të gjithë çelësat e një parkingu (ose të një kati të tij).
  function keys(lotId, level = null) {
    const lot = LOTS[lotId];
    const pf = perFloor(lot);
    const from = level == null ? 1 : level * pf + 1;
    const to = level == null ? total(lot) : (level + 1) * pf;
    const out = [];
    for (let i = from; i <= to; i++) out.push(`${lotId}-P${i}`);
    return out;
  }

  return {
    PITCH_X, SPOT_W, SPOT_D, LANE, AISLE_PITCH, ROW_OFFSET, LEVEL_H,
    lotOf, numOf, perFloor, levelOf, floorLabel, dims, aisleZ, colX, laneNo, laneRange, spotPos,
    route, routeLength, directions, rows, keys, total,
    ramp, rampPoint, laneDir, laneEndX, driveRoute,
  };
})();

// Shfletuesi: variabla globale · Node (serveri dhe testet): module.exports
if (typeof window !== "undefined") {
  window.LOTS = LOTS;
  window.ParkGeo = ParkGeo;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = { LOTS, ParkGeo };
}
