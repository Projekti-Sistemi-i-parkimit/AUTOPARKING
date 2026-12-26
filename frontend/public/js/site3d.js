/* ============================================================
   Mjedisi 3D i ParkSmart3D, i përshtatur për parkingje të çdo madhësie.

     Parking 1  dhoma e maketës (beton, trarë, panele LED)
     Parking 2  garazhi i supermarketit: fasada, dyqani me xham, trarët
     Parking 3  parkingu i jashtëm: rruga, trotuaret, kioska, pemët, kodrat
     Parking 4  ndërtesa me kate: fasada me grila, shkallët, çatia me panele

   buildSite(s) thirret nga scene3d.js pasi të jenë krijuar katet (s.levels)
   dhe kthen { view(camera, niveli, vozitje) }: fsheh muret mes kamerës dhe
   vendeve, që parkingu të shihet gjithmonë.
   Përmasat vijnë nga js/lots.js — asgjë këtu nuk varet nga numri i vendeve.
   ============================================================ */
import * as THREE from "three";
import { addOutdoorVegetation } from "./vegetation3d.js";

const G = window.ParkGeo;
const H = G.LEVEL_H;
const T = window.I18n ? window.I18n.t : (s) => s;

/* ---------- Materialet (një herë për faqe — shader-at mbeten gati) ---------- */
let cached = null;
function grain(base, amount, { seam = 0, repeat = 1, spots = false } = {}) {
  const N = 256, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d"), im = g.createImageData(N, N);
  let seed = 24191;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    let v = (rnd() - 0.5) * amount;
    if (spots && rnd() > 0.965) v += rnd() > 0.5 ? 38 : -30;
    if (seam && (y % seam < 2 || (x + (Math.floor(y / seam) % 2) * (seam / 2)) % seam < 2)) v -= 24;
    for (let k = 0; k < 3; k++) im.data[i + k] = base[k] + v;
    im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function materials() {
  if (cached) return cached;
  const m = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
  return (cached = {
    lawn: m(0xffffff, { map: grain([91, 115, 65], 34), roughness: 1 }),
    yard: m(0x34404a, { map: grain([214, 216, 218], 16, { seam: 64 }), roughness: 1 }),
    asphalt: m(0xffffff, { map: grain([63, 66, 70], 25), roughness: 0.95 }),
    paving: m(0xffffff, { map: grain([158, 155, 146], 22, { seam: 64 }), roughness: 0.9 }),
    terrazzo: m(0xffffff, { map: grain([133, 136, 138], 18, { spots: true }), roughness: 0.74 }),
    slab: m(0xffffff, { map: grain([160, 167, 172], 14), roughness: 0.82 }),
    concrete: m(0xa5a49c), precast: m(0xb9bcc0), cladding: m(0xd5d7d9, { roughness: 0.65 }), light: m(0xced1ce),
    gray: m(0x858b91), band: m(0x28536b), blue: m(0x1d536e), charcoal: m(0x273643, { metalness: 0.28 }),
    steel: m(0x92a3ad, { metalness: 0.48, roughness: 0.5 }), dark: m(0x374853, { metalness: 0.36 }), louver: m(0x475762, { metalness: 0.24 }),
    white: m(0xe6e8e4), yellow: m(0xe6b444), caution: m(0xdba843), walkway: m(0x5d8390), wood: m(0x836349), kiosk: m(0x425c67),
    solar: m(0x1a3656, { metalness: 0.42, roughness: 0.32 }),
    led: m(0xe4f6ff, { emissive: 0xd4efff, emissiveIntensity: 0.95 }), warm: m(0xffe7b4, { emissive: 0xffda91, emissiveIntensity: 0.75 }),
    glass: m(0x7bb9cd, { transparent: true, opacity: 0.26, depthWrite: false, roughness: 0.22 }),
    ceiling: m(0x4a5866, { emissive: 0x1b2636, emissiveIntensity: 1 }),
    shelf: m(0x8c7660), checkout: m(0x50716a),
    goods: [0xa25447, 0xd2a356, 0x68895b, 0x547d95, 0xbea38c, 0x985e78].map((c) => m(c)),
    levels: [0x16768a, 0x366ca6, 0x548361, 0xa27441].map((c) => m(c)),
  });
}

/* ---------- Ndihmës ---------- */
const UNIT = new THREE.BoxGeometry(1, 1, 1);
const _o = new THREE.Object3D();

// Grup kutish [x, y, z, gjerësi, lartësi, thellësi] sipas materialit → një vizatim secili
class Boxes {
  constructor(s, parent) { this.s = s; this.parent = parent; this.map = new Map(); }
  add(mat, cast, ...list) {
    const id = mat.uuid + cast;
    if (!this.map.has(id)) this.map.set(id, { mat, cast, list: [] });
    this.map.get(id).list.push(...list);
    return this;
  }
  done() {
    for (const { mat, cast, list } of this.map.values()) {
      const m = this.s.own(new THREE.InstancedMesh(UNIT, mat, list.length));
      list.forEach(([x, y, z, w, h, d], i) => {
        _o.position.set(x, y, z); _o.rotation.set(0, 0, 0); _o.scale.set(w, h, d); _o.updateMatrix();
        m.setMatrixAt(i, _o.matrix);
      });
      m.castShadow = cast; m.receiveShadow = true;
      m.computeBoundingSphere();
      this.parent.add(m);
    }
    this.map.clear();
  }
}
const group = (parent) => { const g = new THREE.Group(); parent.add(g); return g; };
const steps = (from, to, step) => { const out = []; for (let v = from; v <= to + 1e-6; v += step) out.push(v); return out; };

// Sipërfaqe e sheshtë; tekstura përsëritet sipas metrave, jo sipas madhësisë
function slab(s, parent, mat, w, d, x, y, z, tile) {
  const geo = s.own(new THREE.PlaneGeometry(w, d)), uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + (uv.getX(i) - 0.5) * w) / tile, (-z + (uv.getY(i) - 0.5) * d) / tile);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.receiveShadow = true;
  parent.add(m);
}

