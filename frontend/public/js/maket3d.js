/* ============================================================
   Parking 1 si MAKETË e vërtetë: tavolina, Arduino Uno, breadboard-i, telat
   e sensorëve HC-SR04 (6 vende + hyrja + dalja) dhe rrezet e tyre.

   E rëndësishme: rrezet dhe drita e Arduino-s ndizen VETËM kur vjen sinjal i
   vërtetë nga pajisja. Pa Arduino gjithçka rri e fikur — asgjë s'simulohet.

     const m = buildMaket(s)     m.update(states)
   ============================================================ */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const TOP = -0.55;                        // sipërfaqja e tavolinës

function woodTexture(low) {
  const N = low ? 512 : 1024, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d");
  g.fillStyle = "#7d5a3c"; g.fillRect(0, 0, N, N);
  let seed = 4711;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const planks = 6, h = N / planks;
  for (let p = 0; p < planks; p++) {
    g.fillStyle = `rgba(${rnd() > 0.5 ? "255,214,160" : "40,20,8"},${0.05 + rnd() * 0.1})`;
    g.fillRect(0, p * h, N, h);
    for (let i = 0; i < 46; i++) {          // damarët e drurit
      const y = p * h + rnd() * h, a = 1 + rnd() * 4;
      g.strokeStyle = `rgba(${rnd() > 0.4 ? "48,26,12" : "196,150,104"},${0.06 + rnd() * 0.16})`;
      g.lineWidth = 0.6 + rnd() * 1.8;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= N; x += N / 8) g.lineTo(x, y + Math.sin(x * 0.012 + p + i) * a);
      g.stroke();
    }
    g.fillStyle = "rgba(20,10,4,.55)"; g.fillRect(0, p * h, N, 2.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildMaket(s) {
  const { halfW: W, halfD: D, spineX, entryZ } = s.dims, root = s.scene, own = s.own;
  const std = (color, o = {}) => own(new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o }));
  const add = (geo, mat, x, y, z, cast = false) => {
    const m = new THREE.Mesh(own(geo), mat);
    m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true;
    root.add(m);
    return m;
  };
  const box = (w, h, d, mat, x, y, z, cast) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, cast);

  /* ---------- Tavolina ---------- */
  const wood = own(new THREE.MeshStandardMaterial({ map: own(woodTexture(s.low)), roughness: 0.55 }));
  box(58, 1.3, 50, wood, 5, TOP - 0.67, 4, true);
  box(W * 2 + 1.3, 0.34, D * 2 + 1.3, std(0x1b222b, { roughness: 0.4 }), 0, TOP + 0.17, 0, true);   // baza e maketës
  add(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), s.siteMats.yard, 0, -22, 0);

  // Llamba e tavolinës: dritë e ngrohtë mbi elektronikën
  const desk = new THREE.PointLight(0xffdfb0, 620, 70);
  desk.position.set(20, 15, 12);
  desk.userData.power = 620;
  root.add(desk); s.lamps.push(desk);

  /* ---------- Arduino Uno ---------- */
  const ux = 17.8, uz = 5.2, black = std(0x14171b, { roughness: 0.45 }), metal = std(0xc3cad1, { metalness: 0.85, roughness: 0.28 });
  const pcb = std(0x00797f, { roughness: 0.42 });
  box(6.2, 0.22, 8, pcb, ux, TOP + 0.42, uz, true);
  box(1.5, 1.15, 2.1, metal, ux - 1.5, TOP + 1.05, uz + 3.5, true);              // USB-B
  box(1.2, 1.1, 2.0, black, ux + 1.9, TOP + 1.05, uz + 3.4, true);               // rryma
  box(0.62, 0.95, 5.0, black, ux - 2.65, TOP + 1.0, uz - 0.8, true);             // pinet D0–D13
  box(0.62, 0.95, 3.8, black, ux + 2.65, TOP + 1.0, uz - 1.5, true);             // A0–A5, 5V, GND
  box(0.95, 0.42, 3.9, black, ux + 1.1, TOP + 0.75, uz - 1.6, true);             // ATmega328P
  box(0.9, 0.24, 0.9, black, ux - 0.9, TOP + 0.62, uz + 1.2);
  add(new THREE.CylinderGeometry(0.34, 0.34, 0.5, 16), metal, ux + 0.2, TOP + 0.75, uz + 2.2);
  s.sign(root, 2.6, 1.3, 256, 128, (c, w, h) => {
    c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle";
    c.font = "bold 44px Arial"; c.fillText("ARDUINO", w / 2, h * 0.36);
    c.font = "bold 52px Arial"; c.fillText("UNO", w / 2, h * 0.76);
  }, ux - 0.9, TOP + 0.545, uz - 0.7, { flat: true, transparent: true });
  const power = own(new THREE.MeshBasicMaterial({ color: 0x26352c, toneMapped: false }));
  add(new THREE.BoxGeometry(0.42, 0.2, 0.24), power, ux + 1.2, TOP + 0.62, uz + 1.6);

  /* ---------- Breadboard-i ---------- */
  const bx = 17.8, bz = -6.6;
  const holes = own((() => {
    const c = document.createElement("canvas"); c.width = 128; c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#e9e9e4"; g.fillRect(0, 0, 128, 512);
    g.fillStyle = "#c9372c"; g.fillRect(6, 8, 2, 496); g.fillRect(104, 8, 2, 496);
    g.fillStyle = "#2f62b5"; g.fillRect(24, 8, 2, 496); g.fillRect(121, 8, 2, 496);
    g.fillStyle = "#c4c4bd"; g.fillRect(61, 0, 6, 512);
    g.fillStyle = "#3a3d40";
    for (let y = 12; y < 506; y += 8) for (const x of [12, 18, 34, 39, 44, 49, 54, 72, 77, 82, 87, 92, 110, 116]) g.fillRect(x, y, 2.4, 3);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })());
  box(4.4, 0.62, 11.6, std(0xe4e4df), bx, TOP + 0.32, bz, true);
  add(new THREE.PlaneGeometry(4.3, 11.5).rotateX(-Math.PI / 2), own(new THREE.MeshStandardMaterial({ map: holes, roughness: 0.7 })), bx, TOP + 0.64, bz);

  /* ---------- Sensorët e hyrjes dhe të daljes ---------- */
  for (const z of [entryZ + 3.2, -D + 3.6]) {
    box(0.18, 0.55, 1.05, s.mat.sensor, spineX + 3.75, 0.62, z, true);
    box(0.14, 0.5, 0.3, black, spineX + 3.75, 0.2, z);
    for (const dz of [-0.26, 0.26]) add(new THREE.CylinderGeometry(0.17, 0.17, 0.16, 14).rotateZ(Math.PI / 2), metal, spineX + 3.6, 0.64, z + dz);
  }

  /* ---------- Telat ---------- */
  const wires = [], paint = new THREE.Color();
  const wire = (pts, color) => {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, "catmullrom", 0.35), s.low ? 26 : 48, 0.075, s.low ? 4 : 6);
    paint.set(color);
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([paint.r, paint.g, paint.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    wires.push(g);
  };
  const COL = ["#d8392f", "#e8b92e", "#2f8f4e", "#2d6fd0"];
  const y = TOP + 0.12;
  let i = 0;
  for (const sp of s.spots.values()) {
    const back = sp.pos.side < 0, x = sp.pos.x, z = sp.pos.z + sp.pos.side * 2.9;
    COL.slice(0, s.low ? 2 : 4).forEach((color, k) => {
      const o = (k - 1.5) * 0.17, lane = i * 0.42 + k * 0.17;
      if (back) wire([[x + o, 0.5, z], [x + o, 2.6, -D + 0.45], [x + o, 4.15, -D - 0.05], [x + o + 0.2, 2.4, -D - 0.6], [x + o + 0.7, y, -D - 1.7 - lane * 0.5],
        [W + 1.6, y, -D - 1.4 - lane * 0.45], [bx - 2.6, y + 0.3, bz - 4.6 + lane], [bx - 1.3, TOP + 0.66, bz - 4.4 + lane]], color);
      else wire([[x + o, 0.5, z], [x + o, 1.0, D - 0.2], [x + o, 0.86, D + 0.3], [x + o + 0.3, y + 0.2, D + 0.9], [x + o + 1.4, y, D + 1.6 + lane * 0.4],
        [W + 2.4, y, D + 0.6 + lane * 0.3], [ux - 4, y + 0.4, uz + 1 - lane * 0.8], [ux - 2.65, TOP + 1.4, uz + 1.2 - lane * 0.8]], color);
    });
    i++;
  }
  // Uno ↔ breadboard (5V, GND, sinjalet) dhe kablloja USB drejt kompjuterit
  ["#d8392f", "#15181c", "#e8b92e", "#2f8f4e", "#e07a2c", "#7c4bb5"].slice(0, s.low ? 3 : 6).forEach((color, k) =>
    wire([[ux + 2.65, TOP + 1.4, uz - 3.2 + k * 0.42], [ux + 3.4 - k * 0.3, TOP + 2.7, uz - 5.2], [bx + 1.7 - k * 0.45, TOP + 1.9, bz + 5.6], [bx + 1.5 - k * 0.5, TOP + 0.66, bz + 4.2 - k * 0.3]], color));
  const merged = own(mergeGeometries(wires, false));
  wires.forEach((g) => g.dispose());
  const cables = new THREE.Mesh(merged, own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 })));
  cables.castShadow = true;
  root.add(cables);
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[ux - 1.5, TOP + 1.05, uz + 4.4], [ux - 1.6, TOP + 0.7, uz + 7], [ux + 1, y + 0.1, uz + 11], [ux + 7, y + 0.1, uz + 14], [ux + 17, y + 0.1, uz + 14.5]].map((p) => new THREE.Vector3(...p))), 40, 0.2, 8), black, 0, 0, 0, true);

  /* ---------- Rrezet e sensorëve ---------- */
  const time = { value: 0 };
  const fan = own(new THREE.CircleGeometry(1, 24, -0.3, 0.6).rotateX(-Math.PI / 2).rotateY(Math.PI / 2));   // hapet drejt −z
  const beams = new Map();
  for (const sp of s.spots.values()) {
    const mat = own(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uTime: time, uColor: { value: new THREE.Color() } },
      vertexShader: "varying float vR; void main() { vR = length(position.xz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform float uTime; uniform vec3 uColor; varying float vR;
        void main() { float w = fract(vR * 3.0 - uTime * 1.4); float arc = smoothstep(0.0, 0.2, w) * (1.0 - smoothstep(0.2, 0.55, w));
          gl_FragColor = vec4(uColor, (0.16 + 0.6 * arc) * (1.0 - vR * 0.85)); 
          #include <colorspace_fragment>
        }`,
    }));
    const m = new THREE.Mesh(fan, mat);
    m.position.set(sp.pos.x, 0.42, sp.pos.z + sp.pos.side * 2.6);
    m.rotation.y = sp.pos.side < 0 ? Math.PI : 0;
    m.visible = false; m.renderOrder = 3;
    root.add(m);
    beams.set(sp.key, m);
  }
  const tick = (dt) => { time.value += dt; };

  let live = null;
  return {
    update(spots, colors) {
      let any = false;
      for (const sp of spots.values()) {
        const on = sp.state.status !== "unknown", m = beams.get(sp.key);
        any = any || on;
        m.visible = on;
        m.material.uniforms.uColor.value.setHex(colors(sp));
        m.scale.setScalar(sp.state.status === "occupied" ? 1.5 : 4.4);        // vetura e ndal rrezen
      }
      if (any === live) return;
      live = any;
      power.color.setHex(live ? 0x39ff88 : 0x26352c);
      if (live) s.tickers.add(tick); else s.tickers.delete(tick);
    },
  };
}
