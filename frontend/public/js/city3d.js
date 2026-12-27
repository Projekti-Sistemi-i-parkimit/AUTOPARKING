/* ============================================================
   Atmosfera e pamjes 3D: qielli, qyteti përreth, llambat e rrugës dhe
   rrethet e dritës në tokë. Gjithçka është procedurale (pa shkarkime) dhe
   vizatohet me pak thirrje: i gjithë qyteti është NJË rrjetë e instancuar.

     const city = buildCity(s)     thirret nga scene3d.js pas buildSite
     city.phase(P)                 ditë / muzg / natë (tabela PHASES)
     city.tick(camera, target)     para çdo kuadri
   s.lights = [[x, y, z, rrezja, "glow"?], …] — burimet e dritës të mbledhura
   nga site3d.js dhe nga ky skedar.
   ============================================================ */
import * as THREE from "three";
import { addOutdoorVegetation } from "./vegetation3d.js";

const G = window.ParkGeo;
const H = G.LEVEL_H;

/* Rreth i butë (dritë, shkëlqim, hije) — një teksturë për gjithë faqen */
let radial = null;
export function radialTexture() {
  if (radial) return radial;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 1], [0.18, 0.72], [0.42, 0.3], [0.7, 0.08], [1, 0]]) r.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (radial = new THREE.CanvasTexture(c));
}

