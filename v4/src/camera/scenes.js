/* 滑行以外的机位：主菜单、装备页、拍照。每个机位算出 {位置, 朝向, 视角}；和滑行镜头之间平滑过渡，隔得远就由调用方遮一下再切。
   const d = new Director(cam, T, rig); d.go('title'|'gear'|'photo'|'play', 参数); d.update(dt, st, t) 返回镜头是否由它接管 */
import * as THREE from 'three';
const sm = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (t * (t * 6 - 15) + 10); };
const PART = { jacket: [2.5, 1.10, 1.12, 0], pants: [2.3, 0.72, 0.62, 0], helmet: [1.35, 1.62, 1.52, -0.25], goggles: [1.05, 1.62, 1.55, -0.05], board: [2.5, 1.05, 0.22, 0.35] }; // 距离、机高、看点高、绕角
export class Director {
  constructor(cam, T, rig) { Object.assign(this, { cam, T, rig, mode: 'play', part: 'jacket', t: 0, k: 1, D: 1.4, from: null, photo: null, orbit: 0, dist: 3 }); this.m = new THREE.Matrix4(); this.a = new THREE.Vector3(); this.b = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0); this.s = null; }
  get scripted() { return this.mode !== 'play'; } get busy() { return this.k < 1; }
  go(mode, part) { if (part && mode === 'gear') this.part = PART[part] ? part : 'jacket'; if (mode === this.mode) return; this.from = { p: this.cam.position.clone(), q: this.cam.quaternion.clone(), f: this.cam.fov }; this.k = 0; this.D = mode === 'photo' || this.mode === 'photo' ? 0.35 : 1.5; this.mode = mode; this.t = 0; if (mode === 'gear') this.s = null; }
  /* 直接到位，不过渡 */
  cut() { this.k = 1; this.from = null; this.s = null; }
  look(dx) { this.orbit += dx * 0.005; }
  _aim(x, y, z, tx, ty, tz, fov, shift = 0) { const c = this.cam, g = this.T.height(x, z) + 0.35; c.position.set(x, Math.max(y, g), z); this.a.set(tx, ty, tz); c.up.copy(this.up); c.lookAt(this.a); c.fov = fov; if (shift) c.rotateY(Math.atan(Math.tan(fov * Math.PI / 360) * c.aspect * shift)); }
  _title(dt, st) { // 人站在坡口，镜头从侧后方极慢地绕，山谷在前面
    const p = st.pos, t = this.t, h = st.heading, T = this.T, a = h + Math.PI + 0.62 + 0.30 * Math.sin(t * 0.045), d = 4.3 + 0.7 * Math.sin(t * 0.031 + 1), x = p.x + Math.sin(a) * d, z = p.z - Math.cos(a) * d, y = Math.max(T.height(x, z) + 0.85, p.y + 0.75) + 0.25 * Math.sin(t * 0.037); this._aim(x, y, z, p.x, p.y + 1.28 + 0.06 * Math.sin(t * 0.05), p.z, 40, this.cam.aspect > 1.2 ? 0.36 : 0);
  }
  _gear(dt, st) { const P = PART[this.part], w = 1 - Math.exp(-dt * 4), s = (this.s ||= [...P]); for (let i = 0; i < 4; i++) s[i] += (P[i] - s[i]) * w; const p = st.pos, side = st.switchStance ? -1 : 1, a = st.heading + side * (0.62 + s[3]) + this.orbit + 0.05 * Math.sin(this.t * 0.4), wide = this.cam.aspect > 1.2, d = s[0] * (wide ? 1 : 1.5), x = p.x + Math.sin(a) * d, z = p.z - Math.cos(a) * d; this._aim(x, p.y + s[1], z, p.x, p.y + s[2], p.z, 38, wide ? 0.42 : 0); }
  _photo() { const o = this.photo; if (!o) return; const c = this.cam; c.position.set(o.x, o.y, o.z); c.rotation.set(o.pitch, -o.yaw, -(o.roll || 0), 'YXZ'); c.fov = o.fov; }
  pose() { const c = this.cam, e = new THREE.Euler().setFromQuaternion(c.quaternion, 'YXZ'); return { x: c.position.x, y: c.position.y, z: c.position.z, yaw: -e.y, pitch: e.x, fov: c.fov }; }
  update(dt, st, t) {
    this.t += dt; const c = this.cam; if (this.mode === 'title') this._title(dt, st); else if (this.mode === 'gear') this._gear(dt, st); else if (this.mode === 'photo') this._photo(); if (this.scripted) c.near = 0.1;
    if (this.k < 1 && this.from) { this.k = Math.min(1, this.k + dt / this.D); const f = sm(this.k), F = this.from, q = st.pos, l = (F.r ||= { x: q.x, y: q.y, z: q.z }); /* 起点跟着人一起走：滑着回来时镜头不会落在后面 */ F.p.x += q.x - l.x; F.p.y += q.y - l.y; F.p.z += q.z - l.z; l.x = q.x; l.y = q.y; l.z = q.z; if (this.scripted || this.k < 1) { c.position.lerpVectors(F.p, c.position, f); const g = this.T.height(c.position.x, c.position.z) + 0.4; if (c.position.y < g) c.position.y = g; c.quaternion.slerpQuaternions(F.q, c.quaternion.clone(), f); c.fov = F.f + (c.fov - F.f) * f; } }
    c.updateProjectionMatrix(); c.updateMatrixWorld(); return this.scripted;
  }
}