// Tabelë me tekst në mes
function sign(s, parent, text, w, h, x, y, z, { bg = "#20576c", accent = "", small = "", rotY = 0 } = {}) {
  s.sign(parent, w, h, 768, Math.max(48, Math.round((768 * h) / w)), (c, cw, ch) => {
    c.fillStyle = bg; c.fillRect(0, 0, cw, ch);
    if (accent) { c.fillStyle = accent; c.fillRect(0, ch - Math.max(4, ch * 0.07), cw, ch); }
    c.fillStyle = "#f5f9f8"; c.textAlign = "center"; c.textBaseline = "middle";
    c.font = `bold ${Math.round(ch * (small ? 0.42 : 0.56))}px Arial`;
    c.fillText(T(text), cw / 2, ch * (small ? 0.36 : 0.51), cw * 0.94);
    if (small) { c.fillStyle = accent || "#fff"; c.font = `bold ${Math.round(ch * 0.2)}px Arial`; c.fillText(T(small), cw / 2, ch * 0.75, cw * 0.9); }
  }, x, y, z, { rotY });
}

/* ---------- Rruga publike, trotuaret dhe hyrja (Parking 2–4) ---------- */
function street(s, M, tile = 9) {
  const { halfW, spineX, entryZ } = s.dims, root = s.scene;
  const z0 = entryZ + 11, len = halfW * 2 + 150, half = len / 2;       // z0: ku fillon rruga
  slab(s, root, M.asphalt, len, 9, 0, -0.053, z0 + 4.5, tile);
  slab(s, root, M.asphalt, 9.6, 11.2, spineX, -0.052, entryZ + 5.5, tile);
  slab(s, root, M.paving, len, 2.4, 0, -0.01, z0 + 10.4, 1.6);
  const b = new Boxes(s, root);
  b.add(M.concrete, false, [0, -0.04, z0 + 9.1, len, 0.18, 0.2]);
  for (const side of [-1, 1]) {
    const edge = spineX + side * 4.8, end = side * half, w = Math.abs(end - edge), x = (edge + end) / 2;
    slab(s, root, M.paving, w, 2.2, x, 0.05, z0 - 1.3, 1.6);
    b.add(M.concrete, false, [x, -0.02, z0 - 0.12, w, 0.2, 0.2], [edge, -0.02, entryZ + 4.6, 0.2, 0.2, 8.6]);
    b.add(M.white, false, [x, -0.04, z0 + 0.35, w, 0.012, 0.11], [spineX + side * 4.4, -0.04, entryZ + 5, 0.1, 0.012, 8.5]);
  }
  for (const x of steps(-half + 3, half - 3, 6)) if (Math.abs(x - spineX) > 4) b.add(M.white, false, [x, -0.04, z0 + 4.5, 2.9, 0.012, 0.13]);
  // Vendkalimi i këmbësorëve dhe vija e ndalimit para barrierës
  for (const x of steps(-3.8, 3.8, 0.95)) b.add(M.white, false, [spineX + x, -0.04, z0 - 1.3, 0.46, 0.012, 1.9]);
  b.add(M.white, false, [spineX + 2, -0.04, entryZ + 1.9, 3.7, 0.012, 0.34]);
  b.done();
}

