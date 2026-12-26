/* ============================================================
   Trafiku i gjallë: kur një vend zihet ose lirohet në server, vetura e tij
   hyn vërtet nga barriera, ndjek rrugën deri te vendi dhe parkon (ose del).
   Lëvizja është vizualizim i një ngjarjeje që ndodhi — gjendja e vendit
   (ngjyra) ndryshon menjëherë, pa pritur animacionin.

     carPath(pikat)  → rrugë me kthesa të buta: { length, at(d) }
     new Traffic(s)  → s.traffic.arrive(vendi) / .depart(vendi)
   ============================================================ */
import * as THREE from "three";

const G = window.ParkGeo;
const H = G.LEVEL_H;
const MAX = 6;                    // vetura që lëvizin njëkohësisht
const SPEED = 8.5;                // m/s

// Rruga e veturës si kurbë e lëmuar. at(d) → { x, y, z, heading, pitch }
export function carPath(points, radius = 3) {
  const src = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const pts = [src[0].clone()];
  for (let i = 1; i < src.length - 1; i++) {
    const a = src[i - 1], b = src[i], c = src[i + 1], la = a.distanceTo(b), lc = b.distanceTo(c);
    if (la < 0.02 || lc < 0.02) continue;
    const r = Math.min(radius, la / 2, lc / 2);
    const from = b.clone().lerp(a, r / la), to = b.clone().lerp(c, r / lc);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, u = 1 - t;
      pts.push(new THREE.Vector3().addScaledVector(from, u * u).addScaledVector(b, 2 * u * t).addScaledVector(to, t * t));
    }
  }
  pts.push(src.at(-1).clone());
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const length = cum.at(-1), p = new THREE.Vector3(), q = new THREE.Vector3();
  const point = (d, out) => {
    d = Math.max(0, Math.min(length, d));
    let lo = 1, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < d) lo = m + 1; else hi = m; }
    const seg = cum[lo] - cum[lo - 1] || 1;
    return out.lerpVectors(pts[lo - 1], pts[lo], (d - cum[lo - 1]) / seg);
  };
  return {
    length,
    at(d) {
      point(d - 0.7, p); point(d + 0.7, q);           // drejtimi mes dy boshteve të veturës
      const dx = q.x - p.x, dz = q.z - p.z, flat = Math.hypot(dx, dz) || 1e-6;
      const heading = Math.atan2(dx, dz), pitch = -Math.atan2(q.y - p.y, flat);
      point(d, p);
      return { x: p.x, y: p.y, z: p.z, heading, pitch };
    },
  };
}

export class Traffic {
  constructor(scene) { this.s = scene; this.active = new Set(); this.gateAt = 0; }

  get enabled() { return !!this.s.fleet && !this.s.low && !document.hidden && !this.s.drive?.on && !matchMedia("(prefers-reduced-motion: reduce)").matches; }

  mesh(car) {
    const g = new THREE.Group(), model = this.s.fleet[car.model % this.s.fleet.length], M = this.s.mat;
    for (const part of ["paint", "rest", "glass"]) {
      if (!model[part]) continue;
      const m = new THREE.InstancedMesh(model[part], { paint: M.fleetPaint, rest: M.fleetRest, glass: M.fleetGlass }[part], 1);
      m.setMatrixAt(0, new THREE.Matrix4());
      if (part === "paint") m.setColorAt(0, new THREE.Color(car.paint));
      m.frustumCulled = false;
      g.add(m);
    }
    g.rotation.order = "YXZ";
    this.s.scene.add(g);
    return g;
  }

  arrive(spot) {
    if (!this.enabled || this.active.size >= MAX) return false;
    const pts = G.driveRoute(spot.key);
    pts[0] = [pts[0][0] + 1.6, 0, pts[0][2] + 9];                    // vjen nga rruga, në krahun e djathtë
    pts[pts.length - 1] = [spot.car.x, spot.pos.y, spot.car.z];
    // parkon me hundë përpara: vetura e palëvizshme merr të njëjtin drejtim
    spot.car.yaw = spot.pos.side < 0 ? Math.PI : 0;
    spot.moving = true;
    this.run(spot, carPath(pts), { onDone: () => { spot.moving = false; } });
    this.gate();
    return true;
  }

  depart(spot) {
    if (!this.enabled || this.active.size >= MAX) return false;
    const inn = G.driveRoute(spot.key), lane = inn.at(-2);
    const noseIn = Math.abs(Math.cos(spot.car.yaw) - (spot.pos.side < 0 ? -1 : 1)) < 0.5;
    const out = [lane, ...inn.slice(0, -2).reverse()];
    out[out.length - 1] = [out.at(-1)[0] - 1.6, 0, out.at(-1)[2] + 9];
    const first = carPath([[spot.car.x, spot.pos.y, spot.car.z], lane]);
    this.run(spot, first, { speed: 3, reverse: noseIn, next: carPath([lane, ...out.slice(1)]) });
    return true;
  }

  // Barriera hapet kur afrohet vetura dhe mbyllet pas saj
  gate() {
    const s = this.s;
    if (s.lot.kind === "physical") return;                            // ajo e maketës tregon gjendjen e vërtetë
    s.animateArm(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (!s.disposed && !s.drive?.on) s.animateArm(false); }, 4200);
  }

  run(spot, path, { speed = SPEED, reverse = false, next = null, onDone = null } = {}) {
    const s = this.s, car = this.mesh(spot.car);
    let d = 0, v = speed * 0.4, leg = path, back = reverse, turn = null;
    const job = { car, spot, onDone };
    const tick = (dt) => {
      const left = leg.length - d;
      const want = Math.min(speed, 1.4 + left * (next ? 2 : 0.9));    // ngadalëson para vendit
      v += (want - v) * Math.min(1, dt * 2.2);
      d += v * dt;
      if (d >= leg.length - 0.02) {
        if (!next) { this.end(job, tick); return; }
        turn = car.rotation.y; leg = next; next = null; d = 0; back = false; speed = SPEED;
        this.gateOut = true;
      }
      const p = leg.at(d);
      let h = p.heading + (back ? Math.PI : 0);
      if (turn !== null) {                                              // nga marshi mbrapsht te ecja përpara
        const k = Math.min(1, d / 5), diff = Math.atan2(Math.sin(h - turn), Math.cos(h - turn));
        h = turn + diff * k;
        if (k >= 1) turn = null;
      }
      car.position.set(p.x, p.y + 0.06, p.z);
      car.rotation.set(back ? -p.pitch : p.pitch, h, 0);
      car.visible = s.topShown < 0 || p.y <= s.topShown * H + 1.2;
      if (this.gateOut && s.lot.kind !== "physical" && p.z > s.dims.entryZ - 12 && Math.abs(p.x - s.dims.spineX) < 4) { this.gateOut = false; this.gate(); }
      s.dirty = true;
    };
    job.tick = tick;
    this.active.add(job);
    s.tickers.add(tick);
  }

  end(job, tick) {
    this.s.tickers.delete(tick);
    this.s.scene.remove(job.car);
    job.car.children.forEach((m) => m.dispose());
    this.active.delete(job);
    job.onDone?.();
    if (!this.s.disposed) { this.s.layoutCars(true); this.s.shadowDirty = true; this.s.dirty = true; }
  }

  // Vozitja/demo ose ndërrimi i parkingut: të gjitha mbarojnë menjëherë
  clear() { clearTimeout(this.timer); for (const j of [...this.active]) this.end(j, j.tick); }
}
