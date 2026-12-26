/* ============================================================
   Skena 3D e parkingut (three.js) — modul ES.

   Një klasë, katër lloje parkingjesh (shih js/lots.js). TË KATËR punojnë
   njësoj: zgjedhja e vendit, rruga me shigjeta, vozitja nga hyrja deri te
   vendi dhe pamja live e gjendjes.
     physical  Parking 1: maketa me Arduino — dy barriera, sensorë dhe LCD si në model
     indoor    Parking 2: garazh i mbyllur (120 vende)
     outdoor   Parking 3: parking i jashtëm me pemë (72 vende)
     building  Parking 4: ndërtesë me 4 kate (192 vende) — prerje sipas katit,
               ashensor për këmbësorët dhe rampë gjysmërrethore për veturat

   API:
     const s = new ParkingScene(el, { lotId, onSelect, onPark, getPlate, onLevel, onDrive });
     s.update({ "B-P1": { status, mine, verified, held }, … })   gjendja live
     s.select(key)            thekson një vend
     s.navigateTo(key)        shigjeta + "këmbësor" + fluturim kamere te vendi
     s.clearRoute()  s.setLevel(n)  s.resetView()  s.setAutoRotate(bool)
     s.setBarrier("in"|"out", "open"|"closed")  s.lcdMessage([r1, r2], ms)
     s.toggleDrive()  s.dispose()

   SHPEJTËSIA (parkingjet kanë deri 192 vende):
   - vendet, vijat, ndaluesit dhe veturat vizatohen me InstancedMesh — disa
     thirrje vizatimi për kat, sado vende të ketë;
   - pjesët e palëvizshme (mure, kolona, vija) bashkohen sipas materialit;
   - numrat e vendeve janë në NJË teksturë (atlas), jo një teksturë për vend;
   - modeli i detajuar i veturës (GLB) përdoret vetëm për veturat më afër
     kamerës; më të largëtat vizatohen me versionin e lehtë të tij;
   - hijet llogariten vetëm kur skena ndryshon, jo në çdo kuadër;
   - WebGL-i krijohet NJË herë për faqe dhe ripërdoret kur ndërrohet parkingu
     (ndërrimi është i menjëhershëm, pa ripërpilim të shader-ave);
   - vizatimi bëhet vetëm kur diçka ndryshon ose gjatë animacioneve.
   Në pajisje me prekje hijet kanë hartë më të vogël, më pak vetura marrin
   modelin e plotë dhe vozitja ka butona në ekran.
   ============================================================ */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { buildSite, siteMaterials } from "./site3d.js";
import { Traffic, carPath, headlights } from "./traffic3d.js";
import { buildCity } from "./city3d.js";
import { Bays, bayUniforms, WAVE } from "./bays3d.js";
import { buildMaket } from "./maket3d.js";
import { StageUI, firstLight } from "./stage3d.js";
export { carPath };

const G = window.ParkGeo;
const LOTS = window.LOTS;
const Lcd = window.ParkLcd;
const H = G.LEVEL_H;
const T = window.I18n ? window.I18n.t : (s) => s; // tekstet e vizatuara në canvas

const COLORS = { free: 0x20dc9a, occupied: 0xff5368, reserved: 0xffbd4a, unknown: 0x7d8aa0, mine: 0x2bb8ff };
const PAINTS = [0xe9ebee, 0xa3221f, 0x1c2f52, 0x1f63b0, 0x9aa3ad, 0x24272c, 0x5c6670, 0x6e1f24];
// Veturat e parkuara: pesë modele të ParkSmart3D (versionet e lehta).
//   paint = materialet e karrocerisë që marrin ngjyrë; flip = modeli shikon nga prapa
const FLEET = [
  { file: "bmw_m8", paint: null, flip: true },
  { file: "2018_audi", paint: /^CarPaint$/ },
  { file: "sports_car", paint: null },
  { file: "1983_audi", paint: /^body(_2)?$/ },
  { file: "audi_r8", paint: /^body$/ },
];
const CAR_MODEL = "assets/models/cars/audi_rs7.glb";
// Veturat që mund të zgjidhen te «Vozit» (modelet e ParkSmart3D). Secila
// ngarkohet vetëm kur zgjidhet.
const DRIVE_CARS = { audi_r8: "Audi R8", "2018_audi": "Audi 2018", bmw_m8: "BMW M8", sports_car: "Sport", rs7: "Rally" };
const DRIVE_FIRST = "audi_r8";
const GLB_MAX_LOW = 14;    // në telefon: veturat më afër kamerës me modelin e plotë, të tjerat me të lehtin
const GLB_MAX = 40;        // sa vetura (më të afërtat) vizatohen me modelin e detajuar
const DRIVE_VMAX = 9;      // m/s

// Cilësia përshtatet vetë me pajisjen (shih ParkingScene.measure): kur kuadrot
// vijnë ngadalë ulet numri i veturave të detajuara, pastaj dendësia e pikselëve.
// Vlerat mbahen për gjithë faqen, që parkingu tjetër të nisë me cilësinë e gjetur.
let glbBudget = GLB_MAX;
let pixelCap = 2;

const lowQuality = () =>
  window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760;

function hashOf(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch { return false; }
}

/* ---------- WebGL-i i përbashkët ----------
   Një WebGLRenderer për gjithë faqen: kanavaca zhvendoset te parkingu që
   shfaqet. Shader-at e përpiluar dhe teksturat e "kit"-eve mbeten gati. */
let shared = null;        // { renderer, low }
let activeScene = null;

function getRenderer(low) {
  if (shared && shared.low !== low) {
    try { shared.renderer.dispose(); shared.renderer.forceContextLoss(); } catch { /* ignorohet */ }
    shared = null;
  }
  if (!shared) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = low ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;      // hijet rillogariten vetëm kur ndryshon skena
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = "v3d-canvas";
    shared = { renderer, low };
  }
  return shared.renderer;
}

/* ---------- Bashkimi i pjesëve të palëvizshme ----------
   Qindra kuti (mure, kolona, vija) → një rrjetë për material. */
class Batch {
  constructor() { this.map = new Map(); }
  add(mat, geo, cast = false) {
    const id = mat.uuid + (cast ? "|c" : "|f");
    let e = this.map.get(id);
    if (!e) this.map.set(id, (e = { mat, cast, geos: [] }));
    e.geos.push(geo);
    return this;
  }
  box(mat, w, h, d, x, y, z, cast = false) {
    return this.add(mat, new THREE.BoxGeometry(w, h, d).translate(x, y, z), cast);
  }
  flush(parent, own) {
    for (const e of this.map.values()) {
      const indexed = e.geos.every((g) => g.index);
      const list = indexed ? e.geos : e.geos.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = list.length > 1 ? mergeGeometries(list, false) : list[0].clone();
      for (const g of new Set([...e.geos, ...list])) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(own(merged), e.mat);
      mesh.castShadow = e.cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.map.clear();
  }
}

/* ---------- Pasqyrimi mbi bojën e veturave ----------
   Një "qiell" i vogël i vizatuar në kanavacë (i çelët sipër, tokë e errët
   poshtë, disa drita) që pasqyrohet mbi karroceri. Përdoret vetëm nga
   materialet e veturave; krijohet një herë për WebGL. */
let envCache = null;             // { renderer, texture }
const envUsers = new Set();
function carEnv(renderer) {
  if (envCache && envCache.renderer === renderer) return envCache.texture;
  const src = canvasTexture(256, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#d9e6f7"); g.addColorStop(0.42, "#f6f9fc"); g.addColorStop(0.5, "#a7b0ba");
    g.addColorStop(0.57, "#3b4047"); g.addColorStop(1, "#1a1d21");
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = "#fff";
    for (const x of [14, 78, 142, 206]) c.fillRect(x, 24, 34, 12);
  });
  src.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromEquirectangular(src).texture;
  pmrem.dispose();
  src.dispose();
  envCache = { renderer, texture };
  for (const m of envUsers) { m.envMap = texture; m.needsUpdate = true; }
  return texture;
}
function useEnv(renderer, material, intensity = 1) {
  envUsers.add(material);
  material.envMap = carEnv(renderer);
  material.envMapIntensity = intensity;
  return material;
}

/* ---------- "Kit"-et: materialet dhe gjeometritë e përbashkëta ----------
   Krijohen një herë për lloj parkingu dhe NUK lirohen kur mbyllet skena:
   kështu shader-at mbeten të përpiluar dhe rikthimi te i njëjti parking
   është i menjëhershëm. */
const KITS = new Map();

// Simboli i vendit të posaçëm, i bardhë mbi katror me ngjyrë
function drawKind(c, kind) {
  c.fillStyle = kind === "ev" ? "#12805c" : "#1d5fb8";
  c.beginPath(); c.roundRect ? c.roundRect(4, 4, 120, 120, 16) : c.rect(4, 4, 120, 120); c.fill();
  c.strokeStyle = c.fillStyle = "#fff"; c.lineWidth = 9; c.lineCap = c.lineJoin = "round";
  c.beginPath();
  if (kind === "ev") { [[72, 18], [38, 70], [62, 70], [54, 110], [92, 54], [68, 54]].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); return; }
  c.arc(56, 24, 8, 0, 7); c.fill();
  c.beginPath(); c.moveTo(56, 40); c.lineTo(58, 70); c.lineTo(82, 70); c.lineTo(94, 98); c.moveTo(57, 52); c.lineTo(78, 52); c.stroke();
  c.beginPath(); c.arc(58, 82, 25, 0.35, 3.9); c.stroke();
}

// Formë e sheshtë në dysheme nga pikat [x, z]
function roadArrow(points) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}
function tiled(map, n) { const t = map.clone(); t.repeat.set(n, n); return t; }

function getKit(renderer, kind, low) {
  const id = `${kind}|${low ? 1 : 0}`;
  if (KITS.has(id)) return KITS.get(id);

  const outdoor = kind === "outdoor";
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const basic = (o) => new THREE.MeshBasicMaterial(o);
  const mat = {
    ground: std({ map: tiled(outdoor || kind === "physical" ? siteMaterials().asphalt.map : kind === "indoor" ? siteMaterials().terrazzo.map : siteMaterials().slab.map, 8), roughness: outdoor ? 0.95 : 0.78 }),
    wall: std({ map: tiled(siteMaterials().slab.map, 3), color: 0xf2f1ee, roughness: 0.86 }),
    column: std({ color: 0xc6c8c7, roughness: 0.65, metalness: 0.12 }),
    yellow: std({ color: 0xe3b52e, roughness: 0.65 }),
    rubber: std({ color: 0x25282b, roughness: 0.95 }),
    steel: std({ color: 0x777f85, metalness: 0.65, roughness: 0.38 }),
    marking: std({ color: 0xf1f4f7, roughness: 0.82 }),
    laneMark: basic({ color: 0xf5c84b }),
    led: std({ color: 0xffffff, emissive: 0xdff0ff, emissiveIntensity: 1.6 }),
    red: std({ color: 0xe22b36 }),
    white: std({ color: 0xffffff }),
    sensor: std({ color: 0x1565c0, roughness: 0.5 }),
    grass: std({ color: 0x3c7843, roughness: 1 }),
    bark: std({ color: 0x62412c, roughness: 1 }),
    leaves: [0x27683c, 0x34864b, 0x1e5736].map((color) => std({ color, roughness: 0.92 })),
    glass: std({ color: 0x4aa8ff, transparent: true, opacity: 0.22, roughness: 0.2, metalness: 0.1, depthWrite: false }),
    // Vendet: një material, ngjyra për çdo vend vjen nga instanceColor. Pa
    // ndriçim dhe pa "tone mapping": ngjyra e gjendjes del e pastër kudo.
    platform: basic({ color: 0xffffff, transparent: true, opacity: 0.36, depthWrite: false, toneMapped: false }),
    // Veturat e thjeshta (edhe këto me instanceColor për karrocerinë)
    carPaint: std({ color: 0xffffff, roughness: 0.34, metalness: 0.4 }),
    carDark: std({ color: 0x14171c, roughness: 0.55, metalness: 0.2 }),
    carLight: std({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 1.2 }),
    // Flota: ngjyrat e modeleve janë te kulmet, ngjyra e bojës te instanceColor
    fleetPaint: std({ color: 0xffffff, vertexColors: true, roughness: 0.24, metalness: 0.35 }),
    fleetRest: std({ color: 0xffffff, vertexColors: true, roughness: 0.6, metalness: 0.25 }),
    fleetGlass: std({ color: 0x0c1522, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.9 }),
    // Vetëm hije: s'vizaton asgjë në kuadër, por hedh hijen e veturës
    shadowOnly: basic({ colorWrite: false, depthWrite: false }),
    pin: basic({ color: COLORS.mine, depthTest: false, transparent: true }),
    pinDot: basic({ color: 0xffffff, depthTest: false }),
  };
  if (kind === "building") {
    mat.rampDeck = mat.ground.clone(); mat.rampDeck.side = THREE.DoubleSide;
    mat.rampWall = mat.wall.clone(); mat.rampWall.side = THREE.DoubleSide;
  }
  useEnv(renderer, mat.fleetPaint, 1.1); useEnv(renderer, mat.fleetRest, 0.7); useEnv(renderer, mat.fleetGlass, 1.4);
  useEnv(renderer, mat.carPaint, 0.85);   // pasqyrim i lehtë mbi bojë

  const W = G.SPOT_W, D = G.SPOT_D;
  const bx = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  // Veturë e thjeshtë: profili anësor (z = gjatësia, y = lartësia) i shtrirë në gjerësi
  const profile = new THREE.Shape();
  [[-2.2, 0.28], [-2.2, 0.8], [-1.8, 0.88], [-1.25, 1.38], [0.35, 1.4], [1.05, 0.94], [2.05, 0.8], [2.2, 0.56], [2.2, 0.28]]
    .forEach(([z, y], i) => (i ? profile.lineTo(z, y) : profile.moveTo(z, y)));
  profile.closePath();
  const carBody = new THREE.ExtrudeGeometry(profile, { depth: 1.86, bevelEnabled: false })
    .applyMatrix4(new THREE.Matrix4().set(0, 0, -1, 0.93, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  const geo = {
    platform: new THREE.BoxGeometry(W, 0.08, D),
    frame: mergeGeometries([
      bx(W, 0.045, 0.07, 0, 0.085, -D / 2 + 0.03), bx(W, 0.045, 0.07, 0, 0.085, D / 2 - 0.03),
      bx(0.07, 0.045, D, -W / 2 + 0.03, 0.085, 0), bx(0.07, 0.045, D, W / 2 - 0.03, 0.085, 0),
    ]),
    stop: new THREE.BoxGeometry(1.65, 0.12, 0.22),
    overlay: new THREE.PlaneGeometry(W - 0.16, D - 0.16).rotateX(-Math.PI / 2),
    carPaint: carBody,
    carDark: mergeGeometries([
      bx(1.9, 0.3, 1.5, 0, 1.12, -0.42),                                                    // xhamat anësorë
      new THREE.BoxGeometry(1.6, 0.04, 0.66).rotateX(0.581).translate(0, 1.18, 0.707),     // xhami i përparmë
      new THREE.BoxGeometry(1.5, 0.04, 0.56).rotateX(-0.738).translate(0, 1.139, -1.533),  // xhami i pasmë
      ...[[-0.84, 1.4], [0.84, 1.4], [-0.84, -1.45], [0.84, -1.45]].map(([x, z]) =>          // rrotat
        new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14).rotateZ(Math.PI / 2).translate(x, 0.36, z)),
    ]),
    carLights: mergeGeometries([bx(0.42, 0.14, 0.1, -0.62, 0.66, 2.16), bx(0.42, 0.14, 0.1, 0.62, 0.66, 2.16)]),
    carShadow: bx(1.8, 1.15, 4.3, 0, 0.7, 0),
    // Shigjetat e rrugës, me përmasat e atyre të vërteta (4 m, të holla).
    // Maja shikon nga +Z; te `turn` dega kthehet djathtas.
    arrow: roadArrow([[-0.09, -2], [0.09, -2], [0.09, 0.55], [0.4, 0.55], [0, 2], [-0.4, 0.55], [-0.09, 0.55]]),
    turn: mergeGeometries([
      roadArrow([[-0.09, -2], [0.09, -2], [0.09, 0.75], [0.36, 0.75], [0, 2], [-0.36, 0.75], [-0.09, 0.75]]),
      roadArrow([[-0.09, -1.1], [-0.09, -0.86], [-0.62, -0.42], [-0.62, -0.08], [-1.25, -0.6], [-0.62, -1.06], [-0.62, -0.72]]),
    ]),
    cone: new THREE.ConeGeometry(0.4, 0.9, 10),
    pinHead: new THREE.SphereGeometry(0.55, 18, 14),
    pinTip: new THREE.ConeGeometry(0.42, 0.95, 16).rotateX(Math.PI),
    pinDot: new THREE.SphereGeometry(0.22, 12, 10),
    pinRing: new THREE.RingGeometry(1.5, 1.75, 40).rotateX(-Math.PI / 2),
  };
  const kit = { mat, geo };
  KITS.set(id, kit);
  return kit;
}

/* ---------- Modeli GLB i veturës ----------
   Ngarkohet dhe përpunohet VETËM NJË HERË për faqe. Pjesët bashkohen sipas
   materialit, që çdo kat t'i vizatojë të gjitha veturat me pak thirrje. */
let carAssetsPromise = null;
const heroTints = new Map();

// Atributet e një GLB-je mund të jenë të ndërthurura ose të ngjeshura
// (kuantizuara): kthehen në Float32 të thjeshtë, që pjesët të bashkohen.
const GETTERS = ["getX", "getY", "getZ", "getW"];
function plainAttribute(a) {
  const n = a.itemSize, out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = a[GETTERS[k]](i);
  return new THREE.BufferAttribute(out, n);
}

// Tekstura e karrocerisë së modelit është dyngjyrëshe (portokalli + e verdhë):
// e shumëzuar me ngjyrën e veturës jepte njolla dhe vetura të errëta. Zonat e
// bojës kthehen në të bardhë, që ngjyra e çdo veture të dalë e pastër; xhamat,
// grilat dhe dritat e teksturës mbeten siç janë.
function neutralPaint(tex) {
  try {
    const img = tex.image, w = img.width, h = img.height;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const im = g.getImageData(0, 0, w, h), d = im.data;
    // dritat e pasme dhe sinjalet (të kuqe / qelibar) në këtë teksturë s'preken
    const lampX = Math.floor(w * 0.66), lampY0 = Math.floor(h * 0.455), lampY1 = Math.ceil(h * 0.53);
    for (let y = 0; y < h; y++) {
      const lamps = y >= lampY0 && y < lampY1;
      for (let x = 0; x < w; x++) {
        if (lamps && x >= lampX) break;
        const i = (y * w + x) * 4, r = d[i], gr = d[i + 1], b = d[i + 2];
        // bojë = e kuqërremtë deri e verdhë, e ngopur (jo gri, jo e kuqe e dritave)
        if (r > 110 && r - b > 70 && gr > r * 0.19 && gr < r * 0.88) d[i] = d[i + 1] = d[i + 2] = r;
      }
    }
    g.putImageData(im, 0, 0);
    const out = new THREE.CanvasTexture(c);
    out.flipY = tex.flipY; out.colorSpace = tex.colorSpace;
    out.wrapS = tex.wrapS; out.wrapT = tex.wrapT;
    out.magFilter = tex.magFilter; out.minFilter = tex.minFilter;
    out.anisotropy = 4;
    return out;
  } catch { return tex; }
}

function loadCarAssets() {
  if (!carAssetsPromise) {
    carAssetsPromise = (async () => {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const loader = new GLTFLoader();
      let gltf;
      try {                                      // versioni i ngjeshur (0.8 MB); origjinali vetëm si rezervë
        const { MeshoptDecoder } = await import("../vendor/meshopt_decoder.module.js");
        gltf = await loader.setMeshoptDecoder(MeshoptDecoder).loadAsync("assets/models/cars/rs7-lite.glb");
      } catch { gltf = await loader.loadAsync(CAR_MODEL); }
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      let box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
      if (!(size.x > 0 && size.y > 0 && size.z > 0)) return null;
      if (size.x > size.z) {                     // gjatësia e veturës në boshtin Z
        model.rotation.y += Math.PI / 2; model.updateMatrixWorld(true);
        box = new THREE.Box3().setFromObject(model); size = box.getSize(new THREE.Vector3());
      }
      model.scale.setScalar(Math.min(2.15 / size.x, 4.5 / size.z));
      model.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(model);
      const c = box.getCenter(new THREE.Vector3());
      model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
      const wrap = new THREE.Group();
      wrap.add(model);
      wrap.updateMatrixWorld(true);

      const byMat = new Map();
      const tuned = new Set();
      model.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
        o.castShadow = true; o.receiveShadow = true;
        if (/body/i.test(o.material.name || "") && !tuned.has(o.material)) {
          tuned.add(o.material);                 // bojë metalike me ngjyrë të pastër
          if (o.material.map) o.material.map = neutralPaint(o.material.map);
          o.material.roughness = 0.3; o.material.metalness = 0.35;
        }
        // brendësia dhe fundi s'duken te veturat e parkuara → s'vizatohen fare
        if (/inside|bottom/i.test(o.material.name || "")) return;
        const a = o.geometry.attributes;
        if (!a.position) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", plainAttribute(a.position));
        if (a.normal) g.setAttribute("normal", plainAttribute(a.normal));
        g.setAttribute("uv", a.uv ? plainAttribute(a.uv) : new THREE.BufferAttribute(new Float32Array(a.position.count * 2), 2));
        if (o.geometry.index) g.setIndex(Array.from(o.geometry.index.array));
        g.applyMatrix4(o.matrixWorld);
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!byMat.has(o.material)) byMat.set(o.material, []);
        byMat.get(o.material).push(g);
      });
      const parts = [];
      for (const [src, geos] of byMat) {
        const mixed = geos.some((g) => g.index) && geos.some((g) => !g.index);
        const list = mixed ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
        const geometry = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (!geometry) return null;              // model i pazakontë → mbeten veturat e thjeshta
        const name = src.name || "";
        const material = src.clone();
        material.vertexColors = false;           // ngjyrat për kulm s'u morën (do dilte e zezë)
        const body = /body/i.test(name), glass = /glass/i.test(name);
        if (body) material.color.set(0xffffff);  // ngjyra e karrocerisë vjen nga instanceColor
        else if (glass) {                        // pa brendësi → xham i errët, pothuaj i patejdukshëm
          material.color.set(0x0c1522); material.opacity = 0.92; material.transparent = true; material.depthWrite = true;
          material.roughness = 0.08;
        }
        parts.push({ geometry, material, body, glass, source: src });
      }
      return parts.length ? { wrap, parts } : null;
    })();
    carAssetsPromise.catch(() => { carAssetsPromise = null; }); // provo sërish herën tjetër
  }
  return carAssetsPromise;
}

