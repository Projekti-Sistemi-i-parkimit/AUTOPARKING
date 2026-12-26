/* ============================================================
   Vendet "inteligjente": sipërfaqja me ngjyrën e gjendjes, shtylla LED në
   fund të çdo vendi dhe hija e butë nën veturë. Të gjitha të instancuara.

   Gjendja dallohet me NGJYRË dhe me FORMË (edhe për ata që s'i dallojnë
   ngjyrat):  i lirë = i mbushur · i zënë = vetëm kornizë · rezervuar = vija
   të pjerrëta · vetura ime = kornizë e dyfishtë · pa sinjal = vijë e ndërprerë.
   Kur ndryshon gjendja, ngjyra e re përhapet si valë nga mesi i vendit.
   ============================================================ */
import * as THREE from "three";
import { radialTexture } from "./city3d.js";

const G = window.ParkGeo;
const KIND = { free: 0, occupied: 1, reserved: 2, unknown: 3, mine: 4 };
export const WAVE = 1.15;                 // sa zgjat vala (s)

const uniforms = { uTime: { value: 0 }, uDay: { value: 0 } };
export const bayUniforms = uniforms;
let shared = null;
function material() {
  return (shared = shared || new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms,
    vertexShader: `attribute vec3 aTo; attribute vec3 aFrom; attribute vec2 aState;
      varying vec2 vP; varying vec3 vTo; varying vec3 vFrom; varying vec2 vState;
      void main() { vP = position.xz; vTo = aTo; vFrom = aFrom; vState = aState;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime, uDay; varying vec2 vP; varying vec3 vTo; varying vec3 vFrom; varying vec2 vState;
      float line(float d, float a, float b, float px) { return smoothstep(a - px, a, d) * (1.0 - smoothstep(b, b + px, d)); }
      void main() {
        vec2 q = abs(vP) - vec2(${(G.SPOT_W / 2 - 0.32).toFixed(3)}, ${(G.SPOT_D / 2 - 0.32).toFixed(3)});
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.26;      // < 0 brenda vendit
        float px = fwidth(d) + 0.002, k = clamp((uTime - vState.y) / ${WAVE.toFixed(2)}, 0.0, 1.0);
        int kind = int(vState.x + 0.5);
        float edge = line(d, -0.15, 0.0, px), glow = exp(min(d, 0.0) * 1.5), inside = 1.0 - smoothstep(0.0, px, d);
        float fill = 0.0;
        if (kind == 0) fill = 0.20 + 0.36 * glow;
        else if (kind == 1) fill = 0.10 + 0.42 * glow;
        else if (kind == 2) {
          float s = fract((vP.x + vP.y) * 0.62), w = fwidth((vP.x + vP.y) * 0.62);
          fill = 0.16 + 0.24 * glow + 0.42 * (smoothstep(0.0, w, s) * (1.0 - smoothstep(0.42, 0.42 + w, s)));
        } else if (kind == 3) { fill = 0.12 + 0.1 * glow; edge *= step(0.45, fract((abs(vP.x) + abs(vP.y)) * 1.1)) * 0.8; }
        else { fill = 0.34 + 0.34 * glow; edge = max(edge, line(d, -0.48, -0.36, px)); }
        float r = length(vP), R = k * 4.4;
        vec3 c = mix(vTo, vFrom, k < 1.0 ? smoothstep(R - 0.35, R, r) : 0.0);
        float ring = k < 1.0 ? exp(-pow((r - R) * 2.4, 2.0)) * (1.0 - k) : 0.0;
        float a = max(edge * 0.95, fill * mix(0.78, 1.0, uDay)) * inside;
        c = mix(c, vec3(1.0), 0.18 * edge) + ring * 0.9;
        gl_FragColor = vec4(c, clamp(a + ring * inside, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
  }));
}

export class Bays {
  constructor(s, layer, count) {
    this.s = s;
    const geo = s.own(new THREE.PlaneGeometry(G.SPOT_W, G.SPOT_D).rotateX(-Math.PI / 2));
    const attr = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * n), n); geo.setAttribute(name, a); return a; };
    this.to = attr("aTo", 3); this.from = attr("aFrom", 3); this.state = attr("aState", 2);
    for (let i = 0; i < count; i++) this.state.setXY(i, KIND.unknown, -99);
    this.mesh = s.own(new THREE.InstancedMesh(geo, material(), count));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    layer.group.add(this.mesh);

    // Hija e butë nën veturë: e bën veturën të "ulet" në dysheme
    this.contact = s.own(new THREE.InstancedMesh(s.own(new THREE.PlaneGeometry(3.3, 6.1).rotateX(-Math.PI / 2)),
      s.own(new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false })), count));
    this.contact.frustumCulled = false; this.contact.renderOrder = 1.5; this.contact.count = 0;
    layer.cars.add(this.contact);

    if (s.lot.kind === "physical") return;            // maketa i ka sensorët e vet (maket3d.js)
    const posts = s.own(new THREE.InstancedMesh(s.own(new THREE.CylinderGeometry(0.045, 0.06, 1.55, 6).translate(0, 0.775, 0)), s.mat.steel, count));
    this.caps = s.own(new THREE.InstancedMesh(s.own(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10).translate(0, 1.62, 0)),
      s.own(new THREE.MeshBasicMaterial({ toneMapped: false })), count));
    this.caps.setColorAt(0, new THREE.Color(1, 1, 1));
    const halo = s.own(new THREE.BufferGeometry());
    this.haloPos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.haloCol = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    halo.setAttribute("position", this.haloPos); halo.setAttribute("color", this.haloCol);
    this.halo = new THREE.Points(halo, s.own(new THREE.PointsMaterial({ size: 1.5, map: radialTexture(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false })));
    this.halo.frustumCulled = false; this.halo.renderOrder = 4;
    this.posts = posts;
    for (const m of [posts, this.caps]) m.frustumCulled = false;
    layer.group.add(posts, this.caps, this.halo);
  }

  place(i, pos) {
    const m = new THREE.Matrix4().makeTranslation(pos.x, 0.045, pos.z);
    this.mesh.setMatrixAt(i, m);
    if (!this.caps) return;
    const z = pos.z + pos.side * 2.76;
    m.makeTranslation(pos.x, 0, z);
    this.posts.setMatrixAt(i, m); this.caps.setMatrixAt(i, m);
    this.haloPos.setXYZ(i, pos.x, 1.62, z);
  }

  // Ngjyra dhe forma e re; `wave` = me valë (vetëm kur ndryshon vërtet gjendja)
  paint(i, kind, color, wave) {
    this.from.setXYZ(i, this.to.getX(i), this.to.getY(i), this.to.getZ(i));
    this.to.setXYZ(i, color.r, color.g, color.b);
    this.state.setXY(i, KIND[kind] ?? 3, wave ? uniforms.uTime.value : -99);
    if (this.caps) { this.caps.setColorAt(i, color); this.haloCol.setXYZ(i, color.r, color.g, color.b); }
  }

  flush() {
    for (const a of [this.to, this.from, this.state]) a.needsUpdate = true;
    if (this.caps) { this.caps.instanceColor.needsUpdate = true; this.haloCol.needsUpdate = true; }
  }
}