/* ---------- Parking 1: dhoma e maketës ---------- */
function modelRoom(s, M) {
  const { halfW, halfD } = s.dims;
  // Trarët dhe dritat shihen vetëm nga brenda: nga lart do t'i mbulonin vendet
  const over = group(s.scene), b = new Boxes(s, over);
  for (const z of [-halfD * 0.55, halfD * 0.3]) {
    b.add(M.dark, true, [0, 4.15, z, halfW * 2, 0.24, 0.32]);
    for (const x of [-halfW * 0.45, halfW * 0.45]) {
      b.add(M.dark, false, [x, 3.98, z, 2.5, 0.12, 0.7]);
      b.add(M.led, false, [x, 3.9, z, 2.3, 0.06, 0.55]);
    }
  }
  b.done();
  return { view(cam, level, driving) { over.visible = driving; } };
}

/* ---------- Parking 2: garazhi i supermarketit ---------- */
function garage(s, M) {
  const { halfW: W, halfD: D, spineX } = s.dims, root = s.scene, lot = s.lot;
  const west = group(root), east = group(root), front = group(root), roof = group(root);
  const h = 5.36, mid = h / 2 - 0.05;
  street(s, M);

  // Korridori i këmbësorëve përgjatë murit të djathtë
  const b = new Boxes(s, root);
  const walkX = W - 1.05;
  b.add(M.walkway, false, [walkX, -0.04, 0, 1.5, 0.02, D * 2 - 1]);
  for (const dx of [-0.75, 0.75]) b.add(M.white, false, [walkX + dx, -0.035, 0, 0.08, 0.02, D * 2 - 1]);

  for (const [wall, side] of [[west, -1], [east, 1]]) {
    const w = new Boxes(s, wall);
    w.add(M.cladding, true, [side * (W + 0.15), mid, 0, 0.45, h, D * 2]);
    w.add(M.band, false, [side * (W - 0.1), 1.05, 0, 0.09, 0.68, D * 2 - 0.2]);
    w.add(M.gray, false, [side * (W - 0.11), 0.33, 0, 0.09, 0.72, D * 2 - 0.2]);
    for (const z of steps(-D + 3, D - 3, 6)) {
      w.add(M.precast, false, [side * (W - 0.2), 2.53, z, 0.28, 5.1, 0.37]);
      w.add(M.gray, false, [side * (W + 0.39), 2.72, z, 0.025, 5.1, 0.065]);
    }
    w.done();
  }

  // Fasada nga rruga (e hapur te hyrja) me grila ajrimi
  const f = new Boxes(s, front);
  for (const [x0, x1] of [[-W, spineX - 5.2], [spineX + 5.2, W]]) {
    const w = x1 - x0, x = (x0 + x1) / 2;
    if (w < 0.6) continue;
    f.add(M.cladding, true, [x, mid, D + 0.05, w, h, 0.45]);
    f.add(M.gray, false, [x, 0.36, D + 0.32, w, 0.76, 0.09]);
    f.add(M.band, false, [x, 4.66, D + 0.32, w, 0.62, 0.09]);
    if (w > 6) for (const lx of steps(x0 + 4, x1 - 4, 7.6)) {
      f.add(M.dark, false, [lx, 2.55, D + 0.33, 3.15, 1.04, 0.08]);
      for (let i = 0; i < 7; i++) f.add(M.gray, false, [lx, 2.15 + i * 0.13, D + 0.39, 2.91, 0.036, 0.04]);
    }
  }
  f.add(M.band, true, [spineX, 5.42, D + 0.05, 11, 0.66, 0.75]);
  f.add(M.yellow, false, [spineX, 5.08, D + 0.4, 10.6, 0.06, 0.12]);
  f.done();
  sign(s, front, "P  •  PARKINGU I SUPERMARKETIT", 9.8, 0.52, spineX, 5.43, D + 0.45, { bg: "#28536b" });
  for (const dx of [-4.95, 4.95]) {
    b.add(M.precast, true, [spineX + dx, 2.5, D, 0.46, 5.1, 0.62]);
    b.add(M.yellow, false, [spineX + dx, 0.46, D, 0.5, 1.02, 0.66]);
  }

  // Muri i pasmë me dyqanin me xham në mes
  const cx = 3.5, half = Math.min(15.6, W - 8);
  for (const [x0, x1] of [[-W, cx - half], [cx + half, W]])
    b.add(M.precast, true, [(x0 + x1) / 2, mid, -D, x1 - x0, h, 0.45]);
  b.add(M.precast, true, [cx, 4.68, -D, half * 2, 1.3, 0.45]);
  shop(s, M, root, cx, -D, half);

  // Kolonat, trarët dhe dritat mbi vijat ku takohen rreshtat
  const xL = G.colX(lot, 0) - 2;
  const r = new Boxes(s, roof);                  // çatia dhe trarët: vetëm nga brenda (vozitja)
  const lines = [];
  for (let k = 0; k < lot.aisles - 1; k++) lines.push((G.aisleZ(lot, k) + G.aisleZ(lot, k + 1)) / 2);
  for (const z of [-D + 0.8, ...lines, D - 0.8]) {
    r.add(M.dark, false, [0, 5.05, z, W * 2 - 0.4, 0.34, 0.3]);
    for (const x of steps(-W + 9, W - 6, 9)) {
      r.add(M.dark, false, [x, 4.8, z + 0.5, 2.68, 0.13, 0.26]);
      r.add(M.led, false, [x, 4.72, z + 0.5, 2.51, 0.07, 0.22]);
    }
  }
  for (const z of lines) for (let c = 2; c < lot.cols - 1; c += 3) {
    const x = xL + (c + 1) * G.PITCH_X;
    b.add(M.precast, true, [x, 2.48, z, 0.5, 5.1, 0.5]);
    b.add(M.yellow, false, [x, 0.46, z, 0.56, 0.92, 0.56]);
  }
  b.done();

  r.add(M.ceiling, false, [0, 5.62, 0, W * 2 + 0.8, 0.4, D * 2 + 0.7]);
  // tubacionet e ajrimit nën tavan
  for (let k = 0; k < lot.aisles; k++) r.add(M.steel, false, [0, 5.05, G.aisleZ(lot, k) - 1.9, W * 2 - 3, 0.42, 0.62]);
  for (const x of steps(-W + 9, W - 6, 13.5)) r.add(M.ceiling, false, [x, 5.24, 0, 0.3, 0.36, D * 2 - 0.4]);
  r.done();
  return {
    view(cam, level, driving) {
      roof.visible = driving;
      front.visible = driving || cam.z < -4;
      west.visible = driving || cam.x > -6;
      east.visible = driving || cam.x < 6;
    },
  };
}