// Modelet e tjera për vozitje: të ngjeshura (meshopt), me bojën e tyre.
const driveModels = new Map();
function loadDriveModel(id) {
  if (!driveModels.has(id)) {
    const job = (async () => {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import("three/addons/loaders/GLTFLoader.js"), import("../vendor/meshopt_decoder.module.js")]);
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`assets/models/cars/drive/${id}.glb`);
      const wrap = new THREE.Group();
      wrap.add(gltf.scene);
      const box = new THREE.Box3().setFromObject(wrap), size = box.getSize(new THREE.Vector3());
      if (size.x > size.z) { wrap.rotation.y = Math.PI / 2; box.setFromObject(wrap).getSize(size); }
      if (id === "bmw_m8") { wrap.rotation.y += Math.PI; box.setFromObject(wrap); }   // ky model shikon nga prapa
      const k = Math.min(2.15 / size.x, 4.5 / size.z), c = box.getCenter(new THREE.Vector3());
      wrap.scale.setScalar(k);
      wrap.position.set(-c.x * k, -box.min.y * k, -c.z * k);
      wrap.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        // xhami me transmetim kërkon një vizatim të dytë të skenës: këtu mjafton tejdukshmëria
        if (o.material.transmission > 0) { o.material.transmission = 0; o.material.transparent = true; o.material.opacity = Math.min(o.material.opacity, 0.45); }
      });
      const out = new THREE.Group();
      out.add(wrap);
      return out;
    })();
    driveModels.set(id, job);
    job.catch(() => driveModels.delete(id)); // provo sërish herën tjetër
  }
  return driveModels.get(id);
}

/* ---------- Flota e parkuar ----------
   Çdo model ka 6–40 materiale me tekstura. Këtu ngjyrat e tyre shkruhen te
   kulmet dhe modeli mbetet me tre pjesë (bojë, detaje, xham): kështu të gjitha
   veturat e një kati vizatohen me pak thirrje, pa humbur pamjen. */
let fleetPromise = null, fleetFull = null;
async function readCar(dir, spec) {
  const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import("three/addons/loaders/GLTFLoader.js"), import("../vendor/meshopt_decoder.module.js")]);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return bakeCar((await loader.loadAsync(`assets/models/cars/${dir}/${spec.file}.glb`)).scene, spec);
}
// Së pari versionet e lehta (~6 mijë trekëndësha): veturat dalin shpejt
function loadFleet() {
  if (!fleetPromise) {
    fleetPromise = (async () => {
      const models = await Promise.all(FLEET.map(async (spec) => {
        try { const far = await readCar("far", spec); return { ...far, far, spec }; }
        catch (e) { console.warn("Modeli i veturës s'u ngarkua:", spec.file, e.message); return null; }
      }));
      const ok = models.filter(Boolean);
      if (!ok.length) throw new Error("no car model loaded");
      return ok;
    })();
    fleetPromise.catch(() => { fleetPromise = null; });   // provo sërish herën tjetër
  }
  return fleetPromise;
}
// Pastaj, në sfond, modelet e plota për veturat pranë kamerës
function loadFullFleet(fleet) {
  return (fleetFull = fleetFull || Promise.all(fleet.map(async (car) => {
    try { Object.assign(car, await readCar("parked", car.spec)); }
    catch (e) { console.warn("Modeli i veturës s'u ngarkua:", car.file, e.message); }
  })));
}

function bakeCar(scene, spec) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  const side = size.x > size.z, k = Math.min(2.15 / (side ? size.z : size.x), 4.5 / (side ? size.x : size.z));
  const place = new THREE.Matrix4().makeScale(k, k, k)
    .multiply(new THREE.Matrix4().makeRotationY((side ? Math.PI / 2 : 0) + (spec.flip ? Math.PI : 0)))
    .multiply(new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z));
  const pixels = new Map();
  const read = (map) => {
    if (!pixels.has(map)) {
      const w = Math.min(128, map.image.width), h = Math.min(128, map.image.height);
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(map.image, 0, 0, w, h);
      pixels.set(map, { w, h, d: g.getImageData(0, 0, w, h).data });
    }
    return pixels.get(map);
  };
  const parts = { paint: [], rest: [], glass: [] };
  const uv = new THREE.Vector2(), color = new THREE.Color();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material, name = m.name || "", paint = !!spec.paint?.test(name);
    let into = parts.rest;
    if (m.transparent) { if (!/glass|window/i.test(name) && m.map) return; into = parts.glass; }   // stemat e tejdukshme s'duken nga larg
    else if (paint) into = parts.paint;
    const a = o.geometry.attributes, count = a.position.count;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", plainAttribute(a.position));
    if (a.normal) g.setAttribute("normal", plainAttribute(a.normal));
    g.setIndex(o.geometry.index ? Array.from(o.geometry.index.array) : Array.from({ length: count }, (_, i) => i));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(place, o.matrixWorld));
    if (!g.attributes.normal) g.computeVertexNormals();
    const colors = new Float32Array(count * 3);
    const img = m.map && a.uv && !paint ? read(m.map) : null;
    if (img) m.map.updateMatrix();
    for (let i = 0; i < count; i++) {
      if (paint) color.setRGB(1, 1, 1);
      else color.copy(m.color);
      if (img) {
        uv.set(a.uv.getX(i), a.uv.getY(i)).applyMatrix3(m.map.matrix);
        const x = Math.min(img.w - 1, Math.floor((uv.x - Math.floor(uv.x)) * img.w)), y = Math.min(img.h - 1, Math.floor((uv.y - Math.floor(uv.y)) * img.h));
        const q = (y * img.w + x) * 4;
        color.multiply(new THREE.Color().setRGB(img.d[q] / 255, img.d[q + 1] / 255, img.d[q + 2] / 255, THREE.SRGBColorSpace));
      }
      colors.set([Math.max(0.012, color.r), Math.max(0.012, color.g), Math.max(0.014, color.b)], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    into.push(g);
  });
  const out = { file: spec.file };
  for (const id in parts) { out[id] = parts[id].length ? mergeGeometries(parts[id], false) : null; parts[id].forEach((g) => g.dispose()); }
  for (const map of pixels.keys()) map.dispose();
  return out;
}