function rng(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

/* ---------- Qielli ---------- */
function sky(s) {
  const mat = s.own(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: false,
    uniforms: { uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uLow: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uStars: { value: 0 } },
    vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); }",
    fragmentShader: `uniform vec3 uTop, uMid, uLow, uSun, uSunColor; uniform float uStars; varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = mix(uLow, uMid, smoothstep(0.0, 0.13, d.y));
        c = mix(c, uTop, smoothstep(0.1, 0.62, d.y));
        float a = max(0.0, dot(d, normalize(uSun)));
        c += uSunColor * (pow(a, 420.0) * 0.9 + pow(a, 14.0) * 0.12);
        if (uStars > 0.0 && d.y > 0.03) {
          vec3 q = d * 150.0, cell = floor(q);
          float h = hash(cell);
          float star = step(0.9965, h) * (1.0 - smoothstep(0.06, 0.42, length(fract(q) - 0.5)));
          c += vec3(0.8, 0.88, 1.0) * star * uStars * smoothstep(0.03, 0.3, d.y);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  const m = new THREE.Mesh(s.own(new THREE.SphereGeometry(10, 32, 20)), mat);
  m.frustumCulled = false;
  m.renderOrder = -100;
  s.scene.add(m);
  return mat.uniforms;
}

/* ---------- Qyteti ----------
   Kuti me dritare të llogaritura në shader. Ndërtesat që do të dilnin mes
   kamerës dhe parkingut ulen vetë (uCam → uAim), që vendet të shihen gjithmonë. */
function skyline(s) {
  const { halfW: W, halfD: D, entryZ, spineX } = s.dims, far = s.lot.kind === "outdoor";
  const rnd = rng(7919 + s.lot.n * 131), pos = [], size = [], seed = [];
  const step = s.low ? 32 : 25, reach = step * (s.low ? 6 : 9), z0 = entryZ + 11;
  for (let gx = -reach; gx <= reach; gx += step) for (let gz = -reach; gz <= reach * 0.8; gz += step) {
    const x = gx + (rnd() - 0.5) * 6, z = gz + (rnd() - 0.5) * 6, k = rnd(), w = 11 + rnd() * 8, d = 11 + rnd() * 8;
    const side = Math.abs(x) - W, back = -z - D;
    if (z > z0 - 13 && z < z0 + 26) continue;                              // rruga dhe trotuaret
    if (far ? back < 78 && side < 92 && z < z0 : back < 24 && side < 30 && z < z0) continue;
    if (z > z0 && z < z0 + 44) continue;
    const away = Math.max(back, side, 0);
    // qendra e qytetit prapa parkingut; përpara vetëm shtëpi të ulëta
    let h = z > 0 ? 5 + k * 6 : 9 + k * k * 34 + (back > 60 ? 10 * rnd() : 0);
    if (away < 45 && z < 0) h = Math.min(h, 24);
    if (Math.abs(x - spineX) < 10 && z > 0) continue;
    pos.push(x, z); size.push(w, h, d); seed.push(rnd() * 97 + 1);
  }
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const geo = s.own(new THREE.InstancedBufferGeometry());
  geo.index = box.index;
  for (const n of ["position", "normal"]) geo.setAttribute(n, box.attributes[n]);
  geo.setAttribute("aPos", new THREE.InstancedBufferAttribute(new Float32Array(pos), 2));
  geo.setAttribute("aSize", new THREE.InstancedBufferAttribute(new Float32Array(size), 3));
  geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(seed), 1));
  geo.instanceCount = seed.length;
  const mat = s.own(new THREE.ShaderMaterial({
    fog: true, toneMapped: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uCam: { value: new THREE.Vector2() }, uAim: { value: new THREE.Vector2() }, uNight: { value: 1 }, uSun: { value: new THREE.Vector3(0, 1, 0) },
      uWall: { value: new THREE.Color() }, uShade: { value: new THREE.Color() } }]),
    vertexShader: `attribute vec2 aPos; attribute vec3 aSize; attribute float aSeed;
      uniform vec2 uCam, uAim; varying vec3 vP; varying vec3 vN; varying float vSeed; varying float vH;
      #include <fog_pars_vertex>
      void main() {
        vec2 ab = uAim - uCam; float t = clamp(dot(aPos - uCam, ab) / max(1.0, dot(ab, ab)), 0.0, 0.8);
        float gap = distance(aPos, uCam + ab * t);
        float up = mix(0.04, 1.0, smoothstep(16.0, 40.0, gap));
        vH = aSize.y * up;
        vP = position * vec3(aSize.x, vH, aSize.z); vN = normal; vSeed = aSeed;
        vec4 mvPosition = modelViewMatrix * vec4(vP + vec3(aPos.x, -0.1, aPos.y), 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uNight; uniform vec3 uSun, uWall, uShade;
      varying vec3 vP; varying vec3 vN; varying float vSeed; varying float vH;
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float tone = 0.72 + 0.5 * fract(vSeed * 7.31);
        float sun = max(0.0, dot(vN, normalize(uSun)));
        vec3 wall = mix(uShade, uWall, 0.25 + 0.75 * sun) * tone;
        wall = mix(wall, wall * vec3(1.1, 0.98, 0.88), step(0.55, fract(vSeed * 3.7)));
        vec3 c = wall;
        if (vN.y < 0.5) {
          float u = abs(vN.x) > 0.5 ? vP.z : vP.x;
          float wide = 1.9 + 1.5 * fract(vSeed * 1.7);
          vec2 g = vec2(u / wide + 50.0, vP.y / 3.1), cell = floor(g), f = fract(g), px = fwidth(g);
          float pane = smoothstep(0.14, 0.14 + px.x, f.x) * (1.0 - smoothstep(0.86 - px.x, 0.86, f.x))
                     * smoothstep(0.24, 0.24 + px.y, f.y) * (1.0 - smoothstep(0.82 - px.y, 0.82, f.y));
          pane = mix(pane, 0.42, clamp(max(px.x, px.y) * 1.6 - 0.35, 0.0, 1.0));
          pane *= step(vP.y, vH - 1.2) * step(0.6, vP.y);
          float r = hash(cell + floor(vSeed) + vN.xz * 13.0);
          vec3 day = mix(vec3(0.16, 0.24, 0.32), vec3(0.42, 0.56, 0.68), 0.35 + 0.65 * r * sun);
          vec3 warm = mix(vec3(1.0, 0.72, 0.36), vec3(0.72, 0.86, 1.0), step(0.72, fract(r * 9.0)));
          vec3 night = mix(vec3(0.018, 0.03, 0.055), warm * (0.35 + 0.5 * fract(r * 5.0)), step(0.56, r));
          c = mix(c, mix(day, night, uNight), pane);
        }
        c *= mix(0.62, 1.0, smoothstep(0.0, 7.0, vP.y));                    // më errët te toka
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  s.scene.add(m);
  return mat.uniforms;
}

/* ---------- Toka e qytetit: blloqe, rrugë dhe dritat e tyre ---------- */
function cityGround(s) {
  const mat = s.own(new THREE.ShaderMaterial({
    fog: true, toneMapped: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uNight: { value: 1 }, uStreet: { value: s.dims.entryZ + 15.5 }, uBlock: { value: new THREE.Color() }, uRoad: { value: new THREE.Color() } }]),
    vertexShader: `varying vec2 vW;
      #include <fog_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uNight, uStreet; uniform vec3 uBlock, uRoad; varying vec2 vW;
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        const float P = ${(s.low ? 32 : 25).toFixed(1)};
        vec2 g = vW / P, near = abs(fract(g) - 0.5) * P;
        vec2 px = fwidth(vW);
        float road = 1.0 - min(smoothstep(3.0 - px.x, 3.0 + px.x, near.x), smoothstep(3.0 - px.y, 3.0 + px.y, near.y));
        float own = smoothstep(11.0, 13.0, abs(vW.y - uStreet));
        road *= own;
        float h = hash(floor(g + 0.5));
        vec3 block = uBlock * (0.86 + 0.28 * h);
        block = mix(block, uBlock * vec3(0.62, 0.86, 0.52), step(0.62, h));
        vec3 c = mix(block, uRoad, road);
        float curb = min(near.x, near.y);
        c = mix(c, uBlock * 1.16, own * smoothstep(3.0, 3.0 + px.x, curb) * (1.0 - smoothstep(4.6, 4.6 + px.x, curb)) * 0.75);
        float axis = near.x < near.y ? vW.y : vW.x, off = min(near.x, near.y);
        float dash = step(0.5, fract(axis / 5.0)) * (1.0 - smoothstep(0.1, 0.1 + max(px.x, px.y), off)) * road;
        c += dash * 0.16 * mix(1.0, 0.35, uNight);
        float l = min(length(vec2(near.x - 2.6, (fract(vW.y / 12.5) - 0.5) * 12.5)), length(vec2(near.y - 2.6, (fract(vW.x / 12.5) - 0.5) * 12.5)));
        c += own * uNight * vec3(1.0, 0.68, 0.34) * (exp(-l * l * 0.09) * 0.2 + exp(-l * l * 2.5) * 0.75);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  const m = new THREE.Mesh(s.own(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2)), mat);
  m.position.y = -0.12;
  s.scene.add(m);
  return mat.uniforms;
}

/* ---------- Llambat e rrugës publike dhe pemët e trotuarit (Parking 2 dhe 4) ---------- */
function streetFurniture(s) {
  const { halfW: W, entryZ, spineX } = s.dims, z0 = entryZ + 11, posts = [];
  for (let x = spineX + 12; x < W + 70; x += 21) posts.push([x, z0 - 2.0, 1]);
  for (let x = spineX - 12; x > -W - 60; x -= 21) posts.push([x, z0 - 2.0, 1]);
  const steel = s.own(new THREE.MeshStandardMaterial({ color: 0x25303c, metalness: 0.5, roughness: 0.5 }));
  const inst = (geo, list) => {
    const m = s.own(new THREE.InstancedMesh(s.own(geo), steel, list.length));
    list.forEach((p, i) => m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p[0], p[1], p[2])));
    m.frustumCulled = false;
    s.scene.add(m);
  };
  inst(new THREE.CylinderGeometry(0.06, 0.11, 6.6, 8), posts.map(([x, z]) => [x, 3.3, z]));
  inst(new THREE.BoxGeometry(0.12, 0.09, 2.2), posts.map(([x, z]) => [x, 6.56, z + 0.95]));
  inst(new THREE.BoxGeometry(0.34, 0.12, 0.8), posts.map(([x, z]) => [x, 6.5, z + 1.9]));
  for (const [x, z] of posts) s.lights.push([x, 6.36, z + 1.9, 9, true]);

  const trees = [];
  let n = 0;
  for (let x = -W - 34; x < W + 44; x += s.low ? 16 : 11) if (Math.abs(x - spineX) > 9) trees.push([x, z0 + 13.6, 4.4 + (n % 3) * 0.7, n++ % 3]);
  const g = new THREE.Group();
  s.scene.add(g);
  addOutdoorVegetation(THREE, g, { trees, beds: [], leaves: s.low ? 0.3 : 0.6 });
  g.traverse((o) => {
    if (!o.isInstancedMesh) return;
    s.own(o); s.own(o.geometry); s.own(o.material);
    if (o.material.map) s.own(o.material.map);
    o.computeBoundingSphere();
  });
}

/* ---------- Rrethet e dritës në dysheme + shkëlqimi i llambave ---------- */
function pools(s, parent, list, color) {
  if (!list.length) return null;
  const mat = s.own(new THREE.MeshBasicMaterial({ map: radialTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  const m = s.own(new THREE.InstancedMesh(s.own(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)), mat, list.length));
  list.forEach(([x, y, z, r, k = 1], i) => m.setMatrixAt(i, new THREE.Matrix4().makeScale(r * k, 1, r).setPosition(x, y, z)));
  m.frustumCulled = false;
  m.renderOrder = 0.5;
  parent.add(m);
  return mat;
}

export function buildCity(s) {
  const kind = s.lot.kind, lot = s.lot, { halfW, halfD, spineX } = s.dims;
  const skyU = sky(s), mats = [];
  if (kind === "indoor" || kind === "building") streetFurniture(s);
  const city = kind === "physical" ? null : skyline(s);
  const ground = kind === "indoor" || kind === "building" ? cityGround(s) : null;

  // llambat e jashtme: rreth i ngrohtë në tokë + shkëlqim te koka e llambës
  mats.push([pools(s, s.scene, s.lights.map(([x, , z, r]) => [x, 0.035, z, r]), 0xffc98a), 0.62]);
  const heads = s.lights.filter((l) => l[4]);
  if (heads.length) {
    const g = s.own(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(heads.flatMap(([x, y, z]) => [x, y, z]), 3));
    const mat = s.own(new THREE.PointsMaterial({ size: 5, map: radialTexture(), color: 0xffd29a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false; p.renderOrder = 7;
    s.scene.add(p);
    mats.push([mat, 0.95]);
  }
  // dritat LED mbi korsi (parkingjet e mbyllura): rrethe të ftohta në çdo kat
  if (kind !== "outdoor") s.levels.forEach((deck) => {
    const list = [], a = G.colX(lot, 0), b = G.colX(lot, lot.cols - 1), n = Math.max(2, Math.round((b - a) / 9));
    for (let k = 0; k < lot.aisles; k++) for (let i = 0; i < n; i++) list.push([a + ((i + 0.5) * (b - a)) / n, 0.032, G.aisleZ(lot, k), 5.6, 1.25]);
    for (let z = -halfD + 5; z < halfD - 1; z += 9) list.push([spineX, 0.032, z, 5, 0.8]);
    mats.push([pools(s, deck, list, 0xbcd9ff), 0.2]);
  });

  return {
    phase(P) {
      skyU.uTop.value.set(P.sky[0]); skyU.uMid.value.set(P.sky[1]); skyU.uLow.value.setHex(P.fog);
      skyU.uSun.value.fromArray(P.at); skyU.uSunColor.value.setHex(P.sunColor).multiplyScalar(P.disc);
      skyU.uStars.value = kind === "physical" ? 0 : P.stars;
      if (ground) { ground.uNight.value = P.windows; ground.uBlock.value.set(P.city[0]); ground.uRoad.value.set(P.city[1]); }
      if (city) {
        city.uNight.value = P.windows; city.uSun.value.fromArray(P.at);
        city.uWall.value.set(P.wall[0]); city.uShade.value.set(P.wall[1]);
      }
      for (const [m, k] of mats) if (m) { m.opacity = k * P.lamps; m.visible = P.lamps > 0.02; }
    },
    tick(camera, target) {
      if (!city) return;
      city.uCam.value.set(camera.position.x, camera.position.z);
      city.uAim.value.set(target.x, target.z);
    },
  };
}