// Hyrja e supermarketit: xhama, rafte dhe karroca pas murit të pasmë
function shop(s, M, parent, cx, z, half) {
  const b = new Boxes(s, parent), back = z - 4.9, w = half * 2;
  b.add(M.light, false, [cx, 1.84, back, w, 3.9, 0.24], [cx - half, 1.84, z - 2.5, 0.2, 3.9, 4.8], [cx + half, 1.84, z - 2.5, 0.2, 3.9, 4.8]);
  b.add(M.shelf, false, [cx, -0.04, z - 2.5, w, 0.1, 4.8]);
  b.add(M.charcoal, false, [cx, 3.76, z - 2.5, w, 0.13, 4.8], [cx, 3.62, z - 0.1, w, 0.5, 0.2]);
  for (const x of steps(-half + 3, half - 3, 5.6)) b.add(M.warm, false, [cx + x, 3.66, z - 1.9, 3.4, 0.06, 0.2]);
  for (const x of steps(-half, half, w / 8)) b.add(M.dark, false, [cx + x, 1.65, z - 0.05, 0.11, 3.4, 0.11]);
  b.add(M.dark, false, [cx, 1.12, z - 0.05, w, 0.06, 0.07]);
  b.add(M.glass, false, [cx, 1.7, z - 0.05, w, 3.3, 0.03]);
  steps(-half + 2.6, half - 2.6, 4.4).forEach((dx, n) => {
    if (Math.abs(dx) < 1.6) return;
    const x = cx + dx, zz = z - 2.9;
    for (const e of [-1.36, 1.36]) b.add(M.shelf, false, [x + e, 1.13, zz, 0.09, 1.9, 1]);
    for (let row = 0; row < 3; row++) {
      const y = 0.45 + 0.6 * row;
      b.add(M.shelf, false, [x, y, zz, 2.85, 0.08, 1]);
      for (let i = 0; i < 8; i++) {
        const hh = 0.2 + ((i * 3 + row + n) % 5) * 0.055;
        b.add(M.goods[(n + row + (i >> 1)) % 6], false, [x - 1.14 + i * 0.327, y + 0.04 + hh / 2, zz + 0.2, 0.27, hh, 0.36]);
      }
    }
  });
  for (const x of [cx - half * 0.5, cx + half * 0.5]) b.add(M.checkout, false, [x, 0.4, z - 1.1, 2.1, 0.8, 0.8]);
  b.done();
  sign(s, parent, "SUPERMARKET", 12, 1.14, cx, 4.68, z + 0.24, { bg: "#253541", accent: "#c5dd93", small: "HYRJA E KLIENTËVE" });
  if (!s.low) { const l = new THREE.PointLight(0xffe2b5, 60, 16); l.position.set(cx, 3, z - 1.8); parent.add(l); }
}