// Kopje e plotë e modelit (me brendësi) për veturën që vozitet.
function heroCar(assets, paint) {
  const m = assets.wrap.clone(true);
  m.traverse((o) => {
    if (!o.isMesh || !o.material || !/body/i.test(o.material.name || "")) return;
    const id = `${o.material.uuid}:${paint}`;
    if (!heroTints.has(id)) {
      const t = o.material.clone();
      t.color.set(PAINTS[paint]);
      if (t.envMap) envUsers.add(t);
      heroTints.set(id, t);
    }
    o.material = heroTints.get(id);
  });
  return m;
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// Ku duhet të rrijë kamera që TË GJITHA pikat `pts` të hyjnë në kornizë, duke
// parë përgjatë `dir` (vektor njësi nga skena drejt kamerës). `margin` është
// hapësira bosh anash, si pjesë e gjysmës së anës më të shkurtër të kornizës.
// Largësia del me formulë (jo me provë e gabim): për secilin bosht të ekranit
// e caktojnë dy pikat skajore dhe merret më e madhja e të dy boshteve; boshti
// tjetër qendërzohet sipas asaj që shihet në ekran.
function fitCamera(camera, pts, dir, margin) {
  const f = dir.clone().negate();                                   // përpara
  const r = new THREE.Vector3().crossVectors(f, Y_AXIS).normalize(); // djathtas
  const u = new THREE.Vector3().crossVectors(r, f);                  // lart
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const pad = margin * tanV * Math.min(1, camera.aspect);
  const tan = [tanV * camera.aspect - pad, tanV - pad];
  const P = pts.map((p) => [p.dot(r), p.dot(u), p.dot(f)]);
  const edge = [0, 1].map((axis) => {
    let hi = -Infinity, lo = -Infinity;
    for (const p of P) {
      hi = Math.max(hi, p[axis] / tan[axis] - p[2]);
      lo = Math.max(lo, -p[axis] / tan[axis] - p[2]);
    }
    return { hi, lo };
  });
  const d = Math.max(...edge.map((e) => (e.hi + e.lo) / 2));
  const c = [0, 1].map((axis) => {
    let a = (edge[axis].hi - d) * tan[axis], b = (d - edge[axis].lo) * tan[axis];
    for (let i = 0; i < 28 && b - a > 1e-4; i++) {
      const m = (a + b) / 2;
      let min = Infinity, max = -Infinity;
      for (const p of P) {
        const v = (p[axis] - m) / Math.max(1e-6, p[2] + d);
        if (v < min) min = v;
        if (v > max) max = v;
      }
      if (min + max > 0) a = m; else b = m;
    }
    return (a + b) / 2;
  });
  return new THREE.Vector3().addScaledVector(r, c[0]).addScaledVector(u, c[1]).addScaledVector(dir, d);
}

// Shirit në dysheme përgjatë segmenteve [{a, b, len, start}], me kthesa të buta.
//   aDist = metra nga fillimi · aSide = −1 (buza e majtë) … +1 (e djathta)
function ribbon(segs, half = 0.62) {
  const path = [];
  const push = (p, d) => path.push({ p, d });
  push(segs[0].a.clone(), segs[0].start);
  segs.forEach((g, i) => {
    const next = segs[i + 1], end = g.start + g.len;
    if (!next) { push(g.b.clone(), end); return; }
    const cutLen = Math.min(2.2, g.len / 2, next.len / 2);
    const from = g.b.clone().lerp(g.a, cutLen / g.len), to = g.b.clone().lerp(next.b, cutLen / next.len);
    for (let j = 0; j <= 8; j++) {
      const t = j / 8, u = 1 - t;
      push(new THREE.Vector3().addScaledVector(from, u * u).addScaledVector(g.b, 2 * u * t).addScaledVector(to, t * t), end - cutLen + 2 * cutLen * t);
    }
  });
  const pos = [], dist = [], side = [], idx = [], dir = new THREE.Vector3();
  path.forEach(({ p, d }, i) => {
    dir.subVectors(path[Math.min(path.length - 1, i + 1)].p, path[Math.max(0, i - 1)].p).setY(0).normalize();
    for (const e of [-1, 1]) { pos.push(p.x - dir.z * half * e, p.y, p.z + dir.x * half * e); dist.push(d); side.push(e); }
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aDist", new THREE.Float32BufferAttribute(dist, 1));
  g.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  g.dispose();
  return flat;
}

/* ---------- Ora e ditës ----------
   Drita ndjek orën reale (ose zgjedhjen e përdoruesit): ditë, muzg, natë. */
const PHASES = {
  day:   { sky: ["#3f86c6", "#a9d0ea"], fog: 0xd3e4ee, hemi: 1.35, hemiColor: 0xe7f1ff, sun: 2.9, sunColor: 0xfff0d8, ground: 0x8c9078, at: [-0.6, 1.2, 0.5], exposure: 1.02, glow: 0.8, yard: 0x9aa3a8,
    lamps: 0, stars: 0, windows: 0, disc: 1, city: ["#b4b8ae", "#6a7178"], wall: ["#e6dfd3", "#8a9cad"], env: 1, inside: 0.55 },
  dusk:  { sky: ["#22315e", "#7d6a96"], fog: 0xc98f86, hemi: 1.0, hemiColor: 0xb4bdf2, sun: 1.55, sunColor: 0xffc49c, ground: 0x54566a, at: [-1.1, 0.62, 0.3], exposure: 1.08, glow: 1.9, yard: 0x55586a,
    lamps: 0.7, stars: 0.25, windows: 0.8, disc: 1, city: ["#4a4a5e", "#2f3244"], wall: ["#a87f78", "#39415f"], env: 0.7, inside: 0.8 },
  night: { sky: ["#040814", "#0d1a38"], fog: 0x14233f, hemi: 0.62, hemiColor: 0x9db9ff, sun: 0.95, sunColor: 0xa9c8ff, ground: 0x1d2740, at: [-0.55, 1.25, 0.45], exposure: 1.2, glow: 2.6, yard: 0x2b3850,
    lamps: 1, stars: 1, windows: 1, disc: 0.35, city: ["#16233c", "#0c1424"], wall: ["#1c2a48", "#0a1226"], env: 0.62, inside: 1 },
};
export function phaseNow(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  return h >= 7.5 && h < 16.5 ? "day" : (h >= 5.5 && h < 7.5) || (h >= 16.5 && h < 19) ? "dusk" : "night";
}

export class ParkingScene {
  constructor(el, opts = {}) {
    if (activeScene) activeScene.dispose();   // kanavaca është e përbashkët — vetëm një skenë njëherësh
    activeScene = this;
    this.el = el;
    this.opts = opts;
    this.lot = LOTS[opts.lotId];
    this.dims = G.dims(this.lot);
    this.ramp = G.ramp(this.lot);
    this.low = lowQuality();
    this.spots = new Map();       // key → { key, n, pos, level, i, state, pin, badge }
    this.layers = [];             // për çdo kat: rrjetat e instancuara të vendeve dhe veturave
    this.levels = [];             // grupet e kateve
    this.rampGroups = [];         // rampat mes kateve (Parking 4)
    this.facades = [];            // trarët e fasadës (fshihen gjatë vozitjes)
    this.level = -1;
    this.tickers = new Set();     // funksione (dt, t) që animohen çdo kuadër
    this.owned = [];              // burimet e kësaj skene — lirohen te dispose()
    this.own = (x) => { this.owned.push(x); return x; };
    this.dirty = true;
    this.shadowDirty = true;
    this.ready = false;           // shader-at janë përpiluar → mund të vizatohet
    this.lost = false;            // konteksti WebGL humbi (rikthehet vetë)
    this.disposed = false;
    this.selected = null;
    this.flight = 0;
    this.route = null;
    this.drive = null;
    this.carAssets = null;
    this.barrierOpen = false;
    this.traffic = new Traffic(this);
    this.lights = [];             // llambat e jashtme: [x, y, z, rrezja, shkëlqim?]
    this.siteMats = siteMaterials();
    this.visible = true;          // skena është në ekran (jashtë tij s'vizatohet)
    this.wave = 0;                // sa zgjat ende vala e ndryshimit të gjendjes
    this.counts = { free: 0, occupied: 0, reserved: 0 };
    this.topShown = -1;           // kati më i lartë që shihet (-1 = të gjitha)
    this.frames = 0;              // matja e shpejtësisë së vizatimit
    this.frameTime = 0;

    this.initRenderer();
    carEnv(this.renderer);        // (ri)krijohet vetëm kur ndërron WebGL-i
    this.kit = getKit(this.renderer, this.lot.kind, this.low);
    this.mat = this.kit.mat;
    this.geo = this.kit.geo;
    this.buildEnvironment();
    this.city = buildCity(this);
    this.buildSpots();
    this.buildGate();
    if (this.lot.kind === "physical") this.maket = buildMaket(this);
    this.setPhase(opts.phase || firstLight());
    this.bindEvents();
    this.applyOffset();
    this.ui = new StageUI(this);
    this.resetView(false);
    this.ui.setView("home");
    this.loadCarModel();
    this.prepare();

    this.clock = new THREE.Clock();
    const loop = () => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const raw = this.clock.getDelta();
      const dt = Math.min(0.05, raw);
      const t = this.clock.elapsedTime;
      if (!this.ready || this.lost || !this.visible) return;
      if (this.drive?.on) this.driveTick(dt);
      else if (this.controls.update()) this.dirty = true;
      for (const fn of this.tickers) fn(dt, t);
      bayUniforms.uTime.value = t;
      if (this.wave > 0) { this.wave -= dt; this.dirty = true; }
      if (this.dirty || this.tickers.size || this.drive?.on) {
        if (this.shadowDirty || this.drive?.on) { this.renderer.shadowMap.needsUpdate = true; this.shadowDirty = false; }
        this.syncSite();
        this.renderer.render(this.scene, this.camera);
        this.ui.follow();
        this.dirty = false;
        this.measure(raw);
      } else this.frames = this.frameTime = 0;
    };
    loop();
  }

  // Cilësi që përshtatet vetë: matet koha mesatare e 30 kuadrove të njëpasnjëshme
  // (p.sh. gjatë rrotullimit). Nën ~28 kuadro/s ulet numri i veturave të
  // detajuara; po s'mjaftoi, edhe dendësia e pikselëve.
  measure(dt) {
    if (dt > 0.25) { this.frames = this.frameTime = 0; return; }   // skeda ishte në sfond
    this.frameTime += dt;
    if (++this.frames < 30) return;
    const avg = this.frameTime / this.frames;
    this.frames = this.frameTime = 0;
    if (avg < 0.036) return;
    if (this.glbReady && glbBudget > 8) {
      glbBudget = Math.max(8, Math.floor(glbBudget * 0.6));
      this.layoutCars(true);
    } else if (pixelCap > 1 && this.renderer.getPixelRatio() > 1) {
      pixelCap = 1;
      this.renderer.setPixelRatio(1);
      this.resize();
    }
  }

  /* ---------- Baza ---------- */
  initRenderer() {
    const w = Math.max(1, this.el.clientWidth), h = Math.max(1, this.el.clientHeight);
    const outdoor = this.lot.kind === "outdoor";
    this.scene = new THREE.Scene();
    const bg = 0x11171e;
    this.span = Math.max(this.dims.halfW + (this.ramp ? 5 : 0), this.dims.halfD * 1.25);
    this.scene.fog = new THREE.Fog(bg, this.span * 3.2, this.span * 9);

    this.camera = new THREE.PerspectiveCamera(43, w / h, 0.1, 700);
    this.renderer = getRenderer(this.low);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap));
    this.renderer.setSize(w, h);
    this.renderer.setClearColor(bg, 1);
    this.renderer.clear();                      // mos e lër kuadrin e parkingut të mëparshëm
    this.el.appendChild(this.renderer.domElement);

    const c = (this.controls = new OrbitControls(this.camera, this.renderer.domElement));
    c.enableDamping = true; c.dampingFactor = 0.07;
    c.rotateSpeed = 0.8; c.zoomSpeed = 0.9; c.panSpeed = 0.8;
    c.zoomToCursor = true;                       // zmadhon atje ku është kursori / gishtat
    c.screenSpacePanning = false;                // zhvendosja ecën mbi dysheme, si te një hartë
    c.minDistance = 4; c.maxDistance = this.span * 5.5;
    c.maxPolarAngle = Math.PI / 2.05;
    c.addEventListener("start", () => { this.flight++; this.atHome = false; this.ui.setView(null); this.ui.hover(null); this.traffic.wake(); });   // përdoruesi ndërpret fluturimin
    c.addEventListener("change", () => {
      // parkingu s'humbet kurrë nga pamja: qendra mbetet brenda tij
      const t = c.target, { halfW, halfD } = this.dims;
      const x = THREE.MathUtils.clamp(t.x, -halfW - 6, halfW + 8), z = THREE.MathUtils.clamp(t.z, -halfD - 6, halfD + 10);
      if (x !== t.x || z !== t.z) { this.camera.position.x += x - t.x; this.camera.position.z += z - t.z; t.x = x; t.z = z; }
      this.dirty = true;
    });
    c.addEventListener("end", () => this.layoutCars());           // modelet e detajuara pranë kamerës

    // Ndriçimi
    this.hemi = new THREE.HemisphereLight(0xe7efff, 0x77736b, 1.45);
    this.scene.add(this.hemi);
    const sun = (this.sun = new THREE.DirectionalLight(0xfff2dc, 2.1));
    // dielli nga majtas-përpara: hijet bien djathtas veturave dhe shihen nga kamera
    sun.position.set(-this.span * 0.6, this.span * 1.2 + 10, this.span * 0.5);
    {
      sun.castShadow = true;
      sun.shadow.mapSize.setScalar(this.low ? 1024 : 2048);
      const s = this.span * 1.4;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: this.span * 6 });
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.bias = -0.00015; sun.shadow.normalBias = 0.035;
      this.own(sun);                            // liron hartën e hijeve te dispose()
    }
    this.scene.add(sun);
  }

  // phase: "day" | "dusk" | "night" | "auto"
  setPhase(phase = "auto") {
    const id = phase === "auto" || !PHASES[phase] ? phaseNow() : phase, P = PHASES[id], enclosed = this.lot.kind !== "outdoor";
    this.phase = id;
    this.city.phase(P);
    this.traffic.relight();
    bayUniforms.uDay.value = id === "day" ? 1 : 0;
    this.scene.fog.color.setHex(P.fog);
    this.hemi.intensity = P.hemi * (enclosed ? 0.92 : 1);
    this.hemi.color.setHex(P.hemiColor);
    this.hemi.groundColor.setHex(P.ground);
    for (const l of this.lamps || []) l.intensity = l.userData.power * P.inside;
    for (const [m, k] of [["fleetPaint", 1.1], ["fleetRest", 0.7], ["fleetGlass", 1.4], ["carPaint", 0.85]]) this.mat[m].envMapIntensity = k * P.env;
    for (const layer of this.layers) if (layer.bays.halo) layer.bays.halo.material.opacity = id === "day" ? 0.22 : 0.85;
    this.sun.intensity = P.sun * (enclosed ? 0.88 : 1);
    this.sun.color.setHex(P.sunColor);
    this.sun.position.set(this.span * P.at[0], this.span * P.at[1] + 10, this.span * P.at[2]);
    this.renderer.toneMappingExposure = P.exposure;
    const M = siteMaterials();
    M.led.emissiveIntensity = 0.95 * P.glow; M.warm.emissiveIntensity = 0.75 * P.glow;
    M.yard.color.setHex(P.yard);
    this.mat.led.emissiveIntensity = 1.6 * Math.min(1.6, P.glow);
    this.dirty = true; this.shadowDirty = true;
    return id;
  }

  // Përpilim në sfond; dispose() pret që të mbarojnë të gjitha.
  compile() {
    const job = this.renderer.compileAsync(this.scene, this.camera);
    this.compiling = Promise.allSettled([this.compiling, job]);
    return job;
  }

  // Shader-at përpilohen në sfond (pa e ngrirë faqen); pastaj nis vizatimi.
  async prepare() {
    const note = document.createElement("div");
    note.className = "viewer-loading";
    note.innerHTML = `<span class="spinner"></span> Duke përgatitur pamjen 3D…`;
    this.el.appendChild(note);
    try {
      if (this.renderer.compileAsync) {
        await Promise.race([
          this.compile(),
          new Promise((r) => setTimeout(r, 6000)),
        ]);
      }
    } catch { /* vizatohet edhe pa para-përpilim */ }
    note.remove();
    if (this.disposed) return;
    this.ready = true;
    this.dirty = true;
    this.shadowDirty = true;
  }

  // Rrjetë e veçantë (jo e bashkuar) — për pjesët që lëvizin ose fshihen.
  box(parent, w, h, d, x, y, z, mat, shadow = false) {
    const m = new THREE.Mesh(this.own(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true; m.castShadow = shadow;
    parent.add(m);
    return m;
  }

  // Tabelë me tekst (teksturë kanavace) — e kësaj skene.
  sign(parent, w, h, tw, th, draw, x, y, z, { rotY = 0, flat = false, transparent = false } = {}) {
    const tex = this.own(canvasTexture(tw, th, draw));
    const mat = this.own(new THREE.MeshBasicMaterial({ map: tex, transparent, depthWrite: !transparent }));
    const geo = this.own(new THREE.PlaneGeometry(w, h));
    if (flat) geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    parent.add(m);
    return m;
  }

  /* ---------- Mjedisi ---------- */
  buildEnvironment() {
    const lot = this.lot, M = this.mat;
    const n = lot.kind === "building" ? lot.floors : 1;
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      g.position.y = i * H;
      this.scene.add(g);
      this.levels.push(g);
      const b = new Batch();
      this.buildFloor(g, b, i);
      b.flush(g, this.own);
    }
    const { spineX, entryZ } = this.dims;
    const root = this.scene;
    const rb = new Batch();

    // Sheshi i hyrjes para barrierës
    if (lot.kind === "physical") rb.box(M.ground, 9, 0.5, 8.5, spineX, -0.3, entryZ + 4.25);
    this.sign(root, 4.4, 1.27, 512, 148, (c, w, h) => {
      c.fillStyle = "#f1f4f7"; c.font = "bold 110px Arial"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(T("HYRJA"), w / 2, h / 2 + 6);
    }, spineX + 2, 0.02, entryZ + 6.2, { flat: true, transparent: true });

    this.site = buildSite(this);                 // mjedisi i ParkSmart3D (js/site3d.js)

    if (lot.kind !== "outdoor") {
      const lamp = (x, y, z, power) => { const l = new THREE.PointLight(0xfff1db, power, this.span * 2.2); l.position.set(x, y, z); l.userData.power = power; root.add(l); (this.lamps = this.lamps || []).push(l); };
      lamp(3, 6.5, 0, this.low ? 60 : 90);
      lamp(spineX, 6.5, entryZ - 4, this.low ? 30 : 45);
    }
    if (this.ramp) for (let L = 0; L < lot.floors - 1; L++) this.buildRamp(L);
    rb.flush(root, this.own);
  }

  // Muret mes kamerës dhe vendeve fshihen; te vozitja shihen të gjitha.
  syncSite() {
    this.site?.view(this.camera.position, this.lot.kind === "building" ? this.topShown : 0, !!this.drive?.on || this.isInside());
    this.city.tick(this.camera, this.drive?.on ? this.drive.car.position : this.controls.target);
  }

  // Kamera brenda parkingut, në lartësinë e njeriut → shihen edhe tavani e muret
  isInside() {
    const p = this.camera.position, y = Math.max(0, this.lot.kind === "building" ? this.shownLevel() : 0) * H;
    return p.y - y < 4.4 && Math.abs(p.x) < this.dims.halfW && Math.abs(p.z) < this.dims.halfD;
  }

  // Rampa gjysmërrethore nga kati L te kati L+1 (jashtë anës së djathtë).
  buildRamp(L) {
    const r = this.ramp, M = this.mat, { halfW } = this.dims;
    const N = this.low ? 18 : 34;
    const ro = r.r + r.w / 2, ri = r.r - r.w / 2;
    const rail = (rad, dy) => {
      const pts = [];
      for (let i = 0; i <= N; i++) {
        const a = (Math.PI * i) / N;
        pts.push([r.cx + rad * Math.sin(a), (L + i / N) * H + dy, r.cz + rad * Math.cos(a)]);
      }
      return pts;
    };
    // Shirit trekëndëshash mes dy shinash (materiali është me dy faqe)
    const strip = (a, b, vRepeat) => {
      const pos = [], uv = [], idx = [];
      for (let i = 0; i <= N; i++) {
        pos.push(...a[i], ...b[i]);
        uv.push(0, (i / N) * vRepeat, 0.085, (i / N) * vRepeat);
        if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const group = new THREE.Group();
    const add = (geo, mat, cast) => {
      const m = new THREE.Mesh(this.own(geo), mat);
      m.castShadow = cast; m.receiveShadow = true;
      group.add(m);
    };
    add(strip(rail(ri, -0.05), rail(ro, -0.05), 0.5), M.rampDeck, true);
    add(mergeGeometries([
      strip(rail(ro, -0.4), rail(ro, 0.85), 0.5), strip(rail(ri, -0.4), rail(ri, 0.85), 0.5),
    ]), M.rampWall, true);
    // lidhja me korsitë (poshtë te Korsia 1, lart te korsia e fundit) dhe shtyllat mbajtëse
    const b = new Batch();
    b.box(M.ground, 0.9, 0.5, r.w, halfW + 0.2, L * H - 0.3, r.zIn);
    b.box(M.ground, 0.9, 0.5, r.w, halfW + 0.2, (L + 1) * H - 0.3, r.zOut);
    for (const t of [0.25, 0.5, 0.75]) {
      const a = Math.PI * t, top = (L + t) * H - 0.4, from = L === 0 ? -0.3 : (L - 1 + t) * H + 0.9;
      b.box(M.column, 0.6, top - from, 0.6, r.cx + (ro + 0.1) * Math.sin(a), (top + from) / 2, r.cz + (ro + 0.1) * Math.cos(a), true);
    }
    b.flush(group, this.own);
    // tabela "RAMPA ↑ KATI n" te hyrja e rampës
    this.sign(group, 3.6, 0.95, 256, 68, (c, w, h) => {
      c.fillStyle = "#194c74"; c.fillRect(0, 0, w, h);
      c.fillStyle = "#fff"; c.font = "bold 34px Arial"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(T(`RAMPA ↑ KATI ${L + 2}`), w / 2, h / 2 + 2);
    }, halfW - 0.4, L * H + 3.2, r.zIn, { rotY: -Math.PI / 2 });
    group.userData.level = L;
    this.scene.add(group);
    this.rampGroups.push(group);
  }

  // Një kat: pllaka, muret, kolonat, vijat e rrugës, tabelat e korsive dhe dritat LED.
  buildFloor(g, b, level) {
    const lot = this.lot, M = this.mat;
    const { halfW, halfD, spineX } = this.dims;
    const outdoor = lot.kind === "outdoor", building = lot.kind === "building";
    const xL = G.colX(lot, 0) - 2, xR = G.colX(lot, lot.cols - 1) + 2;
    const upper = level > 0;

    b.box(M.ground, halfW * 2, 0.5, halfD * 2, 0, -0.3, 0);

    // Shenjat në rrugë. Korsitë janë me një drejtim: vetëm shigjeta. Rruga
    // kryesore përdhese është dykahëshe: vijë e ndërprerë, hyrja djathtas,
    // dalja majtas dhe shigjetë kthese para çdo korsie.
    const paint = (geo, x, z, rotY) => b.add(M.marking, geo.clone().rotateY(rotY).translate(x, 0.014, z));
    const arrow = this.geo.arrow, turn = this.geo.turn;
    for (let k = 0; k < lot.aisles; k++) {
      const z = G.aisleZ(lot, k), rot = G.laneDir(lot, k, level) > 0 ? Math.PI / 2 : -Math.PI / 2;
      const n = Math.max(1, Math.round((xR - xL) / 17));
      for (let i = 0; i < n; i++) paint(arrow, xL + ((i + 0.5) * (xR - xL)) / n, z, rot);
    }
    if (upper) {
      for (let k = 0; k < lot.aisles - 1; k++) paint(arrow, spineX, (G.aisleZ(lot, k) + G.aisleZ(lot, k + 1)) / 2, 0);
    } else {
      for (let z = -halfD + 2; z < halfD - 1.5; z += 4) b.box(M.marking, 0.11, 0.014, 2.1, spineX, 0.006, z);
      for (let k = 0; k < lot.aisles; k++) {
        const z = G.aisleZ(lot, k) + 6.6;
        paint(k > 0 ? turn : arrow, spineX + 1.75, z, Math.PI);
        if (k > 0) paint(arrow, spineX - 1.75, z - 1, 0);
      }
    }

    // Tabelat e korsive: «KORSIA 2 · P31–P60» — pa to vendi s'gjendet lehtë në një parking të madh
    if (lot.aisles > 1) this.laneSigns(g, b, level);

    if (outdoor || lot.kind === "indoor") return;          // muret, bordurat dhe kolonat: site3d.js

    // Muret: prapa + anash; përpara vetëm parapet i ulët (kamera sheh brenda)
    const wallH = 4.2;
    if (lot.kind === "physical") {
      // Maketa ka DALJE më vete në fund të rrugës kryesore: muri i pasmë
      // lihet i hapur aty (portal me tra sipër).
      const gapL = spineX - 3.9, gapR = spineX + 3.9;
      if (gapL > -halfW) b.box(M.wall, gapL + halfW, wallH, 0.5, (gapL - halfW) / 2, wallH / 2 - 0.2, -halfD, true);
      b.box(M.wall, halfW - gapR, wallH, 0.5, (halfW + gapR) / 2, wallH / 2 - 0.2, -halfD, true);
      b.box(M.wall, gapR - gapL, 0.8, 0.5, spineX, wallH - 0.6, -halfD, true);
    } else {
      b.box(M.wall, halfW * 2, wallH, 0.5, 0, wallH / 2 - 0.2, -halfD, true);
    }
    if (!building) b.box(M.wall, 0.5, wallH, halfD * 2, -halfW, wallH / 2 - 0.2, 0, true);
    else b.box(M.wall, 0.4, 0.9, halfD * 2, -halfW, 0.25, 0);
    if (!building) b.box(M.wall, 0.4, 0.9, halfD * 2, halfW, 0.25, 0, true);      // maketa: ana e djathtë e ulët, vendet shihen
    const frontLen = halfW - (spineX + 4.2);
    b.box(M.wall, frontLen, 0.9, 0.4, halfW - frontLen / 2, 0.25, halfD);
    // katet e sipërme s'kanë hyrje: parapeti mbyll edhe pjesën e rrugës kryesore
    if (upper) b.box(M.wall, halfW * 2 - frontLen, 0.9, 0.4, -halfW + (halfW * 2 - frontLen) / 2, 0.25, halfD);
    if (building && this.ramp) {
      // ana e djathtë: parapet i ulët, i hapur vetëm te lidhjet me rampën
      const r = this.ramp, openings = [];
      if (level < lot.floors - 1) openings.push(r.zIn);
      if (upper) openings.push(r.zOut);
      const cuts = openings.sort((a, c) => a - c).map((z) => [z - r.w / 2 - 0.2, z + r.w / 2 + 0.2]);
      let from = -halfD;
      for (const [a, c] of [...cuts, [halfD, halfD]]) {
        if (a - from > 0.2) b.box(M.wall, 0.4, 0.9, a - from, halfW, 0.25, (a + from) / 2);
        from = c;
      }
    }

    // Kolona me mbrojtëse të verdha, prapa rreshtave
    const columnAt = (x, z) => {
      b.box(M.column, 0.7, wallH - 0.2, 0.7, x, wallH / 2 - 0.3, z, true);
      b.box(M.yellow, 0.86, 0.34, 0.86, x, 0.12, z);
      b.box(M.rubber, 0.86, 0.12, 0.86, x, 0.42, z);
      b.box(M.yellow, 0.86, 0.12, 0.86, x, 0.66, z);
    };
    const backs = new Set();
    for (let k = 0; k < lot.aisles; k++) for (const side of [-1, 1]) {
      const z = G.aisleZ(lot, k) + side * (G.ROW_OFFSET + G.SPOT_D / 2 + 0.3);
      if (Math.abs(z) < halfD - 0.6) backs.add(+z.toFixed(2));
    }
    for (const z of backs) for (let c = 2; c < lot.cols - 1; c += 3) columnAt(G.colX(lot, c) + 2, z);
    for (const z of [-halfD + 0.75, ...(building ? [halfD - 0.4] : [])]) {
      for (const x of [xR + 1.2, spineX + 3.6]) columnAt(x, z);
    }

    // Shirita LED në mure (pa tavan: pamja nga lart mbetet e hapur)
    b.box(M.led, halfW * 2 - 3, 0.07, 0.13, 0, 3.55, -halfD + 0.3);
    if (!building) b.box(M.led, 0.13, 0.07, halfD * 2 - 3, -halfW + 0.3, 3.55, 0);

    if (building) {
      // Pusi i ashensorit (xham) — një pjesë për kat, që të fshihet bashkë me katin
      b.box(M.glass, 2.6, H, 3.2, this.dims.coreX - 0.2, H / 2 - 0.05, 0);
    }
  }

  // Tabelat e korsive të një kati: shtyllë në qoshe + pllakë e lexueshme nga të
  // dyja anët. Të gjitha tabelat e katit janë në NJË teksturë dhe NJË rrjetë.
  laneSigns(g, b, level) {
    const lot = this.lot, M = this.mat, { spineX } = this.dims;
    const rows = THREE.MathUtils.ceilPowerOfTwo(lot.aisles);
    const bw = 4.6, bh = 1.15, y = 3.05, x0 = spineX + 4.0;
    const tex = this.own(canvasTexture(512, 128 * rows, (c) => {
      c.textAlign = "center"; c.textBaseline = "middle";
      for (let k = 0; k < lot.aisles; k++) {
        // (pa shigjetë: tabela lexohet nga të dyja anët; drejtimin e tregon dyshemeja)
        const r = G.laneRange(lot, k, level), top = k * 128;
        c.fillStyle = "#194c74"; c.fillRect(0, top, 512, 128);
        c.strokeStyle = "#f2f5f4"; c.lineWidth = 4; c.strokeRect(7, top + 7, 498, 114);
        c.fillStyle = "#fff"; c.font = "bold 58px Arial";
        c.fillText(T(`KORSIA ${G.laneNo(lot, k)}`), 256, top + 52);
        c.fillStyle = "#cfe3f2"; c.font = "bold 36px Arial";
        c.fillText(`P${r.from} – P${r.to}`, 256, top + 102);
      }
    }));
    const quads = [];
    for (let k = 0; k < lot.aisles; k++) {
      const z = G.aisleZ(lot, k) - G.LANE / 2 - 0.55;
      b.add(M.steel, new THREE.CylinderGeometry(0.07, 0.09, y + bh / 2, 8).translate(x0, (y + bh / 2) / 2 - 0.05, z));
      b.box(M.steel, bw + 0.16, bh + 0.16, 0.08, x0 + bw / 2, y, z);
      for (const [rotY, dz] of [[0, 0.05], [Math.PI, -0.05]]) {
        const q = new THREE.PlaneGeometry(bw, bh);
        const uv = q.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (k + 1 - uv.getY(i)) / rows);
        quads.push(q.rotateY(rotY).translate(x0 + bw / 2, y, z + dz));
      }
    }
    const mesh = new THREE.Mesh(this.own(mergeGeometries(quads, false)), this.own(new THREE.MeshBasicMaterial({ map: tex })));
    quads.forEach((q) => q.dispose());
    g.add(mesh);
  }

  /* ---------- Vendet (të instancuara) ---------- */
  buildSpots() {
    const lot = this.lot, total = G.total(lot);
    const nLevels = this.levels.length;
    const perLevel = nLevels > 1 ? G.perFloor(lot) : total;

    // Një teksturë (atlas) me të gjithë numrat "P1 … Pn"
    const cols = this.low ? 8 : 16, cw = 128, ch = 64;
    const rows = THREE.MathUtils.ceilPowerOfTwo(Math.ceil(total / cols));
    const atlas = this.own(canvasTexture(cols * cw, rows * ch, (c) => {
      c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round";
      c.fillStyle = "#fff"; c.strokeStyle = "rgba(6,14,28,.8)"; c.lineWidth = 7;
      for (let i = 0; i < total; i++) {
        const text = `P${i + 1}`;
        const x = (i % cols) * cw + cw / 2, y = Math.floor(i / cols) * ch + ch / 2 + 2;
        c.font = `bold ${text.length > 3 ? 34 : 40}px Arial`;
        c.strokeText(text, x, y);               // kontur i errët: lexohet mbi çdo ngjyrë vendi
        c.fillText(text, x, y);
      }
    }));
    atlas.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const labelMat = this.own(new THREE.MeshBasicMaterial({ map: atlas, transparent: true, depthWrite: false }));

    for (let L = 0; L < nLevels; L++) {
      const g = this.levels[L];
      const inst = (geo, mat, usage) => {
        const m = new THREE.InstancedMesh(geo, mat, perLevel);
        m.frustumCulled = false;
        if (usage) m.instanceMatrix.setUsage(usage);
        this.own(m);
        return m;
      };
      const layer = {
        level: L, group: g, spots: [],
        frames: inst(this.geo.frame, this.mat.marking),
        stops: inst(this.geo.stop, this.mat.rubber),
        cars: new THREE.Group(),
        // veturat e thjeshta + hija (për TË GJITHA veturat e katit)
        lowPaint: inst(this.geo.carPaint, this.mat.carPaint, THREE.DynamicDrawUsage),
        lowDark: inst(this.geo.carDark, this.mat.carDark, THREE.DynamicDrawUsage),
        lowLights: inst(this.geo.carLights, this.mat.carLight, THREE.DynamicDrawUsage),
        shadow: inst(this.geo.carShadow, this.mat.shadowOnly, THREE.DynamicDrawUsage),
        glb: null,                // rrjetat e modelit të detajuar (kur ngarkohet)
        sig: "",
      };
      if (layer.shadow) layer.shadow.castShadow = true;
      layer.lowPaint.setColorAt(0, _c.setHex(0xffffff));   // krijon instanceColor para përpilimit të shader-it
      for (const m of [layer.lowPaint, layer.lowDark, layer.lowLights]) m.count = 0;
      layer.cars.add(layer.lowPaint, layer.lowDark, layer.lowLights);
      if (layer.shadow) { layer.shadow.count = 0; layer.cars.add(layer.shadow); }
      g.add(layer.frames, layer.stops, layer.cars);
      layer.bays = new Bays(this, layer, perLevel);
      this.layers.push(layer);
    }

    const labelGeos = this.layers.map(() => []);
    const sensors = new Batch();
    for (let n = 1; n <= total; n++) {
      const key = `${lot.id}-P${n}`;
      const pos = G.spotPos(key);
      const layer = this.layers[pos.level];
      const i = layer.spots.length;
      // Vetura e parkuar: ngjyra dhe një shmangie e vogël (askush s'parkon krejt drejt)
      const h = hashOf(key), jit = (shift) => ((h >>> shift) % 100) / 100 - 0.5;
      const s = { key, n, pos, level: pos.level, i, pin: null, badge: null, painted: false,
        state: { status: "unknown", mine: false, verified: false, held: false, myRes: false },
        car: {
          x: pos.x + jit(16) * 0.34, z: pos.z + pos.side * 0.15 + jit(4) * 0.3,
          yaw: (pos.side < 0 ? 0 : Math.PI) + jit(9) * 0.07,      // hunda nga rruga
          paint: PAINTS[(h >>> 3) % PAINTS.length],
          model: (n * 3 + (h >>> 6) % 2 + Math.floor(n / 7)) % FLEET.length,   // fqinjët janë zakonisht të ndryshëm
        } };
      layer.spots.push(s);
      this.spots.set(key, s);

      layer.bays.place(i, pos);
      layer.bays.paint(i, "unknown", _c.setHex(COLORS.unknown), false);
      _m4.makeTranslation(pos.x, 0, pos.z);
      layer.frames.setMatrixAt(i, _m4);
      _m4.makeTranslation(pos.x, 0.07, pos.z + pos.side * 2.5);
      layer.stops.setMatrixAt(i, _m4);

      // Numri i vendit i shkruar në rrugë, para vendit (si në parkingjet e
      // vërteta): s'e mbulon vetura e parkuar dhe shoferi e sheh nga korsia
      const q = new THREE.PlaneGeometry(1.9, 0.95).rotateX(-Math.PI / 2)
        .translate(pos.x, 0.03, pos.z - pos.side * (G.SPOT_D / 2 + 0.5));
      const cx = (n - 1) % cols, cy = Math.floor((n - 1) / cols);
      const uv = q.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, (cx + uv.getX(k)) / cols, 1 - (cy + 1 - uv.getY(k)) / rows);
      }
      labelGeos[pos.level].push(q);

      if (lot.kind === "physical") {
        // Sensori ultrasonik HC-SR04 në fund të vendit (si në maketë)
        sensors.box(this.mat.sensor, 0.9, 0.42, 0.18, pos.x, 0.36, pos.z + pos.side * 2.75);
        for (const dx of [-0.24, 0.24]) {
          sensors.add(this.mat.steel, new THREE.CylinderGeometry(0.15, 0.15, 0.12, 12).rotateX(Math.PI / 2)
            .translate(pos.x + dx, 0.38, pos.z + pos.side * 2.75 - pos.side * 0.12));
        }
      }
    }
    sensors.flush(this.levels[0], this.own);
    this.layers.forEach((layer, L) => {
      layer.bays.flush();
      const merged = this.own(mergeGeometries(labelGeos[L], false));
      labelGeos[L].forEach((q) => q.dispose());
      const labels = new THREE.Mesh(merged, labelMat);
      labels.renderOrder = 2;
      layer.group.add(labels);
    });

    // Theksimi i vendit të zgjedhur (një rrjetë që zhvendoset)
    this.selMat = this.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false }));
    this.selMesh = new THREE.Group();
    const overlay = new THREE.Mesh(this.geo.overlay, this.selMat);
    overlay.position.y = 0.072;
    const rim = new THREE.Mesh(this.geo.frame, this.own(new THREE.MeshBasicMaterial({ color: 0xffffff })));
    rim.scale.set(1.05, 1.6, 1.03);
    // muri i dritës rreth vendit: shuhet drejt lartësisë
    const wall = this.own(mergeGeometries([[G.SPOT_W, 0, G.SPOT_D / 2, 0], [G.SPOT_W, 0, -G.SPOT_D / 2, 0], [G.SPOT_D, G.SPOT_W / 2, 0, 1], [G.SPOT_D, -G.SPOT_W / 2, 0, 1]].map(([w, x, z, turn]) => {
      const g = new THREE.PlaneGeometry(w, 2.6).translate(0, 1.3, 0);
      if (turn) g.rotateY(Math.PI / 2);
      return g.translate(x, 0.05, z);
    }), false));
    this.wallMat = this.own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uColor: { value: new THREE.Color() } },
      vertexShader: "varying float vK; void main() { vK = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 uColor; varying float vK;
        void main() { gl_FragColor = vec4(uColor, 0.62 * pow(1.0 - vK, 2.2));
          #include <colorspace_fragment>
        }` }));
    this.wallMesh = new THREE.Mesh(wall, this.wallMat);
    this.wallMesh.renderOrder = 4;
    this.hoverMesh = new THREE.Mesh(this.geo.frame, rim.material);
    this.hoverMesh.scale.set(1.03, 1.4, 1.02);
    this.hoverMesh.visible = false;
    this.scene.add(this.hoverMesh);
    this.selMesh.add(overlay, rim, this.wallMesh);
    this.selMesh.visible = false;
    this.selMesh.renderOrder = 3;
    this.scene.add(this.selMesh);
  }

  // Simbolet në dysheme: karikim (EV) dhe aftësi të kufizuara. kinds = { "B-P1": "ev", … }
  setFeatures(kinds = {}) {
    this.kinds = kinds;
    for (const m of this.featureMeshes || []) { m.parent?.remove(m); m.geometry.dispose(); }
    this.featureMeshes = [];
    for (const kind of ["accessible", "ev"]) {
      const list = [...this.spots.values()].filter((s) => kinds[s.key] === kind);
      if (!list.length) continue;
      const mat = (this.featureMats = this.featureMats || {})[kind] ||= this.own(new THREE.MeshBasicMaterial({
        transparent: true, depthWrite: false, map: this.own(canvasTexture(128, 128, (c) => drawKind(c, kind))) }));
      for (const layer of this.layers) {
        const here = list.filter((s) => s.level === layer.level);
        if (!here.length) continue;
        const quads = here.map((s) => new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2).translate(s.pos.x, 0.09, s.pos.z));
        const m = new THREE.Mesh(this.own(mergeGeometries(quads, false)), mat);
        quads.forEach((q) => q.dispose());
        m.renderOrder = 2;
        layer.group.add(m);
        this.featureMeshes.push(m);
      }
    }
    this.dirty = true;
  }

  // Modeli GLB (vetëm në cilësi të lartë): ngarkohet një herë, pastaj veturat
  // më afër kamerës vizatohen me të (të instancuara).
  async loadCarModel() {
    try {
      const fleet = await loadFleet();
      if (this.disposed) return;
      this.fleet = fleet;
      for (const layer of this.layers) {
        const share = fleet.map(() => 0);
        for (const s of layer.spots) { s.car.model %= fleet.length; share[s.car.model]++; }
        layer.glb = [];
        fleet.forEach((car, model) => {
          for (const far of [false, true]) for (const part of ["paint", "rest", "glass"]) {
            const geo = (far ? car.far : car)[part];
            if (!geo || !share[model]) continue;
            const m = new THREE.InstancedMesh(geo, { paint: this.mat.fleetPaint, rest: this.mat.fleetRest, glass: this.mat.fleetGlass }[part], share[model]);
            m.frustumCulled = false;
            m.receiveShadow = part !== "glass";
            m.count = 0;
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            m.userData = { body: part === "paint", model, far, part };
            if (part === "paint") m.setColorAt(0, _c.setHex(0xffffff));   // instanceColor para përpilimit
            this.own(m);
            layer.cars.add(m);
            layer.glb.push(m);
          }
        });
        layer.sig = "";
      }
      this.shadowDirty = true;
      // shader-at e modelit përpilohen në sfond, pastaj veturat ndërrohen pa ngecje
      try {
        if (this.renderer.compileAsync) await this.compile();
      } catch { /* vazhdon */ }
      if (this.disposed) return;
      this.glbReady = true;
      this.layoutCars(true);
      this.shadowDirty = true;
      await loadFullFleet(fleet);
      if (this.disposed) return;
      for (const layer of this.layers) for (const m of layer.glb) {
        if (!m.userData.far) m.geometry = fleet[m.userData.model][m.userData.part] || m.geometry;
      }
      this.fullCars = this.dirty = true;
      this.traffic.wake();
    } catch (e) {
      console.warn("Modeli 3D i veturës s'u ngarkua — përdoren veturat e thjeshta:", e.message);
      if (this.disposed) return;
      this.plainCars = true;
      this.layoutCars(true);
    }
  }

  /* ---------- Gjendja live ---------- */
  update(states) {
    let free = 0, occupied = 0, reserved = 0, changed = false, carsChanged = false;
    const lcdStates = {}, moves = [];
    for (const s of this.spots.values()) {
      const next = states[s.key] || { status: "unknown" };
      const st = { status: next.status || "unknown", mine: !!next.mine, verified: !!next.verified, held: !!next.held, myRes: !!next.myRes };
      if (st.status === "free") free++;
      if (st.status === "occupied") occupied++;
      if (st.status === "reserved") reserved++;
      if (this.lcd) lcdStates[s.key] = st;
      const prev = s.state;
      if (s.painted && this.fleet && prev.status !== st.status) {
        if (st.status === "occupied" && prev.status !== "unknown") moves.push(["arrive", s]);
        if (prev.status === "occupied" && st.status !== "unknown") moves.push(["depart", s]);
      }
      if (s.painted && prev.status === st.status && prev.mine === st.mine && prev.verified === st.verified
        && prev.held === st.held && prev.myRes === st.myRes) continue;
      if (!s.painted || (prev.status === "occupied") !== (st.status === "occupied")) carsChanged = true;
      s.state = st;
      s.painted = true;
      changed = true;
      this.paintSpot(s);
    }
    this.counts = { free, occupied, reserved };
    if (this.lot.kind === "physical") for (const s of this.spots.values()) s.cm = states[s.key]?.cm;
    this.ui.refresh();
    if (moves.length <= 4 && !this.fleetHold) for (const [kind, s] of moves) if (!s.moving) this.traffic[kind](s);   // ndryshim masiv → pa animacion
    if (this.lcd) { this.lcdStates = lcdStates; this.drawLcd(); }
    if (!changed) return;
    for (const layer of this.layers) layer.bays.flush();
    this.maket?.update(this.spots, (s) => COLORS[s.state.status] ?? COLORS.unknown);
    if (carsChanged) { this.layoutCars(true); this.shadowDirty = true; }
    this.syncSel();
    if (this.drive?.on) this.checkDriveTarget();
    this.dirty = true;
  }

  // A mund të shkojë shoferi te ky vend: i lirë, ose rezervimi i tij.
  canTake(s) {
    return !!s && (s.state.status === "free" || (s.state.myRes && s.state.status === "reserved"));
  }

  paintSpot(s) {
    const { status, mine, verified, held } = s.state;
    const layer = this.layers[s.level];
    const kind = mine ? "mine" : COLORS[status] ? status : "unknown", wave = !!s.kind && s.kind !== kind;
    if (s.kind !== kind) {
      layer.bays.paint(s.i, kind, _c.setHex(COLORS[kind]), wave);
      s.kind = kind;
      if (wave) this.wave = WAVE + 0.1;
    }

    // Parking 1: shenja mbi veturë — a e ka skanuar shoferi QR-kodin e vendit
    const want = this.lot.kind === "physical" && status === "occupied" && !mine
      ? (verified ? "ok" : held ? "held" : "no") : null;
    if (s.badge && s.badge.userData.kind !== want) { layer.group.remove(s.badge); s.badge = null; }
    if (want && !s.badge) {
      s.badge = new THREE.Sprite(this.badgeMaterial(want));
      s.badge.userData.kind = want;
      s.badge.scale.set(want === "held" ? 2.6 : 1.9, 0.72, 1);
      s.badge.position.set(s.pos.x, 2.5, s.pos.z);
      s.badge.renderOrder = 5;
      layer.group.add(s.badge);
    }

    // Vetura IME: gjilpërë që pluskon + unazë pulsuese + vend më i ndezur
    if (mine && !s.pin) this.addPin(s);
    if (!mine && s.pin) this.removePin(s);
  }

  badgeMaterial(kind) {
    this.badges = this.badges || {};
    if (!this.badges[kind]) {
      const [bg, text, w] = { ok: ["#0f9d58", "QR ✓", 256], no: ["#f59e0b", "QR ?", 256], held: ["#d9480f", "REZERVUAR", 352] }[kind];
      const tex = this.own(canvasTexture(w, 96, (c, cw, h) => {
        c.fillStyle = bg;
        if (c.roundRect) { c.beginPath(); c.roundRect(4, 4, cw - 8, h - 8, 26); c.fill(); }
        else c.fillRect(4, 4, cw - 8, h - 8);
        c.fillStyle = "#fff"; c.font = `bold ${kind === "held" ? 44 : 50}px Arial`; c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(T(text), cw / 2, h / 2 + 3);
      }));
      this.badges[kind] = this.own(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    }
    return this.badges[kind];
  }

  // Vendos veturat e çdo kati te rrjetat e instancuara. Deri në GLB_MAX
  // veturat më afër kamerës marrin modelin e plotë; të tjerat versionin e lehtë.
  layoutCars(force = false) {
    if (this.disposed) return;
    const building = this.lot.kind === "building";
    const top = this.shownLevel();
    const focus = this.drive?.on ? this.drive.car.position : this.camera.position;
    for (const layer of this.layers) {
      // në ndërtesë: veturat deri te kati që shihet; modeli i detajuar vetëm në atë kat
      const shown = !building || this.topShown < 0 || layer.level <= top;
      layer.cars.visible = shown;
      if (!shown) continue;
      const occ = layer.spots.filter((s) => s.state.status === "occupied" && !s.moving);
      const budget = layer.glb ? Math.min(glbBudget, this.low ? GLB_MAX_LOW : GLB_MAX) : 0;
      let glbSet = [];
      if (budget && this.glbReady && (!building || (this.topShown >= 0 && layer.level === top))) {
        if (occ.length <= budget) glbSet = occ;
        else {
          const y = layer.level * H;
          glbSet = occ
            .map((s) => ({ s, d: (s.pos.x - focus.x) ** 2 + (s.pos.z - focus.z) ** 2 + (y - focus.y) ** 2 * 0.2 }))
            .sort((a, b) => a.d - b.d).slice(0, budget).map((o) => o.s);
        }
      }
      const sig = occ.map((s) => s.i).join(",") + "|" + glbSet.map((s) => s.i).sort((a, b) => a - b).join(",");
      if (!force && sig === layer.sig) continue;
      layer.sig = sig;
      const detailed = new Set(glbSet);
      let nLow = 0, nAll = 0;
      const used = {};               // sa vetura të secilit model
      for (const s of occ) {
        _q.setFromAxisAngle(Y_AXIS, s.car.yaw);
        _m4.compose(_v.set(s.car.x, 0.06, s.car.z), _q, _s);
        _c.setHex(s.car.paint);
        if (layer.shadow) layer.shadow.setMatrixAt(nAll, _m4);
        layer.bays.contact.setMatrixAt(nAll, _m4);
        nAll++;
        if (this.glbReady) {
          const far = !detailed.has(s), id = `${s.car.model}|${far}`, at = used[id] || 0;
          for (const m of layer.glb) if (m.userData.model === s.car.model && m.userData.far === far) { m.setMatrixAt(at, _m4); if (m.userData.body) m.setColorAt(at, _c); }
          used[id] = at + 1;
        } else if (this.plainCars) {              // vetëm kur modelet s'u ngarkuan
          layer.lowPaint.setMatrixAt(nLow, _m4); layer.lowPaint.setColorAt(nLow, _c);
          layer.lowDark.setMatrixAt(nLow, _m4);
          layer.lowLights.setMatrixAt(nLow, _m4);
          nLow++;
        }
      }
      for (const m of [layer.lowPaint, layer.lowDark, layer.lowLights]) { m.count = nLow; m.instanceMatrix.needsUpdate = true; }
      if (layer.lowPaint.instanceColor) layer.lowPaint.instanceColor.needsUpdate = true;
      const shownCars = this.glbReady || this.plainCars ? nAll : 0;
      if (layer.shadow) { layer.shadow.count = shownCars; layer.shadow.instanceMatrix.needsUpdate = true; }
      layer.bays.contact.count = shownCars; layer.bays.contact.instanceMatrix.needsUpdate = true;
      for (const m of layer.glb || []) {
        m.count = used[`${m.userData.model}|${m.userData.far}`] || 0; m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      this.dirty = true;
    }
  }

  // Kati më i lartë që shihet tani (gjatë vozitjes: kati i veturës).
  shownLevel() {
    return this.topShown < 0 ? this.levels.length - 1 : this.topShown;
  }

  addPin(s) {
    const M = this.mat, layer = this.layers[s.level];
    const pin = new THREE.Group();
    const head = new THREE.Mesh(this.geo.pinHead, M.pin);
    const tip = new THREE.Mesh(this.geo.pinTip, M.pin);
    tip.position.y = -0.82;
    const dot = new THREE.Mesh(this.geo.pinDot, M.pinDot);
    dot.position.z = 0.42;
    pin.add(head, tip, dot);
    pin.traverse((o) => { o.renderOrder = 6; });
    pin.position.set(s.pos.x, 4.1, s.pos.z);
    const ringMat = new THREE.MeshBasicMaterial({ color: COLORS.mine, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(this.geo.pinRing, ringMat);
    ring.position.set(s.pos.x, 0.14, s.pos.z);
    const glow = new THREE.Mesh(this.geo.overlay, new THREE.MeshBasicMaterial({ color: COLORS.mine, transparent: true, opacity: 0.32, depthWrite: false }));
    glow.position.set(s.pos.x, 0.07, s.pos.z);
    layer.group.add(pin, ring, glow);
    const tick = (dt, t) => {
      pin.position.y = 4.1 + Math.sin(t * 2.6) * 0.3;
      pin.rotation.y = t * 1.4;
      const k = (t * 0.8) % 1;
      ring.scale.setScalar(0.6 + k * 0.9);
      ringMat.opacity = 0.85 * (1 - k);
    };
    this.tickers.add(tick);
    s.pin = { pin, ring, glow, tick };
  }

  removePin(s) {
    this.tickers.delete(s.pin.tick);
    this.layers[s.level].group.remove(s.pin.pin, s.pin.ring, s.pin.glow);
    s.pin.ring.material.dispose();
    s.pin.glow.material.dispose();
    s.pin = null;
  }

  /* ---------- Hyrja: barriera, semafori dhe LCD-ja (Parking 1) ---------- */
  buildGate() {
    const { spineX, entryZ } = this.dims, root = this.scene, M = this.mat;
    const gate = (z, sigZ) => {
      this.box(root, 0.65, 1.5, 0.65, spineX - 3.4, 0.75, z, M.yellow, true);
      const arm = new THREE.Group();
      arm.position.set(spineX - 3.4, 1.35, z);
      const segs = new Batch();
      for (let i = 0; i < 10; i++) segs.box(i % 2 ? M.red : M.white, 0.66, 0.16, 0.18, 0.33 + i * 0.66, 0, 0, true);
      segs.flush(arm, this.own);
      arm.children.forEach((m) => { m.matrixAutoUpdate = true; });
      root.add(arm);
      this.box(root, 0.2, 3, 0.2, spineX + 3.6, 1.5, z, M.steel);
      const signal = this.own(new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xff2222, emissiveIntensity: 1 }));
      this.box(root, 0.36, 0.42, 0.26, spineX + 3.6, 2.5, sigZ, signal);
      return { arm, signal, open: false, tick: null };
    };
    // gates.in = barriera e hyrjes (ekziston në çdo parking)
    this.gates = { in: gate(entryZ, entryZ + 0.05) };
    this.arm = this.gates.in.arm;

    if (this.lot.kind !== "physical") return;
    // Barriera e DALJES (servoja e dytë e maketës) — në fund të rrugës kryesore
    const exitZ = -this.dims.halfD;
    this.gates.out = gate(exitZ + 1.6, exitZ + 1.65);

    // Tabelat "HYRJA" / "DALJA"
    const board = (text, bg, x, y, z) => this.sign(root, 3.6, 0.95, 256, 68, (c, w, h) => {
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.fillStyle = "#fff"; c.font = "bold 40px Arial"; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(T(text), w / 2, h / 2 + 2);
    }, x, y, z);
    board("HYRJA ↑", "#0f7a4d", spineX, 3.45, entryZ + 0.1);
    board("DALJA ↑", "#b3262f", spineX, 3.0, exitZ + 0.4);
    this.box(root, 0.16, 3.4, 0.16, spineX - 3.4, 1.7, entryZ, M.steel);
    this.box(root, 7.2, 0.14, 0.14, spineX + 0.1, 3.4, entryZ, M.steel);

    // Ekrani LCD 16×2 i Arduino-s — të njëjtat tekste si në ekranin e vërtetë (js/lcd.js)
    const c = document.createElement("canvas");
    c.width = 512; c.height = 176;
    const tex = this.own(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lcd = { canvas: c, ctx: c.getContext("2d"), tex, sig: null };
    this.lcdStates = {};
    this.box(root, 4.3, 1.7, 0.25, spineX + 6.4, 2.35, entryZ + 0.1, M.rubber, true);
    this.box(root, 0.18, 1.6, 0.18, spineX + 6.4, 0.75, entryZ + 0.1, M.steel);
    const face = new THREE.Mesh(this.own(new THREE.PlaneGeometry(3.95, 1.36)), this.own(new THREE.MeshBasicMaterial({ map: tex })));
    face.position.set(spineX + 6.4, 2.35, entryZ + 0.24);
    root.add(face);
    this.drawLcd();
    // ekrani i zakonshëm ndërron vetë: numërimi i vendeve ↔ harta e vendeve
    this.lcdClock = setInterval(() => { if (!this.disposed) this.drawLcd(); }, 1000);
  }

  drawLcd() {
    const { ctx, canvas, tex } = this.lcd;
    const lines = this.lcdMsg && performance.now() < this.lcdMsg.until ? this.lcdMsg.lines : Lcd.idle(this.lcdStates);
    const sig = lines.join("\n");
    if (sig === this.lcd.sig) return;
    this.lcd.sig = sig;
    const W = canvas.width, cw = (W - 44) / Lcd.COLS;
    ctx.fillStyle = "#1747d6"; ctx.fillRect(0, 0, W, canvas.height);
    ctx.font = "bold 44px Consolas, 'Courier New', monospace";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    lines.slice(0, 2).forEach((line, row) => {
      const y = row ? 122 : 54;
      Lcd.cells(line).forEach((ch, i) => {
        const x = 22 + i * cw + cw / 2;
        ctx.fillStyle = "rgba(255,255,255,.07)";               // qelizat e LCD-së
        ctx.fillRect(x - cw / 2 + 1.5, y - 30, cw - 3, 60);
        if (ch === " ") return;
        ctx.fillStyle = ctx.strokeStyle = "#eaf2ff";
        if (ch === Lcd.FREE || ch === Lcd.FULL || ch === Lcd.WARN) {
          const w = 20, h = 32;
          if (ch === Lcd.FULL) ctx.fillRect(x - w / 2, y - h / 2, w, h);
          else {
            ctx.lineWidth = 4;
            ctx.strokeRect(x - w / 2 + 2, y - h / 2 + 2, w - 4, h - 4);
            if (ch === Lcd.WARN) ctx.fillRect(x - 4, y - 7, 8, 14);
          }
        } else ctx.fillText(ch, x, y + 2);
      });
    });
    tex.needsUpdate = true;
    this.dirty = true;
  }

  // Shfaq një njoftim në LCD-në e maketës për pak sekonda.
  lcdMessage(lines, ms = 4000) {
    if (!this.lcd) return;
    this.lcdMsg = { lines, until: performance.now() + ms };
    this.drawLcd();
    clearTimeout(this.lcdTimer);
    this.lcdTimer = setTimeout(() => { if (!this.disposed) this.drawLcd(); }, ms + 60);
  }

  // setBarrier("open"|"closed")            → barriera e hyrjes (parkingjet online)
  // setBarrier("in"|"out", "open"|"closed") → njëra nga dy barrierat e maketës
  setBarrier(a, b) {
    const name = b === undefined ? "in" : a;
    const open = (b === undefined ? a : b) === "open";
    const g = this.gates?.[name];
    if (!g) return;
    if (name === "in") {
      if (open === this.barrierOpen || this.drive?.on) { this.barrierOpen = open; return; }
      this.barrierOpen = open;
      this.animateArm(open);
      return;
    }
    if (open === g.open) return;
    this.animateGate(g, open);
  }

  animateArm(open) { this.animateGate(this.gates.in, open); }

  animateGate(g, open) {
    g.open = open;
    const target = open ? Math.PI / 2.15 : 0;
    g.signal.color.setHex(open ? 0x22ee66 : 0xff3333);
    g.signal.emissive.copy(g.signal.color);
    if (g.tick) this.tickers.delete(g.tick);
    g.tick = (dt) => {
      g.arm.rotation.z = THREE.MathUtils.damp(g.arm.rotation.z, target, 5, dt);
      this.shadowDirty = true;
      if (Math.abs(g.arm.rotation.z - target) < 0.004) { g.arm.rotation.z = target; this.tickers.delete(g.tick); this.dirty = true; }
    };
    this.tickers.add(g.tick);
  }

  /* ---------- Ndërveprimi ---------- */
  bindEvents() {
    const dom = this.renderer.domElement;
    const ray = new THREE.Raycaster(), v = new THREE.Vector2();
    const box = new THREE.Box3(), hit = new THREE.Vector3();
    let down = null;
    // Vendi nën kursor, i llogaritur drejtpërdrejt (pa kërkim nëpër rrjeta):
    // së pari kutia e veturave të parkuara, pastaj dyshemeja e katit.
    const pick = (e) => {
      const r = dom.getBoundingClientRect();
      v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(v, this.camera);
      const o = ray.ray.origin, dir = ray.ray.direction;
      const at = (L) => {
        const y0 = L * H;
        let best = null, near = Infinity;
        for (const s of this.layers[L].spots) {
          if (s.state.status !== "occupied") continue;
          // trupi i ulët + kabina: kutia s'e mbulon vendin prapa veturës
          for (const [w, l, h] of [[1.0, 2.2, 0.85], [0.8, 1.05, 1.3]]) {
            box.min.set(s.car.x - w, y0, s.car.z - l);
            box.max.set(s.car.x + w, y0 + h, s.car.z + l);
            if (!ray.ray.intersectBox(box, hit)) continue;
            const d = hit.distanceToSquared(o);
            if (d < near) { near = d; best = s.key; }
          }
        }
        if (best) return best;
        if (Math.abs(dir.y) < 1e-6) return null;
        const t = (y0 + 0.07 - o.y) / dir.y;
        if (t <= 0) return null;
        const px = o.x + dir.x * t, pz = o.z + dir.z * t;
        for (const s of this.layers[L].spots) {
          if (Math.abs(px - s.pos.x) <= G.SPOT_W / 2 && Math.abs(pz - s.pos.z) <= G.SPOT_D / 2) return s.key;
        }
        return null;
      };
      if (this.layers.length === 1) return at(0);
      if (this.level >= 0) return at(this.level);
      // e gjithë ndërtesa: klikimi mbi një kat e hap atë kat
      box.min.set(-this.dims.halfW, 0, -this.dims.halfD);
      box.max.set(this.dims.halfW, this.layers.length * H, this.dims.halfD);
      const p = ray.ray.intersectBox(box, hit);
      return p ? { level: Math.min(this.layers.length - 1, Math.floor(p.y / H)) } : null;
    };
    this.onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
    this.onUp = (e) => {
      if (!down || this.drive?.on) { down = null; return; }
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 6) return;                                   // ishte tërheqje, jo klikim
      let key = pick(e);
      if (!key && e.pointerType === "touch") {                 // gishti s'është i saktë: vendi më i afërt brenda 22 px
        const r = dom.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        let near = 22;
        for (const s of this.layers[Math.max(0, this.level)].spots) {
          const p = this.project(s.key), d = Math.hypot(p.x - x, p.y - y);
          if (d < near) { near = d; key = s.key; }
        }
      }
      if (key?.level !== undefined) { this.setLevel(key.level); return; }
      if (!key) return;
      const now = performance.now();
      if (this.tapped?.key === key && now - this.tapped.at < 420) { this.focusSpot(key); this.tapped = null; return; }   // dy prekje → afër
      this.tapped = { key, at: now };
      this.select(key); this.opts.onSelect?.(key);
      if (this.el.clientWidth < 620) this.approach(key);
    };
    // Kursori mbi një vend: etiketë e vogël + kornizë e bardhë (vetëm me maus)
    let over = 0;
    this.onMove = (e) => {
      if (e.pointerType !== "mouse" || e.buttons || this.drive?.on || this.touring || over) return;
      over = requestAnimationFrame(() => {
        over = 0;
        if (this.disposed || !this.ready) return;
        const k = pick(e), r = dom.getBoundingClientRect(), key = typeof k === "string" ? k : null, s = this.spots.get(key);
        this.ui.hover(key, e.clientX - r.left, e.clientY - r.top);
        this.el.classList.toggle("can-pick", !!k);
        if (this.hovered === key) return;
        this.hovered = key;
        this.hoverMesh.visible = !!s;
        if (s) this.hoverMesh.position.set(s.pos.x, s.pos.y, s.pos.z);
        this.dirty = true;
      });
    };
    this.onLeave = () => { this.ui.hover(null); if (this.hovered) { this.hovered = null; this.hoverMesh.visible = false; this.dirty = true; } };
    dom.addEventListener("pointermove", this.onMove);
    dom.addEventListener("pointerleave", this.onLeave);
    this.onMenu = (e) => e.preventDefault();
    // Konteksti WebGL mund të humbasë (drajveri, kursimi i energjisë): three.js
    // e rikthen vetë; këtu vetëm ndalet dhe rinis vizatimi, pa e prishur faqen.
    this.onLost = (e) => {
      e.preventDefault();
      this.lost = true;
      if (!this.lostNote) {
        this.lostNote = document.createElement("div");
        this.lostNote.className = "viewer-loading";
        this.lostNote.innerHTML = `<span class="spinner"></span> Pamja 3D po rikthehet…`;
        this.el.appendChild(this.lostNote);
      }
    };
    this.onRestored = () => {
      this.lost = false;
      this.lostNote?.remove(); this.lostNote = null;
      envCache = null; carEnv(this.renderer);   // pasqyrimi vizatohet sërish
      this.dirty = true; this.shadowDirty = true;
      if (this.lcd) { this.lcd.sig = null; this.drawLcd(); }
    };
    dom.addEventListener("pointerdown", this.onDown);
    dom.addEventListener("pointerup", this.onUp);
    dom.addEventListener("contextmenu", this.onMenu);
    dom.addEventListener("webglcontextlost", this.onLost);
    dom.addEventListener("webglcontextrestored", this.onRestored);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(this.el);
    this.viewObs = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.dirty = true; });
    this.viewObs.observe(this.el);
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    const changed = Math.abs(this.camera.aspect - w / h) > 0.005;
    this.camera.aspect = w / h;
    this.applyOffset();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.dirty = true;
    // ekrani ndërroi formë (p.sh. telefoni u rrotullua): pamja fillestare
    // përshtatet sërish, por vetëm nëse përdoruesi s'e ka lëvizur kamerën
    if (changed && this.atHome && !this.drive?.on && !this.controls.autoRotate) this.resetView(false);
  }

  select(key) {
    const next = this.spots.has(key) ? key : null;
    if (next && next !== this.selected) {        // drita ngrihet nga dyshemeja
      let e = 0;
      const rise = (dt) => { e = Math.min(1, e + dt / 0.4); this.wallMesh.scale.y = Math.max(0.01, 1 - (1 - e) ** 3); if (e >= 1) this.tickers.delete(rise); };
      this.tickers.add(rise);
    }
    this.selected = next;
    this.syncSel();
    this.ui.refresh();
  }

  // Theksimi ndjek vendin e zgjedhur (ngjyra sipas gjendjes) dhe fshihet kur
  // kati i tij nuk shihet.
  syncSel() {
    const s = this.spots.get(this.selected);
    this.selMesh.visible = !!s && (this.topShown < 0 || s.level <= this.topShown);
    if (s) {
      this.selMesh.position.set(s.pos.x, s.level * H, s.pos.z);
      this.selMat.color.setHex(s.state.mine ? COLORS.mine : COLORS[s.state.status] ?? COLORS.unknown).lerp(_c.setHex(0xffffff), 0.35);
      this.wallMat.uniforms.uColor.value.copy(this.selMat.color);
    }
    this.dirty = true;
  }

  // Pamja fillestare. Kamera vendoset aq larg sa gjithçka që shihet (muret,
  // sheshi i hyrjes, rampa, katet poshtë) të mbushë kornizën me të njëjtën
  // hapësirë anash — njësoj në të katër parkingjet dhe në çdo madhësi ekrani.
  homeView() {
    const { halfW, halfD, spineX, entryZ } = this.dims;
    const lot = this.lot, building = lot.kind === "building", outdoor = lot.kind === "outdoor";
    const whole = building && this.level < 0;
    const top = building ? (whole ? lot.floors - 1 : this.level) : 0;   // kati më i lartë që shihet
    const yTop = whole ? lot.floors * H + 1.5 : top * H + (outdoor ? 2.5 : 4.2);
    const side = outdoor ? 1.5 : 0.4, front = outdoor ? 3 : 0.4;        // parkingu i jashtëm ka pemë përreth
    const pts = [];
    const add = (x, y, z) => pts.push(new THREE.Vector3(x, y, z));
    for (const x of [-halfW - side, halfW + side]) for (const z of [-halfD - side, halfD + front]) {
      add(x, -0.5, z); add(x, yTop, z);
    }
    for (const x of [spineX - 4.5, spineX + 4.5]) add(x, -0.5, entryZ + (lot.kind === "physical" ? 8 : 5));   // sheshi i hyrjes
    if (lot.kind === "physical") for (const z of [-12, 9.5]) add(22.4, 0, z);                 // Arduino dhe breadboard-i
    if (this.ramp) {
      const r = this.ramp, ro = r.r + r.w / 2 + 0.5, L = Math.min(top, lot.floors - 2);
      for (let i = 0; i <= 4; i++) {
        const a = (Math.PI * i) / 4, x = r.cx + ro * Math.sin(a), z = r.cz + ro * Math.cos(a);
        add(x, -0.5, z); add(x, (L + i / 4) * H + 0.9, z);
      }
    }
    // Drejtimi i shikimit; te ekranet e ngushta (telefon) shihet më nga lart,
    // që thellësia e parkingut të mbushë lartësinë e ekranit.
    const tall = THREE.MathUtils.clamp((1.4 - this.camera.aspect) / 0.7, 0, 1);
    const [pitch, turn] = whole ? [17, 32] : building ? [33, 24] : lot.kind === "physical" ? [38, 20] : [28, 24];
    const e = THREE.MathUtils.degToRad(pitch + tall * 24), a = THREE.MathUtils.degToRad(turn);
    const dir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    const pos = fitCamera(this.camera, pts, dir, this.opts.fit ?? 0.03);
    // pika rreth së cilës rrotullohet kamera: aty ku qendra e ekranit prek katin
    const y0 = whole ? (lot.floors * H) / 2 : top * H;
    const target = pos.clone().addScaledVector(dir, -(pos.y - y0) / dir.y);
    return { pos, target, dist: pos.distanceTo(target) };
  }

  flyTo(pos, target, ms = 900) {
    const id = ++this.flight;
    this.atHome = false;
    if (!ms) { this.camera.position.copy(pos); this.controls.target.copy(target); this.controls.update(); this.dirty = true; return; }
    // Harku: kamera rrotullohet rreth qendrës (kënde + largësi), s'pret nëpër parking
    const t0 = this.controls.target.clone(), off = new THREE.Vector3();
    const A = new THREE.Spherical().setFromVector3(off.subVectors(this.camera.position, t0));
    const B = new THREE.Spherical().setFromVector3(off.subVectors(pos, target)), S = new THREE.Spherical();
    if (B.phi < 0.06) B.theta = 0;                                       // nga lart: veriu lart
    const turn = Math.atan2(Math.sin(B.theta - A.theta), Math.cos(B.theta - A.theta));
    let e = 0;
    const tick = (dt) => {
      if (id !== this.flight) { this.tickers.delete(tick); return; }
      e = Math.min(1, e + (dt * 1000) / ms);
      const k = e < 0.5 ? 4 * e * e * e : 1 - (-2 * e + 2) ** 3 / 2;
      S.set(A.radius * (B.radius / A.radius) ** k, A.phi + (B.phi - A.phi) * k, A.theta + turn * k);
      this.controls.target.lerpVectors(t0, target, k);
      this.camera.position.setFromSpherical(S).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
      if (e >= 1) { this.tickers.delete(tick); this.layoutCars(); }
    };
    this.tickers.add(tick);
  }

  /* ---------- Pamjet e gatshme ---------- */
  // "home" | "whole" (Parking 4) | "top" | "lane" | "tour"
  showView(id) {
    if (this.drive?.on) return;
    this.controls.autoRotate = false; this.opts.onRotate?.(false);
    if (id === "tour") { if (this.touring) this.stopTour(); else this.startTour(); return; }
    this.stopTour(false);
    if (id === "whole") { this.setLevel(-1); this.ui.setView("whole"); return; }
    if (this.lot.kind === "building" && this.level < 0) this.setLevel(this.lastLevel || 0, null);
    if (id === "home") this.resetView();
    if (id === "top") this.topView(1100);
    if (id === "lane") {
      const s = this.spots.get(this.selected), { pos, target } = this.laneView(s);
      this.flyTo(pos, target, 1700);
    }
    this.ui.setView(id);
  }

  // Në lartësinë e syve: para vendit të zgjedhur, ose në fillim të Korsisë 1
  laneView(s) {
    const lot = this.lot, y = Math.max(0, lot.kind === "building" ? this.shownLevel() : 0) * H + 1.75;
    if (s) return { pos: new THREE.Vector3(s.pos.x - (this.camera.aspect < 1 ? 11.5 : 7.5), y + 0.3, s.pos.laneZ - s.pos.side * 1.8), target: new THREE.Vector3(s.pos.x, y - 0.9, s.pos.z - s.pos.side * 1.5) };
    const z = G.aisleZ(lot, lot.aisles - 1), x = G.colX(lot, 0) - 5;
    return { pos: new THREE.Vector3(x, y, z), target: new THREE.Vector3(x + 9, y - 0.35, z) };
  }

  focusSpot(key, ms = 1200) {
    const s = this.spots.get(key);
    if (!s) return;
    this.stopTour(false);
    if (this.lot.kind === "building" && this.topShown !== s.level) this.setLevel(s.level, null);
    const k = this.camera.aspect < 1 ? 1.45 : 1, y = s.pos.y;
    this.select(key);
    this.flyTo(new THREE.Vector3(s.pos.x + 5.2 * k, y + 5.4 * k, s.pos.z - s.pos.side * 8.6 * k), new THREE.Vector3(s.pos.x, y + 0.5, s.pos.z), ms);
    this.ui.setView(null);
  }

  // Telefon: kamera afrohet nga i njëjti drejtim dhe vendi del mbi kartelën
  approach(key) {
    const s = this.spots.get(key), S = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    S.radius = Math.min(S.radius, 34); S.phi = Math.min(S.phi, 0.95);
    const off = new THREE.Vector3().setFromSpherical(S), t = new THREE.Vector3(s.pos.x, s.pos.y, s.pos.z);
    t.add(new THREE.Vector3(off.x, 0, off.z).normalize().multiplyScalar(S.radius * 0.17));
    this.flyTo(t.clone().add(off), t, 900);
    this.ui.setView(null);
  }

  zoomBy(k) {
    const t = this.controls.target, off = this.camera.position.clone().sub(t);
    off.setLength(THREE.MathUtils.clamp(off.length() * k, this.controls.minDistance, this.controls.maxDistance));
    this.flyTo(t.clone().add(off), t.clone(), 320);
  }

  // Ku bie një vend në ekran (px brenda kornizës)
  project(key, up = 0, dx = 0) {
    const s = this.spots.get(key);
    _v.set(s.pos.x + dx, s.pos.y + up, s.pos.z).project(this.camera);
    return { x: (_v.x * 0.5 + 0.5) * this.el.clientWidth, y: (0.5 - _v.y * 0.5) * this.el.clientHeight, front: _v.z < 1 };
  }

  /* ---------- Turneu kinematik ----------
     Një fluturim i vetëm: qyteti dhe hyrja → korsia në lartësi syri → sipër
     vendeve → pamja fillestare. Çdo prekje e ndal. */
  startTour() {
    const { halfW: W, halfD: D, spineX, entryZ } = this.dims, lot = this.lot, building = lot.kind === "building";
    const back = building ? Math.max(0, this.level < 0 ? this.lastLevel || 0 : this.level) : -1;
    if (building) { this.setLevel(-1, null); }
    this.clearRoute();
    const V = (x, y, z) => new THREE.Vector3(x, y, z), z1 = G.aisleZ(lot, lot.aisles - 1), xa = G.colX(lot, 0), xb = G.colX(lot, lot.cols - 1);
    const tall = building ? lot.floors * H : 5, y0 = building ? back * H : 0;
    const home = (() => { const l = this.level; if (building) this.level = back; const h = this.homeView(); this.level = l; return h; })();
    const small = lot.kind === "physical";
    const cam = [this.camera.position.clone(), V(W + 26, tall + 14, entryZ + 30), V(spineX + 16, tall * 0.5 + 5, entryZ + (small ? 20 : 27)), back > 0 ? V(spineX - 10, y0 + 9, entryZ + 14) : V(spineX + 0.8, 3.6, entryZ + (small ? 9 : 14)),
      back > 0 ? V(spineX + 0.5, y0 + 3.4, z1 + 4.5) : V(spineX + 0.8, 2.7, z1 + (small ? 6 : 5)), V(xa + 1, y0 + 2.1, z1), V((xa + xb) / 2, y0 + 2.0, z1), V(xb - 1, y0 + 5, z1 - 1), V(xb + 4, y0 + 13, z1 - 8), home.pos];
    const aim = [this.controls.target.clone(), V(0, tall * 0.4, 0), V(spineX + 6, tall * 0.4, 0), V(spineX + 1, y0 + 1.6, entryZ - 6),
      V(xa + 4, y0 + 1.1, z1 - 0.5), V(xa + 10, y0 + 1.1, z1), V(xb + 2, y0 + 1.1, z1 - 1.5), V(xb - 5, y0 + 0.6, z1 - 7), V(0, y0, -D * 0.2), home.target];
    const pc = new THREE.CatmullRomCurve3(cam, false, "centripetal"), ac = new THREE.CatmullRomCurve3(aim, false, "centripetal");
    const id = ++this.flight, len = small ? 15 : 19;
    let e = 0, opened = !building, lod = 0;
    this.atHome = false;
    const tick = (dt) => {
      if (id !== this.flight) { this.tickers.delete(tick); this.endTour(back); return; }
      e = Math.min(1, e + dt / len);
      const k = e < 0.08 ? 6.25 * e * e : e > 0.92 ? 1 - 6.25 * (1 - e) ** 2 : 0.04 + ((e - 0.08) / 0.84) * 0.92;
      const at = k * (cam.length - 1) / (cam.length - 1);
      pc.getPoint(at, this.camera.position); ac.getPoint(at, this.controls.target);
      this.camera.lookAt(this.controls.target);
      if (!opened && k > 0.24) { opened = true; this.level = back; this.showLevels(back, true, true); this.layoutCars(true); }
      if ((lod += dt) > 0.4) { lod = 0; this.layoutCars(); }
      if (e >= 1) { this.tickers.delete(tick); this.endTour(back); this.atHome = true; this.ui.setView("home"); }
    };
    this.traffic.wake();
    this.touring = tick;
    this.el.classList.add("touring");
    this.ui.setView("tour"); this.ui.paint();
    this.tickers.add(tick);
  }
  stopTour(home = true) {
    if (!this.touring) return;
    this.flight++;
    if (home) this.showView("home");
  }
  endTour(back) {
    if (!this.touring || this.disposed) return;
    this.touring = null;
    this.el.classList.remove("touring");
    if (back >= 0) { if (this.level < 0) this.showLevels(back, true); this.level = back; this.opts.onLevel?.(back); }
    this.layoutCars(true);
    this.ui.paint();
  }

  // Pamja nga lart (kalimi drejt hartës 2D) — veriu lart, si te planimetria
  topView(ms = 700) {
    const { halfW, halfD } = this.dims, y = this.lot.kind === "building" ? Math.max(0, this.shownLevel()) * H : 0;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const h = Math.max((halfD + 6) / t, (halfW + 4) / (t * this.camera.aspect));
    this.flyTo(new THREE.Vector3(0, y + h, 0.02 * h), new THREE.Vector3(0, y, 0), ms);
  }

  // Zhvendosja e kornizës: te ballina skena rri djathtas tekstit
  applyOffset() {
    const w = this.el.clientWidth, h = this.el.clientHeight, o = this.opts.offset;
    if (o && w > 900) this.camera.setViewOffset(w, h, -w * o, 0, w, h);
    else if (o > 0) this.camera.setViewOffset(w, h, 0, -h * 0.13, w, h);      // telefon: skena nën tekst
    else if (o && w < 861 && !this.drive?.on) this.camera.setViewOffset(w, h, 0, h * (h < 420 ? 0.03 : 0.12), w, h);   // telefon: skena mbi kartelën e vendit
    else this.camera.clearViewOffset();
  }

  resetView(animate = true) {
    const h = this.homeView();
    // zmadhimi i lejuar dhe mjegulla ndjekin largësinë e pamjes (telefoni e ka kamerën më larg)
    this.controls.maxDistance = Math.max(this.span * 5.5, h.dist * 1.8);
    const far = Math.min(640, Math.max(this.span * 9, h.dist * 4.5));
    this.scene.fog.far = far;
    this.scene.fog.near = Math.min(far * 0.55, Math.max(this.span * 3.2, h.dist * 1.6));
    this.flyTo(h.pos, h.target, animate ? 800 : 0);
    this.atHome = true;       // derisa përdoruesi ta lëvizë kamerën
  }

  // Ballina në telefon: kamera ulët, pranë një veture që shikon nga korsia,
  // me një lëvizje të ngadaltë anash. Kur vetura ikën, kalon te një tjetër.
  heroShot() {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const LIKE = [3, 2, 0, 1, 1];                // sa e përshtatshme është secila veturë e FLEET-it
    let spot = null, checked = -9, shown = -1;
    this.controls.enabled = false;
    this.flight++;
    this.atHome = false;
    this.camera.fov = 60;                        // ekrani i ngushtë: e gjithë vetura në kuadër
    this.camera.updateProjectionMatrix();
    const pick = () => [...this.spots.values()]
      .filter((s) => s.state.status === "occupied" && !s.moving && Math.cos(s.car.yaw) * s.pos.side < 0)
      .sort((a, b) => LIKE[b.car.model % LIKE.length] - LIKE[a.car.model % LIKE.length] || Math.abs(a.pos.x) - Math.abs(b.pos.x))[0] || null;
    this.tickers.add((dt, t) => {
      if (t - checked > 1 && (!spot || spot.state.status !== "occupied" || shown !== !!this.fullCars)) {
        checked = t;
        spot = pick() || spot;
        shown = !!this.fullCars;
        if (!spot) return;
        this.controls.target.set(spot.car.x, 2.1, spot.car.z);
        this.camera.position.set(spot.car.x, 2, spot.car.z + 7);
        this.layoutCars(true);
        this.shadowDirty = true;
      }
      if (!spot) return;
      const nose = Math.cos(spot.car.yaw) > 0 ? 0 : Math.PI, a = nose + 0.62 + (still ? 0 : Math.sin(t * 0.16) * 0.2), r = 7.4;
      this.camera.position.set(spot.car.x + Math.sin(a) * r, 1.75, spot.car.z + Math.cos(a) * r);
      this.camera.lookAt(spot.car.x, 0.45, spot.car.z);
    });
  }

  setAutoRotate(on) {
    this.controls.autoRotate = !!on;
    this.controls.autoRotateSpeed = 1.2;
    if (on) this.atHome = false;
    if (this.spinTick) this.tickers.delete(this.spinTick);
    if (on) { this.spinTick = () => {}; this.tickers.add(this.spinTick); }
  }

  // Cilat kate (dhe rampa) shihen: të gjitha deri te kati `top` (-1 = e gjithë ndërtesa).
  showLevels(top, upRamp = false, animate = false) {
    const was = this.topShown < 0 ? this.levels.length - 1 : this.topShown;
    this.topShown = top;
    this.peel?.();                               // mbyll animacionin e mëparshëm
    this.levels.forEach((g, i) => { g.visible = top < 0 || i <= top; });
    if (animate && was !== (top < 0 ? this.levels.length - 1 : top)) this.peelLevels(was, top < 0 ? this.levels.length - 1 : top);
    if (this.roof) this.roof.visible = top < 0;
    for (const r of this.rampGroups) r.visible = top < 0 || r.userData.level < top || (upRamp && r.userData.level === top);
    this.syncSel();
    this.syncRoute();
    this.shadowDirty = true;
    this.dirty = true;
  }

  // Katet sipër ngrihen dhe largohen (ose zbresin në vend) — jo ndërrim i menjëhershëm
  peelLevels(from, to) {
    const up = to < from, moving = this.levels.filter((_, i) => i > Math.min(from, to) && i <= Math.max(from, to));
    let e = 0;
    const put = (k) => moving.forEach((g, j) => { g.position.y = this.levels.indexOf(g) * H + (up ? k * k : (1 - k) ** 2) * (16 + j * 12); });
    const stop = () => {
      this.tickers.delete(tick); this.peel = null;
      moving.forEach((g) => { g.position.y = this.levels.indexOf(g) * H; if (up) g.visible = false; });
      this.shadowDirty = this.dirty = true;
    };
    const tick = (dt) => { e = Math.min(1, e + dt / 0.55); put(e); if (e >= 1) stop(); };
    moving.forEach((g) => { g.visible = true; });
    put(0);
    this.peel = stop;
    this.tickers.add(tick);
  }

  // Parking 4: -1 = e gjithë ndërtesa; n = prerje te kati n (katet sipër fshihen).
  setLevel(n, animate = true) {
    if (this.lot.kind !== "building") return;
    if (this.drive?.on) this.stopDrive();
    this.level = n;
    const sel = this.spots.get(this.selected);
    if (sel && n >= 0 && sel.level !== n) this.selected = null;
    if (n >= 0) this.lastLevel = n;
    this.showLevels(n, true, true);
    this.opts.onLevel?.(n);
    if (animate !== null) { this.resetView(animate); this.ui.setView(n < 0 ? "whole" : "home"); }
    this.layoutCars(true);
  }

  /* ---------- Navigimi ---------- */
  clearRoute() {
    if (!this.route) return;
    this.tickers.delete(this.route.tick);
    this.scene.remove(this.route.group);
    for (const x of this.route.trash) x.dispose();
    this.route = null;
    this.dirty = true;
  }

  // Vizaton rrugën nëpër pikat [x,y,z] me shigjeta që "rrjedhin" (një rrjetë,
  // e animuar në shader) dhe një shënues që ecën nga fillimi te fundi.
  // Kthen gjatësinë në metra.
  drawRoute(points, { color = 0x00cfff, walker = true } = {}) {
    this.clearRoute();
    const group = new THREE.Group(), trash = [];
    const pts = points.map((p) => new THREE.Vector3(p[0], p[1] + 0.2, p[2]));
    const segs = [], geos = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const len = pts[i - 1].distanceTo(pts[i]);
      if (len < 0.01) continue;
      segs.push({ a: pts[i - 1], b: pts[i], len, start: total });
      total += len;
    }
    // Shirit i vazhduar me kthesa të rrumbullakosura; ngjitja me ashensor
    // tregohet me kone, sepse shiriti nuk shtrihet dot vertikalisht.
    const steep = (g) => Math.abs(g.b.y - g.a.y) / g.len > 0.95;
    let run = [];
    const close = () => { if (run.length) geos.push(ribbon(run)); run = []; };
    for (const g of segs) {
      if (!steep(g)) { run.push(g); continue; }
      close();
      const n = Math.max(1, Math.floor(g.len / 1.6));
      for (let j = 0; j < n; j++) {
        const cone = this.geo.cone.clone(), at = (j + 0.6) / n;
        if (g.b.y < g.a.y) cone.rotateX(Math.PI);
        _v.lerpVectors(g.a, g.b, at);
        cone.translate(_v.x, _v.y, _v.z);
        const flat = cone.toNonIndexed();
        cone.dispose();
        for (const name of ["normal", "uv"]) flat.deleteAttribute(name);
        const m = flat.attributes.position.count;
        flat.setAttribute("aDist", new THREE.Float32BufferAttribute(new Float32Array(m).fill(g.start + g.len * at), 1));
        flat.setAttribute("aSide", new THREE.Float32BufferAttribute(new Float32Array(m).fill(2), 1));
        geos.push(flat);
      }
    }
    close();
    const uniforms = { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uHead: { value: 0 }, uMaxY: { value: 1e9 } };
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      const mat = new THREE.ShaderMaterial({
        uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: `attribute float aDist; attribute float aSide; varying float vDist; varying float vSide; varying float vY;
          void main() { vDist = aDist; vSide = aSide; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        // uHead: rruga zgjatet nga hyrja te vendi · uMaxY: pjesa mbi katin që shihet fshihet
        fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uHead; uniform float uMaxY;
          varying float vDist; varying float vSide; varying float vY;
          void main() {
            if (vDist > uHead || vY > uMaxY) discard;
            float s = abs(vSide);
            if (s > 1.5) { gl_FragColor = vec4(uColor, 0.85); }
            else {
              float px = fwidth(s) + 0.001;
              float body = 1.0 - smoothstep(1.0 - px * 2.0, 1.0, s);
              float rim = smoothstep(0.80 - px, 0.80 + px, s);
              // chevrons
              float w = fract((vDist + s * 0.62 - uTime * 3.2) / 3.0);
              float e = fwidth(vDist) / 3.0 + 0.01;
              float chevron = smoothstep(0.0, e, w) * (1.0 - smoothstep(0.17, 0.17 + e, w)) * (1.0 - smoothstep(0.58, 0.64, s));
              vec3 c = mix(uColor * 0.82, uColor * 1.25, rim);
              c = mix(c, vec3(1.0), chevron);
              gl_FragColor = vec4(c, body * mix(0.74, 0.98, max(rim, chevron)));
            }
            #include <colorspace_fragment>
          }`,
      });
      const arrows = new THREE.Mesh(merged, mat);
      arrows.renderOrder = 3;
      arrows.frustumCulled = false;
      group.add(arrows);
      trash.push(merged, mat);
    }
    // Shënuesi i destinacionit
    const end = pts[pts.length - 1];
    const beaconGeo = new THREE.CylinderGeometry(0.9, 0.9, 7, 20, 1, true);
    const beaconMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(end.x, end.y + 3.4, end.z);
    group.add(beacon);
    trash.push(beaconGeo, beaconMat);

    let dot = null;
    if (walker && segs.length) {
      const g1 = new THREE.SphereGeometry(0.42, 16, 12), m1 = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const g2 = new THREE.SphereGeometry(0.75, 16, 12), m2 = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false });
      dot = new THREE.Mesh(g1, m1);
      dot.add(new THREE.Mesh(g2, m2));
      dot.position.copy(pts[0]).y += 0.5;
      group.add(dot);
      trash.push(g1, m1, g2, m2);
    }
    this.scene.add(group);

    const speed = Math.max(7, total / 5.5);                    // rruga përshkohet për ~5 s
    let elapsed = 0;
    const tick = (dt) => {
      elapsed += dt;
      uniforms.uTime.value = elapsed;
      uniforms.uHead.value = elapsed * Math.max(26, total / 2.5); // shfaqja graduale e shigjetave
      beaconMat.opacity = 0.12 + 0.1 * Math.sin(elapsed * 3);
      if (dot) {
        const cycle = total / speed + 1.2;
        const d = Math.min(total, (elapsed % cycle) * speed);
        const seg = segs.find((s) => d <= s.start + s.len) || segs[segs.length - 1];
        dot.position.lerpVectors(seg.a, seg.b, Math.min(1, (d - seg.start) / seg.len)).y += 0.5;
      }
    };
    this.tickers.add(tick);
    this.route = { group, tick, length: total, trash, uniforms, beacon, endY: points[points.length - 1][1] };
    this.syncRoute();
    return total;
  }

  // Në ndërtesë rruga shihet vetëm deri te kati i dukshëm (dhe rampa që ngjitet
  // prej tij); pjesa më lart do të dukej sikur pluskon në ajër.
  syncRoute() {
    if (!this.route) return;
    const top = this.topShown;
    this.route.uniforms.uMaxY.value = top < 0 ? 1e9 : (top + 1) * H - 0.05;
    this.route.beacon.visible = top < 0 || this.route.endY < (top + 1) * H - 0.5;
  }

  // "Navigo te vendi" / "Gjej veturën": rruga nga hyrja + afrim i kamerës.
  navigateTo(key, { fly = true } = {}) {
    const s = this.spots.get(key);
    if (!s) return null;
    if (this.drive?.on) return this.driveRouteTo(key);
    if (this.lot.kind === "building") this.setLevel(s.level, null);
    this.select(key);
    const length = this.drawRoute(G.route(key));
    if (fly) {
      const y = s.pos.y, narrow = this.camera.aspect < 1 ? 1.5 : 1;
      this.flyTo(
        new THREE.Vector3(s.pos.x - 5 * narrow, y + 12 * narrow, s.pos.laneZ + 15 * narrow),
        new THREE.Vector3(s.pos.x - 2, y, s.pos.laneZ),
        1700
      );
    }
    return { length, level: s.level };
  }

  /* ---------- Modaliteti i vozitjes (simulim) ----------
     Punon njësoj në të katër parkingjet dhe në çdo kat: W A S D / shigjetat
     (ose butonat në ekran te telefoni) për të vozitur nga hyrja; barriera
     hapet, vendi zgjidhet në "telefon" dhe shigjetat çojnë deri aty — në
     Parking 4 edhe nëpër rampë deri te kati i vendit.
     Simulim lokal: vetëm butoni në fund vepron vërtet — «Parko këtu» e
     regjistron parkimin (Parking 2–4), «Skano QR-në» hap faqen e QR-kodit të
     vendit (Parking 1, ku vendin e zë sensori). */
  toggleDrive() {
    if (this.drive?.on) this.stopDrive(); else this.startDrive();
    return !!this.drive?.on;
  }

  startDrive() {
    if (!this.drive) this.buildDrive();
    const d = this.drive;
    this.traffic.clear();
    this.clearRoute();
    this.flight++;
    d.on = true;
    this.applyOffset();
    d.car.visible = true;
    d.spin = this.controls.autoRotate;
    for (const m of this.facades) m.visible = false;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    d.hud.hidden = false;
    if (d.pad) d.pad.hidden = false;
    this.stopTour(false);
    this.ui.drive(true);
    this.resetDrive();
    window.focus();
    this.opts.onDrive?.(true);
  }

  stopDrive() {
    const d = this.drive;
    if (!d || !d.on) return;
    d.on = false;
    this.applyOffset();
    d.car.visible = false;
    d.hud.hidden = true; d.phone.hidden = true;
    if (d.pad) d.pad.hidden = true;
    d.keys.clear();
    this.controls.enabled = true;
    this.controls.autoRotate = !!d.spin;
    for (const m of this.facades) m.visible = true;
    this.clearRoute();
    this.animateArm(this.barrierOpen);
    if (this.lot.kind === "building") this.showLevels(this.level, true);   // mbetet te kati ku ndaloi vetura
    this.layoutCars(true);
    this.ui.drive(false);
    this.resetView();
    this.ui.setView("home");
    this.shadowDirty = true;
    this.opts.onDrive?.(false);
  }

  buildDrive() {
    const car = new THREE.Group();
    car.rotation.order = "YXZ";
    const stand = this.fleet?.find((f) => f.file === DRIVE_FIRST);
    if (stand) for (const [part, src] of [["paint", this.mat.fleetPaint], ["rest", this.mat.fleetRest], ["glass", this.mat.fleetGlass]]) {
      if (!stand[part]) continue;
      const m = new THREE.Mesh(stand[part], src);
      m.castShadow = true;
      car.add(m);
    }
    else {
      const body = new THREE.Mesh(this.geo.carPaint, this.own(this.mat.carPaint.clone()));
      body.material.color.setHex(PAINTS[3]);
      const dark = new THREE.Mesh(this.geo.carDark, this.mat.carDark);
      body.castShadow = dark.castShadow = true;
      car.add(body, dark, new THREE.Mesh(this.geo.carLights, this.mat.carLight));
    }
    car.visible = false;
    car.userData.lights = headlights(this, car, false);
    this.scene.add(car);

    const physical = this.lot.kind === "physical";
    const hud = document.createElement("div");
    hud.className = "v3d-hud";
    hud.hidden = true;
    hud.innerHTML = `<b data-r="status"></b>
      <span class="v3d-keys">W A S D / shigjetat · Space = frenim</span>
      <span data-r="speed"></span>
      <div class="v3d-hud-row">
        <button type="button" data-r="restart">↺ Rifillo</button>
        <label class="v3d-car">Vetura <select data-r="car">${Object.entries(DRIVE_CARS).map(([id, name]) => `<option value="${id}">${name}</option>`).join("")}</select></label>
        <button type="button" data-r="phone" hidden>📱 Zgjidh vendin</button>
        <button type="button" data-r="park" class="go" hidden>${physical ? "📱 Skano QR-në e vendit" : "✓ Parko këtu"}</button>
      </div>`;
    const phone = document.createElement("div");
    phone.className = "v3d-phone";
    phone.hidden = true;
    this.el.append(hud, phone);

    const keys = new Set();
    const KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " "];
    this.onKeyDown = (e) => {
      if (!this.drive.on || !phone.hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (KEYS.includes(k)) { e.preventDefault(); keys.add(k); }
    };
    this.onKeyUp = (e) => keys.delete(e.key.toLowerCase());
    this.onBlur = () => keys.clear();
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);

    // Pajisjet me prekje: timon dhe gaz/frenë në ekran
    let pad = null;
    if (window.matchMedia("(pointer: coarse)").matches) {
      hud.classList.add("touch");
      pad = document.createElement("div");
      pad.className = "v3d-pad";
      pad.hidden = true;
      pad.innerHTML = `<div><button type="button" data-k="a" aria-label="Majtas">◀</button><button type="button" data-k="d" aria-label="Djathtas">▶</button></div>
        <div><button type="button" data-k="s" aria-label="Prapa / frenim">▼</button><button type="button" data-k="w" aria-label="Përpara">▲</button></div>`;
      pad.querySelectorAll("[data-k]").forEach((b) => {
        const k = b.dataset.k;
        const on = (e) => { e.preventDefault(); keys.add(k); b.classList.add("on"); };
        const off = () => { keys.delete(k); b.classList.remove("on"); };
        b.addEventListener("pointerdown", on);
        for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, off);
        b.addEventListener("contextmenu", (e) => e.preventDefault());
      });
      this.el.append(pad);
    }

    const ref = (n) => hud.querySelector(`[data-r="${n}"]`);
    this.drive = {
      on: false, car, hud, phone, pad, keys, isModel: !!this.carAssets, model: DRIVE_FIRST,
      el: { status: ref("status"), speed: ref("speed"), phone: ref("phone"), park: ref("park") },
      v: 0, heading: Math.PI, gate: "waiting", scanAt: 0, entered: false, target: null, arrived: false,
      level: 0, view: -1, ramp: null, lodAt: 0, parking: false,
    };
    ref("restart").onclick = () => this.resetDrive();
    ref("car").onchange = (e) => { this.setDriveCar(e.target.value); e.target.blur(); }; // tastet kthehen te timoni
    let saved = null;
    try { saved = localStorage.getItem("pi_drive"); } catch { /* pa ruajtje */ }
    this.setDriveCar(DRIVE_CARS[saved] ? saved : DRIVE_FIRST);
    ref("phone").onclick = () => this.showPhone();
    ref("park").onclick = async () => {
      const d = this.drive;
      if (!d.target || d.parking) return;
      d.parking = true;                          // gjatë regjistrimit vendi bëhet "i zënë" — nga ne vetë
      d.el.park.disabled = true;
      try {
        await this.opts.onPark?.(d.target);
        d.parking = false;
        if (!this.disposed) this.stopDrive();
      } catch {
        d.parking = false;
        if (!this.disposed) d.el.park.disabled = false;
      }
    };
  }

  // Kopje e detajuar e një modeli (demonstrimi), me pasqyrim mbi bojë
  async heroModel(id) {
    const m = (await loadDriveModel(id)).clone(true);
    m.traverse((o) => { if (o.isMesh) for (const x of [o.material].flat()) useEnv(this.renderer, x, 1.3); });
    return m;
  }

  // Ndërron veturën që vozitet; pozicioni dhe rruga nuk preken.
  async setDriveCar(id) {
    const d = this.drive;
    d.model = id;
    d.hud.querySelector('[data-r="car"]').value = id;
    try { localStorage.setItem("pi_drive", id); } catch { /* pa ruajtje */ }
    let next = null;
    try { if (id === "rs7" && !this.carAssets) this.carAssets = await loadCarAssets();
      next = id === "rs7" ? (this.carAssets && heroCar(this.carAssets, 3)) : (await loadDriveModel(id)).clone(true); }
    catch (e) { console.warn("Modeli i veturës s'u ngarkua:", id, e.message); }
    if (this.disposed || d.model !== id) return;
    if (!next) {                                 // mbetet vetura që është tani
      if (id !== DRIVE_FIRST) { d.model = DRIVE_FIRST; d.hud.querySelector('[data-r="car"]').value = DRIVE_FIRST; }
      return;
    }
    // pa pasqyrim mjedisi boja metalike e këtyre modeleve del e zezë
    next.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) useEnv(this.renderer, m, 1.3); });
    d.car.clear();
    d.car.add(next);
    d.car.userData.lights = headlights(this, d.car, false);
    this.dirty = true; this.shadowDirty = true;
  }

  resetDrive() {
    const d = this.drive, { spineX, entryZ } = this.dims;
    Object.assign(d, { v: 0, heading: Math.PI, gate: "waiting", scanAt: 0, entered: false, target: null, arrived: false, level: 0, ramp: null, parking: false });
    d.keys.clear();
    d.phone.hidden = true;
    d.el.phone.hidden = true; d.el.park.hidden = true; d.el.park.disabled = false;
    d.car.position.set(spineX, 0.06, entryZ + 9.5);
    d.car.rotation.set(0, d.heading, 0);
    d.view = -1;                                 // detyron rifreskimin e kateve që shihen
    this.setDriveView(0);
    this.clearRoute();
    this.animateArm(false);
    d.el.status.textContent = this.lot.kind === "physical"
      ? "Afrohu te barriera e hyrjes — sensori e sheh veturën"
      : "Afrohu te barriera — kamera lexon targën";
    // kamera menjëherë prapa veturës
    this.camera.position.set(spineX, 4.7, entryZ + 18);
  }

  // Gjatë vozitjes shihet kati i veturës (me katet poshtë tij dhe rampën lart).
  setDriveView(level) {
    const d = this.drive;
    if (d.view === level) return;
    d.view = level;
    if (this.lot.kind !== "building") return;
    this.level = level;
    this.showLevels(level, true);
    this.opts.onLevel?.(level);
    this.layoutCars(true);
  }

  plate() { return (this.opts.getPlate?.() || "01-247-AB").toUpperCase(); }

  // Vendet ku shoferi mund të shkojë: të lirat dhe rezervimi i tij.
  openSpots() { return [...this.spots.values()].filter((s) => this.canTake(s)); }

  carPoint() {
    const p = this.drive.car.position;
    return [p.x, p.y - 0.06, p.z];
  }

  // Vendi i lirë me rrugën më të shkurtër nga pozicioni i veturës.
  nearestFree() {
    const from = this.carPoint();
    let best = null, len = Infinity;
    for (const s of this.spots.values()) {
      if (s.state.status !== "free" || this.kinds?.[s.key]) continue;   // vendet e posaçme vetëm për kë i duhen
      const l = G.routeLength(G.driveRoute(s.key, from));
      if (l < len) { len = l; best = s.key; }
    }
    return best;
  }

  // "Telefoni" i shoferit: zgjedhja e vendit — sugjerimi më i afërt, pastaj
  // lista sipas katit dhe korsisë (si në aplikacion).
  showPhone() {
    const d = this.drive, lot = this.lot;
    if (!d.on || !d.entered) return;
    d.v = 0; d.keys.clear();
    let choice = this.canTake(this.spots.get(d.target)) ? d.target : null;
    let floor = choice ? this.spots.get(choice).level : d.level;
    d.phone.hidden = false;
    const list = () => d.phone.querySelector(".v3d-phone-list");
    const paint = () => {
      const scroll = list()?.scrollTop || 0;
      const near = this.nearestFree();
      const booked = [...this.spots.values()].find((s) => s.state.myRes && s.state.status === "reserved")?.key;
      const lanes = [];
      for (let k = lot.aisles - 1; k >= 0; k--) {
        const r = G.laneRange(lot, k, floor);
        let cells = "", free = 0;
        for (let n = r.from; n <= r.to; n++) {
          const s = this.spots.get(`${lot.id}-P${n}`);
          const ok = this.canTake(s);
          if (ok) free++;
          const cls = s.state.mine ? "mine" : ok && s.state.myRes ? "free booked" : s.state.status;
          cells += `<button type="button" class="${cls}${s.key === choice ? " sel" : ""}" data-key="${s.key}" ${ok ? "" : "disabled"}>${n}</button>`;
        }
        lanes.push(`${lot.aisles > 1 ? `<small>Korsia ${G.laneNo(lot, k)} · ${free} të lira</small>` : ""}<div class="v3d-phone-grid">${cells}</div>`);
      }
      d.phone.innerHTML = `<div class="v3d-phone-top">AutoParking · ${this.plate()}</div>
        ${booked ? `<button type="button" class="near booked" data-key="${booked}">★ Rezervimi yt: <b>${booked}</b></button>` : ""}
        ${near ? `<button type="button" class="near" data-key="${near}">⚡ Më i afërti i lirë: <b>${near}</b></button>` : booked ? "" : `<p>S'ka vend të lirë për momentin</p>`}
        ${lot.floors > 1 ? `<div class="v3d-phone-tabs">${Array.from({ length: lot.floors }, (_, i) =>
          `<button type="button" data-floor="${i}" class="${i === floor ? "on" : ""}">Kati ${i + 1}</button>`).join("")}</div>` : ""}
        <div class="v3d-phone-list">${lanes.join("")}</div>
        <p>${choice ? `Vendi i zgjedhur: <b>${choice}</b>` : "Zgjidh një vend të lirë"}</p>
        <button type="button" class="go" data-r="start" ${choice ? "" : "disabled"}>➤ Nis navigimin</button>
        <button type="button" data-r="close">Mbyll</button>`;
      list().scrollTop = scroll;
      d.phone.querySelectorAll("[data-floor]").forEach((b) => (b.onclick = () => { floor = +b.dataset.floor; paint(); list().scrollTop = 0; }));
      d.phone.querySelectorAll("[data-key]").forEach((b) => (b.onclick = () => {
        choice = b.dataset.key;
        floor = this.spots.get(choice).level;
        paint();
        // vendi i zgjedhur sillet në pamje (vetëm lista lëviz, jo faqja)
        const sel = d.phone.querySelector(".v3d-phone-grid .sel"), box = list();
        if (!sel) return;
        const a = sel.getBoundingClientRect(), c = box.getBoundingClientRect();
        if (a.top < c.top || a.bottom > c.bottom) box.scrollTop += a.top - c.top - (c.height - a.height) / 2;
      }));
      d.phone.querySelector('[data-r="start"]').onclick = () => {
        if (!choice) return;
        d.phone.hidden = true;
        if (!this.driveRouteTo(choice)) { choice = null; this.showPhone(); }   // u zu ndërkohë
      };
      d.phone.querySelector('[data-r="close"]').onclick = () => { d.phone.hidden = true; };
    };
    d.repaintPhone = paint;
    paint();
  }

  // Rruga nga pozicioni aktual i veturës deri te vendi i zgjedhur (çdo kat).
  driveRouteTo(key) {
    const d = this.drive, s = this.spots.get(key);
    if (!this.canTake(s)) return null;
    d.target = key; d.arrived = false;
    d.el.park.hidden = true;
    this.select(key);
    const length = this.drawRoute(G.driveRoute(key, this.carPoint()), { walker: false });
    const up = s.level !== d.level ? ` · Kati ${s.level + 1}, nëpër rampë` : "";
    d.el.status.textContent = `Ndiq shigjetat deri te ${key}${up}`;
    return { length, level: s.level };
  }

  // Gjendja live ndryshoi gjatë vozitjes: po u zu vendi drejt të cilit po shkon
  // shoferi, ai njoftohet dhe zgjedh një tjetër (si në një parking të vërtetë).
  checkDriveTarget() {
    const d = this.drive;
    if (!d.phone.hidden) d.repaintPhone?.();
    const s = this.spots.get(d.target);
    if (!s || d.parking || s.state.mine || this.canTake(s)) return;
    // Maketa: shoferi ka mbërritur dhe SENSORI i vendit sheh një veturë — është
    // e tija. Mbetet vetëm skanimi i QR-kodit (pa të barriera e daljes s'hapet).
    if (!this.lot.online && d.arrived && s.state.status === "occupied" && !s.state.verified) {
      d.el.status.textContent = `Sensori e pa veturën te ${d.target} — skano QR-kodin e vendit që të verifikohesh`;
      return;
    }
    const lost = d.target;
    d.target = null; d.arrived = false;
    d.el.park.hidden = true;
    this.clearRoute();
    this.select(null);
    d.el.status.textContent = `Vendi ${lost} u zu ndërkohë — zgjidh një vend tjetër`;
    if (d.entered) this.showPhone();
  }

  driveTick(dt) {
    const d = this.drive, lot = this.lot, r = this.ramp;
    const { spineX, entryZ, halfW, halfD } = this.dims;
    const K = d.keys, p = d.car.position;
    const now = performance.now();
    const held = !d.phone.hidden;                              // telefoni i hapur → vetura rri në vend
    const fwd = !held && (K.has("w") || K.has("arrowup")), back = !held && (K.has("s") || K.has("arrowdown"));
    d.v = THREE.MathUtils.clamp(d.v + (fwd ? 6 : back ? -6 : 0) * dt, -3.5, DRIVE_VMAX);
    if (!fwd && !back) d.v *= Math.exp(-2 * dt);
    if (held || K.has(" ")) d.v *= Math.exp(-12 * dt);
    let pitch = 0;

    if (d.ramp) {
      // Në rampë vetura ndjek harkun vetë (timoni s'ka efekt): t = 0 poshtë … 1 lart.
      // off = sa larg mesit të rampës hyri vetura — e mban deri në dalje.
      const R = d.ramp, rad = r.r + R.off;
      R.t += (R.dir * d.v * dt) / (Math.PI * rad);
      if (R.t >= 1 || R.t <= 0) {
        const top = R.t >= 1;
        d.level = R.L + (top ? 1 : 0);
        d.heading = Math.PI / 2 + (top ? Math.PI : 0) + (R.dir < 0 ? Math.PI : 0);
        p.set(r.cx - 0.7, d.level * H + 0.06, top ? r.zOut - R.off : r.zIn + R.off);
        d.ramp = null;
        this.setDriveView(d.level);
        if (d.target && !d.arrived) d.el.status.textContent = `Kati ${d.level + 1} — ndiq shigjetat deri te ${d.target}`;
      } else {
        const a = Math.PI * R.t;
        p.set(r.cx + rad * Math.sin(a), (R.L + R.t) * H + 0.06, r.cz + rad * Math.cos(a));
        d.heading = Math.PI / 2 + a + (R.dir < 0 ? Math.PI : 0);
        pitch = -R.dir * Math.atan2(H, Math.PI * rad);
        this.setDriveView(R.t >= 0.4 ? R.L + 1 : R.L);
      }
    } else {
      const steer = held ? 0 : (K.has("a") || K.has("arrowleft") ? 1 : 0) - (K.has("d") || K.has("arrowright") ? 1 : 0);
      // timoni kthen më fort kur vetura ecën ngadalë (rreze ≈ 2.6 m) — manovrat
      // e parkimit dalin lehtë edhe në maketën e vogël; shpejt: rreze ≈ 4.5 m
      d.heading += steer * d.v * (0.22 + 0.16 * Math.max(0, 1 - Math.abs(d.v) / 5)) * dt;
      const nx = p.x + Math.sin(d.heading) * d.v * dt, nz = p.z + Math.cos(d.heading) * d.v * dt;
      const l = d.level;

      // Barriera e hyrjes: skanimi i targës (ANPR i simuluar) / sensori i maketës
      if (l === 0) {
        const atGate = Math.abs(p.x - spineX) < 3 && p.z >= entryZ + 1 && p.z < entryZ + 7;
        if (d.gate === "waiting" && atGate) {
          d.gate = "scan"; d.scanAt = now;
          d.el.status.textContent = lot.kind === "physical" ? "Sensori i hyrjes e pa veturën…" : "Kamera po skanon targën…";
        }
        if (d.gate === "scan" && now - d.scanAt > 1400) {
          const free = this.openSpots().length > 0;
          d.gate = free ? "open" : "denied";
          d.el.status.textContent = free
            ? (lot.kind === "physical" ? "Ka vend — barriera e hyrjes u hap" : `Targa ${this.plate()} · hyrja lejohet`)
            : (lot.kind === "physical" ? "Parkingu është plot — barriera mbetet e mbyllur" : `Targa ${this.plate()} · parkingu është plot`);
          if (free) this.animateArm(true);
          if (this.lcd) this.lcdMessage(Lcd.message(free ? "entry" : "full", 0, this.lcdStates), 4000);
        }
      }

      // Ku lejohet vetura: brenda katit, te korridori i hyrjes dhe te lidhjet me rampën
      const inLot = Math.abs(nx) <= halfW - 1.4 && nz >= -halfD + 1.4 && nz <= halfD - 1.6;
      const onEntry = l === 0 && nz > halfD - 2.4 && nz <= entryZ + 12 && Math.abs(nx - spineX) <= 2.9;
      const upRamp = r && l < lot.floors - 1 && Math.abs(nz - r.zIn) < 2.3;
      const downRamp = r && l > 0 && Math.abs(nz - r.zOut) < 2.3;
      const toRamp = (upRamp || downRamp) && nx > halfW - 1.5 && nx <= r.cx + 0.4;
      const crossing = l === 0 && p.z >= entryZ + 2.4 && nz < entryZ + 2.4;
      const gateBlocked = crossing && (d.gate !== "open" || this.arm.rotation.z < 1.2);
      // pengesat: veturat e parkuara dhe bërthama e ashensorit (Parking 4)
      let hit = !!this.roof && Math.abs(nx - (this.dims.coreX - 0.2)) < 2.3 && Math.abs(nz) < 2.7;
      for (const s of this.layers[l].spots) {
        if (hit) break;
        if (s.state.status === "occupied" && Math.abs(nx - s.car.x) < 2 && Math.abs(nz - s.car.z) < 3.3) hit = true;
      }
      if ((inLot || onEntry || toRamp) && !gateBlocked && !hit) { p.x = nx; p.z = nz; } else d.v = 0;
      p.y = l * H + 0.06;

      // Hyrja në rampë (lart nga Korsia 1, ose poshtë nga korsia e fundit)
      if (toRamp && p.x > r.cx - 0.3) {
        const facingOut = Math.sin(d.heading) > 0;            // hunda nga +x (drejt rampës)
        const lim = r.w / 2 - 1.1;
        if (upRamp) d.ramp = { L: l, t: 0.001, dir: facingOut ? 1 : -1, off: THREE.MathUtils.clamp(p.z - r.zIn, -lim, lim) };
        else d.ramp = { L: l - 1, t: 0.999, dir: facingOut ? -1 : 1, off: THREE.MathUtils.clamp(r.zOut - p.z, -lim, lim) };
        d.el.status.textContent = upRamp ? `Rampa ↑ Kati ${l + 2}` : `Rampa ↓ Kati ${l}`;
      }

      if (!d.entered && d.gate === "open" && l === 0 && p.z < entryZ - 3) {
        d.entered = true;
        d.el.phone.hidden = false;
        d.el.status.textContent = "Mirë se vini — zgjidh vendin në telefon";
        this.showPhone();
      }
      if (d.target && !d.arrived) {
        const s = this.spots.get(d.target);
        // mbërritja: vetura brenda vendit dhe pothuaj e ndalur
        if (s.level === l && Math.abs(p.x - s.pos.x) < 1.25 && Math.abs(p.z - s.pos.z) < 2.1 && Math.abs(d.v) < 0.8) {
          d.arrived = true;
          this.clearRoute();
          d.el.status.textContent = lot.online
            ? `Mbërrite te ${d.target}`
            : `Mbërrite te ${d.target} — skano QR-kodin e vendit që të verifikohesh`;
          d.el.park.hidden = false;
        }
      }
    }

    d.car.rotation.set(pitch, d.heading, 0);
    const sx = Math.sin(d.heading), cz = Math.cos(d.heading);
    _v.set(p.x - sx * 8.5, p.y + 4.6, p.z - cz * 8.5);
    this.camera.position.lerp(_v, 1 - Math.exp(-6 * dt));
    this.camera.lookAt(p.x + sx * 3, p.y + 1, p.z + cz * 3);
    d.el.speed.textContent = Math.round(Math.abs(d.v) * 3.6) + " km/h";
    if (now - d.lodAt > 500) { d.lodAt = now; this.layoutCars(); }
  }

  /* ---------- Mbyllja ---------- */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (activeScene === this) activeScene = null;
    cancelAnimationFrame(this.raf);
    clearInterval(this.lcdClock);
    clearTimeout(this.lcdTimer);
    this.resizeObs?.disconnect();
    this.viewObs?.disconnect();
    this.ui.dispose();
    if (this.onKeyDown) {
      window.removeEventListener("keydown", this.onKeyDown);
      window.removeEventListener("keyup", this.onKeyUp);
      window.removeEventListener("blur", this.onBlur);
    }
    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.onDown);
    dom.removeEventListener("pointerup", this.onUp);
    dom.removeEventListener("pointermove", this.onMove);
    dom.removeEventListener("pointerleave", this.onLeave);
    dom.removeEventListener("contextmenu", this.onMenu);
    dom.removeEventListener("webglcontextlost", this.onLost);
    dom.removeEventListener("webglcontextrestored", this.onRestored);
    this.traffic.clearStreet();
    this.traffic.clear();
    this.controls.dispose();
    this.tickers.clear();
    if (this.route) { for (const x of this.route.trash) x.dispose(); this.route = null; }
    for (const s of this.spots.values()) if (s.pin) { s.pin.ring.material.dispose(); s.pin.glow.material.dispose(); }
    // Lirohen vetëm burimet e KËSAJ skene; "kit"-et dhe modeli i veturës mbeten
    // gati për parkingun tjetër (WebGL-i është i përbashkët).
    // Nëse shader-at po përpilohen ende, materialet lirohen sapo të mbarojë
    // përpilimi (three.js i kontrollon deri atëherë).
    const free = () => { for (const x of this.owned) x.dispose?.(); this.owned.length = 0; };
    if (this.compiling) this.compiling.then(free); else free();
    this.renderer.renderLists.dispose();
    this.drive?.hud.remove();
    this.drive?.phone.remove();
    this.drive?.pad?.remove();
    this.lostNote?.remove();
    dom.remove();
  }
}

window.Scene3D = { ParkingScene, webglAvailable };