/* ---------- Parking 3: parkingu i jashtëm ---------- */
function outdoor(s, M) {
  const { halfW: W, halfD: D, spineX, entryZ } = s.dims, root = s.scene;
  const z0 = entryZ + 11;

  // Lëndina me kodra në horizont, prapa parkingut
  const size = Math.max(620, W * 14);
  const land = s.own(new THREE.PlaneGeometry(size, size, 60, 60).rotateX(-Math.PI / 2));
  const p = land.attributes.position, uv = land.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const far = THREE.MathUtils.smoothstep(-z, D + 26, D + 100) + 0.6 * THREE.MathUtils.smoothstep(Math.abs(x), W + 60, W + 170);
    p.setY(i, (5 + 2.6 * Math.sin(x * 0.034) + 2.2 * Math.cos(z * 0.041 + x * 0.011)) * far - 0.15);
    uv.setXY(i, x / 10, -z / 10);
  }
  land.computeVertexNormals();
  const ground = new THREE.Mesh(land, M.lawn);
  ground.receiveShadow = true;
  root.add(ground);
  street(s, M);

  // Trotuari dhe bordurat rreth parkingut
  const b = new Boxes(s, root);
  const open0 = spineX - 4.7, open1 = spineX + 4.7;
  for (const side of [-1, 1]) {
    slab(s, root, M.paving, 2, D * 2 + 2.4, side * (W + 1.15), 0.09, -0.2, 1.6);
    b.add(M.concrete, true, [side * W, -0.02, 0, 0.2, 0.24, D * 2]);
  }
  slab(s, root, M.paving, W * 2 + 4.3, 2, 0, 0.09, -D - 1.15, 1.6);
  b.add(M.concrete, true, [0, -0.02, -D, W * 2, 0.24, 0.2]);
  for (const [x0, x1] of [[-W, open0], [open1, W]]) if (x1 - x0 > 0.5) {
    slab(s, root, M.paving, x1 - x0, 2, (x0 + x1) / 2, 0.09, D + 1.1, 1.6);
    b.add(M.concrete, true, [(x0 + x1) / 2, -0.02, D, x1 - x0, 0.24, 0.2]);
  }

  // Kioska, stolat dhe koshat
  const kx = spineX + 9.6, kz = entryZ + 5.6;
  b.add(M.concrete, false, [kx, -0.06, kz, 3.6, 0.16, 3.7]);
  b.add(M.kiosk, true, [kx, 1.15, kz, 2.95, 2.33, 2.94]);
  b.add(M.dark, true, [kx, 2.42, kz, 3.3, 0.19, 3.3]);
  b.add(M.glass, false, [kx, 1.6, kz + 1.49, 2.42, 1.03, 0.04], [kx - 1.49, 1.6, kz, 0.04, 1.03, 2.1]);
  b.add(M.warm, false, [kx, 2.28, kz + 1.5, 2.2, 0.06, 0.05]);
  s.lights.push([kx, 2.2, kz + 2.2, 4, false]);
  sign(s, root, "PARKSMART", 2.4, 0.34, kx, 2.42, kz + 1.67, { bg: "#194c74" });
  for (const x of steps(open1 + 12, W - 5, 13)) {
    for (let i = 0; i < 3; i++) b.add(M.wood, true, [x, 0.55, D + 1.0 + i * 0.13, 2.15, 0.09, 0.11]);
    b.add(M.wood, true, [x, 0.88, D + 1.45, 2.15, 0.16, 0.09]);
    b.add(M.charcoal, false, [x - 0.8, 0.32, D + 1.15, 0.12, 0.44, 0.38], [x + 0.8, 0.32, D + 1.15, 0.12, 0.44, 0.38], [x + 1.8, 0.47, D + 1.3, 0.42, 0.75, 0.42]);
  }

  // Shtyllat e ndriçimit
  const poles = [];
  for (const side of [-1, 1]) for (const z of steps(-D + 5, D - 5, 14)) poles.push([side * (W + 1.6), z, -side]);
  for (const x of steps(open1 + 14, W + 40, 22)) poles.push([x, z0 - 1.7, 0]);
  const rod = s.own(new THREE.CylinderGeometry(0.05, 0.1, 6, 8));
  const mesh = s.own(new THREE.InstancedMesh(rod, M.charcoal, poles.length));
  poles.forEach(([x, z, dir], i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 2.95, z));
    const dx = dir * 0.6, dz = dir ? 0 : 0.6;
    b.add(M.charcoal, false, [x + dx, 5.95, z + dz, dir ? 1.3 : 0.1, 0.09, dir ? 0.1 : 1.3], [x + dx * 1.9, 5.88, z + dz * 1.9, 0.44, 0.13, 0.36]);
    b.add(M.warm, false, [x + dx * 1.9, 5.8, z + dz * 1.9, 0.36, 0.03, 0.28]);
    s.lights.push([x + dx * 1.9, 5.76, z + dz * 1.9, dir ? 7 : 6.5, true]);
  });
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  root.add(mesh);
  b.done();

  // Bimësia: dy rreshta prapa, një në secilën anë; përpara vetëm shkurre të ulëta
  const trees = [], beds = [], hgt = [6.6, 5.8, 7.1, 6.2, 5.6, 6.9], gap = s.low ? 11 : 7.4;
  let n = 0;
  const jitter = () => ((n * 37) % 11) / 11 - 0.5;
  const tree = (x, z) => { trees.push([x + jitter() * 2.4, z + jitter() * 1.8, hgt[n % 6], (n * 2) % 3]); n++; };
  for (const x of steps(-W - 3, W + 4, gap)) tree(x, -D - 5.4);
  if (!s.low) for (const x of steps(-W - 12, W + 14, 12)) tree(x, -D - 14);
  for (const z of steps(-D + 1, D - 1, gap)) { tree(-W - 5.6, z); tree(W + 5.6, z); }
  for (const x of steps(open1 + 9, W - 2, 9)) beds.push([x, D + 4.4, 2.2, 1.1, n++ % 2 === 0]);
  for (const z of steps(-D + 6, D - 4, 15)) { beds.push([-W - 3.4, z, 1.0, 1.7, false]); beds.push([W + 3.4, z, 1.0, 1.7, true]); }
  const plants = group(root);
  addOutdoorVegetation(THREE, plants, { trees, beds, leaves: s.low ? 0.3 : 0.75 });
  plants.traverse((o) => {
    if (!o.isInstancedMesh) return;
    s.own(o); s.own(o.geometry); s.own(o.material);
    if (o.material.map) s.own(o.material.map);
    o.computeBoundingSphere();
  });
  return { view() {} };
}

/* ---------- Parking 4: ndërtesa me kate ---------- */
function building(s, M) {
  const { halfW: W, halfD: D, spineX } = s.dims, root = s.scene, lot = s.lot, r = s.ramp;
  const n = lot.floors, sides = [];
  street(s, M);

  s.levels.forEach((deck, L) => {
    const front = group(deck), west = group(deck), east = group(deck);
    sides.push({ front, west, east });
    const paint = M.levels[L % 4];
    // Brezi blu në buzë të pllakës + kolonat me ngjyrën e katit
    const b = new Boxes(s, deck);
    b.add(M.blue, false, [0, -0.3, D + 0.08, W * 2, 0.5, 0.16], [-W - 0.08, -0.3, 0, 0.16, 0.5, D * 2], [0, -0.3, -D - 0.28, W * 2, 0.5, 0.1]);
    for (const z of steps(-D + 1, D - 1, (D * 2 - 2) / 3)) for (const x of [-W + 0.45, W - 0.55]) {
      if (x > 0 && r && (Math.abs(z - r.zIn) < 3.2 || Math.abs(z - r.zOut) < 3.2)) continue;
      b.add(M.light, true, [x, 2.1, z, 0.47, 4.3, 0.52]);
      b.add(paint, false, [x, 0.4, z, 0.51, 0.86, 0.56]);
    }
    b.done();

    // Fasada: grila vertikale, trau blu dhe tabela e katit
    const f = new Boxes(s, front);
    for (const x of steps(-W + 0.3, W - 0.2, 0.66)) if (L > 0 || Math.abs(x - spineX) > 5) f.add(M.louver, false, [x, 2.5, D + 0.16, 0.085, 2.9, 0.13]);
    const x0 = L ? -W : spineX + 5;
    f.add(M.charcoal, false, [(x0 + W) / 2, 1.5, D + 0.12, W - x0, 0.1, 0.2]);
    f.add(M.blue, true, [0, 4.25, D + 0.08, W * 2, 0.55, 0.5]);
    f.done();
    sign(s, front, `KATI ${L + 1}`, 4.4, 0.5, W - 6, 4.25, D + 0.35);

    // Kangjellat anësore (majtas; djathtas vetëm jashtë lidhjeve me rampën)
    const w = new Boxes(s, west), e = new Boxes(s, east);
    w.add(M.charcoal, false, [-W, 1.42, 0, 0.11, 0.1, D * 2 - 0.4]);
    for (const z of steps(-D + 0.6, D - 0.6, 0.95)) {
      w.add(M.steel, false, [-W, 0.75, z, 0.07, 1.4, 0.09]);
      if (!r || (Math.abs(z - r.zIn) > 2.8 && Math.abs(z - r.zOut) > 2.8)) e.add(M.steel, false, [W, 1.0, z, 0.07, 0.75, 0.09]);
    }
    w.add(M.blue, false, [-W, 4.4, 0, 0.45, 0.5, D * 2]);
    w.done(); e.done();
    stairs(s, M, deck, -W - 2.45, D - 7);
  });

  // Kulmi i hyrjes me shtylla
  const c = new Boxes(s, root);
  c.add(M.blue, true, [spineX, 5.55, D + 2.0, 11, 0.6, 3.6]);
  c.add(M.caution, false, [spineX, 5.2, D + 2.0, 10.9, 0.09, 3.5]);
  for (const dx of [-5, 5]) c.add(M.light, true, [spineX + dx, 2.4, D + 3.4, 0.4, 5.4, 0.4]);
  for (const dx of [-6.4, -8, 6.4, 8, 9.6]) c.add(M.charcoal, false, [spineX + dx, 0.42, D + 3.6, 0.15, 0.84, 0.15]);
  c.done();
  const canopy = group(root);
  sign(s, canopy, "P  PARKSMART  ·  HYRJA", 10.4, 0.52, spineX, 5.55, D + 3.82);

  // Çatia me parapet dhe panele diellore (shihet vetëm te pamja e plotë)
  const roof = (s.roof = group(root)), top = n * H;
  const q = new Boxes(s, roof);
  q.add(M.slab, true, [0, top - 0.25, 0, W * 2 + 1, 0.4, D * 2 + 1]);
  q.add(M.light, false, [-W - 0.4, top + 0.25, 0, 0.24, 0.62, D * 2 + 1], [W + 0.4, top + 0.25, 0, 0.24, 0.62, D * 2 + 1],
    [0, top + 0.25, -D - 0.4, W * 2 + 1, 0.62, 0.24], [0, top + 0.25, D + 0.4, W * 2 + 1, 0.62, 0.24]);
  q.add(M.light, true, [spineX + 3, top + 0.6, -D + 5, 5.1, 1.3, 2.8], [spineX + 10, top + 0.45, -D + 5, 3.4, 0.9, 2]);
  for (const z of steps(-D + 11, D - 5, 4)) for (const x of steps(spineX + 8, W - 4, 2.6)) {
    q.add(M.steel, false, [x, top + 0.12, z, 2.41, 0.14, 2.6]);
    q.add(M.solar, false, [x, top + 0.24, z, 2.28, 0.1, 2.46]);
  }
  q.done();

  return {
    view(cam, level, driving) {
      sides.forEach(({ front, west, east }, i) => {
        const current = level >= 0 && i === level;
        front.visible = driving ? false : !current || cam.z < -4;
        west.visible = !current || driving || cam.x > -6;
        east.visible = true;
      });
    },
  };
}

// Shkallët me xham, jashtë anës së majtë
function stairs(s, M, deck, x, z) {
  const b = new Boxes(s, deck), h = H - 0.25;
  b.add(M.slab, false, [x, -0.13, z, 4.6, 0.24, 5.5]);
  b.add(M.charcoal, false, ...[[-2.19, 2.69], [0, 2.69], [2.19, 2.69], [-2.19, -2.69]].map(([dx, dz]) => [x + dx, h / 2, z + dz, 0.15, h, 0.15]));
  b.add(M.glass, false, [x, h / 2, z + 2.69, 4.45, h - 0.5, 0.05], [x - 2.19, h / 2, z, 0.05, h - 0.5, 5.35]);
  for (let i = 1; i <= 10; i++) b.add(M.light, false, [x - 0.99, i * 0.235, z + 1.83 - i * 0.355, 1.67, 0.17, 0.43], [x + 0.98, 2.35 + i * 0.235, z - 1.73 + i * 0.355, 1.67, 0.17, 0.43]);
  b.add(M.light, false, [x, 2.38, z - 2.02, 3.74, 0.18, 1.02]);
  b.done();
}

export function siteMaterials() { return materials(); }
export function buildSite(s) {
  const M = materials();
  return { physical: modelRoom, indoor: garage, outdoor, building }[s.lot.kind](s, M);
}
