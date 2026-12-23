/* 把 sim.state 摊平成板痕和雪粉模块（src/fx/spray.js 的 trackFrom）要的字段，并补上板底本身压出的凹槽，板才坐在雪里而不是插在雪里。 */
import * as THREE from 'three';
import { trackFrom } from '../fx/spray.js';
import { G } from '../render/common.js';
/* 板刃带起的雪粒：更细、更多，再混进一些雪雾，免得像撒纸片 */
function finer(spray) {
  const emit = spray.emit.bind(spray); spray.emit = (o) => { const i0 = spray.i, n = Math.round(o.n * 1.7); emit({ ...o, n, puff: Math.min(0.9, (o.puff || 0) * 0.8 + 0.07) }); for (let k = 0; k < n; k++) { const i = (i0 + k) % spray.n; if (!spray.kind[i]) spray.sz[i] = spray.sz[i] * 0.42 + 0.0012; } };
}
export class Tracks {
  constructor(T, deform, spray) { Object.assign(this, { T, deform, spray }); this.f = {}; this.reset(); finer(spray); this.sun = 1; this.st = 0; this.to = 1; const u = spray.mesh.material.uniforms; this.u = { g: new THREE.Vector3(), s: new THREE.Vector3() }; u.uGround = { value: this.u.g }; u.uSunCol = { value: this.u.s }; }
  reset() { this.f = {}; this.last = null; }
  update(st, dt) {
    const f = this.f, T = this.T, p = st.pos, air = st.mode === 'air' || st.mode === 'lift' || st.mode === 'hike'; f.sim = st; f.x = p.x; f.y = p.y; f.z = p.z; f.vx = st.vel.x; f.vy = st.vel.y; f.vz = st.vel.z; f.speed = st.speed; if (!air) f.yaw = st.heading + (st.switchStance ? Math.PI : 0); f.air = air; f.mode = st.mode; f.carve = air ? 0 : Math.max(-1, Math.min(1, (st.edge || 0) / 0.75)); f.steer = f.carve; f.brake = (st.brake || 0) > 0.4; f.beta = st.slip || 0; f.slip = Math.abs(Math.sin(f.beta)) * st.speed; f.sprayRate = st.spray ? st.spray.rate : 0; f.sf = T.surface(p.x, p.z, f.sf || {});
    trackFrom(f, this.deform, this.spray, dt);
    /* 摔倒滑行：身体贴着雪刮起一路雪沫 */
    if (st.mode === 'crash' && st.speed > 2.5) { this.cr = (this.cr || 0) + Math.min(14, st.speed) * dt * 16; const n = Math.min(30, Math.floor(this.cr)); this.cr -= n; if (n) this.spray.emit({ x: p.x, y: T.height(p.x, p.z) + 0.05, z: p.z, vx: st.vel.x * 0.55, vy: 0.7 + st.speed * 0.09, vz: st.vel.z * 0.55, n, spread: 1.8 + st.speed * 0.08, puff: 0.12, w: 1.1, size: 0.16 }); }
    if (air || st.mode === 'crash' || st.mode === 'getup') { this.last = null; return; }
    const l = this.last; if (l && Math.hypot(p.x - l.x, p.z - l.z) < 0.05 && Math.abs(st.heading - l.h) < 0.03) return; this.last = { x: p.x, z: p.z, h: st.heading };
    const d = Math.max(0, T.height(p.x, p.z) - p.y) + 0.008, a = Math.min(0.34, d);
    /* 板横着走时，两帧之间要补盖，不然板头板尾会留下一排齿 */
    const g = l ? Math.hypot(p.x - l.x, p.z - l.z) : 0, dh = l ? Math.atan2(Math.sin(st.heading - l.h), Math.cos(st.heading - l.h)) : 0, sl = Math.abs(Math.sin(st.slip || 0)), n = l && g < 3 ? Math.max(1, Math.min(12, Math.ceil(g * Math.min(1, sl * 4 + Math.abs(dh) * 6) / 0.035))) : 1;
    for (let i = 1; i <= n; i++) { const k = i / n, x = l ? l.x + (p.x - l.x) * k : p.x, z = l ? l.z + (p.z - l.z) * k : p.z, h = l ? l.h + dh * k : st.heading, ex = Math.sin(h) * 0.62, ez = -Math.cos(h) * 0.62; this.deform.stamp({ x0: x - ex, z0: z - ez, x1: x + ex, z1: z + ez, half: 0.155, depth: a, rim: 0, side: 0 }); }
  }
  /* 徒步：鞋底压到雪面时留一个脚印。feet = [[脚踝, 脚尖], …]，世界坐标 */
  steps(feet) {
    const T = this.T; feet.forEach(([a, b], i) => { const h = T.height(a.x, a.z), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l, k = 'st' + i, o = this[k]; if (a.y - h > 0.145) { this[k] = null; return; } if (o && Math.hypot(a.x - o.x, a.z - o.z) < 0.22) return; this[k] = { x: a.x, z: a.z }; const s = T.surface(a.x, a.z), d = s.type === 'rock' ? 0 : Math.min(0.2, 0.012 + (s.groomed ? 0.01 : 0.6 * (s.depth || 0))) * (1 - 0.9 * (s.ice || 0)); if (d < 0.004) return;
      this.deform.stamp({ x0: a.x - dx * 0.05, z0: a.z - dz * 0.05, x1: a.x + dx * 0.17, z1: a.z + dz * 0.17, half: 0.07, depth: d, rim: d * 0.22, side: 0 }); });
  }
  /* 雪粉跟着人进出山影：顺着太阳方向在高度图上找遮挡，背阴处只剩天光 */
  light(p, dt, snap) {
    const S = G.uSunDir.value, sc = G.uSunCol.value, g = G.uGround.value, el = Math.max(0, S.y), T = this.T; if (snap || (this.st -= dt) <= 0) { this.st = 0.12; let v = el > 0.005 ? 1 : 0; if (v) for (let d = 3, k = 0; k < 30; k++, d *= 1.24) { const y = p.y + 1 + S.y * d, h = T.height(p.x + S.x * d, p.z + S.z * d); if (h > y) { v = 0; break; } if (y > 1700) break; v = Math.min(v, (y - h) / (d * 0.012 + 0.3)); } this.to = Math.max(0, Math.min(1, v)); }
    this.sun = snap ? this.to : this.sun + (this.to - this.sun) * (1 - Math.exp(-dt * 7)); const k = this.sun; const q = 0.66 + 0.34 * k, nn = T.normal(p.x, p.z, {}), ns = Math.max(0.42, nn.x * S.x + nn.y * S.y + nn.z * S.z); /* 太阳很低时，飞在空中的雪粒四面受光，不能只按平地的入射角算 */ this.u.s.copy(sc).multiplyScalar(k); this.u.g.copy(g).addScaledVector(sc, 0.86 / Math.PI * (Math.max(el, ns) * k - el)); this.u.g.set(Math.max(this.u.g.x, g.x * 0.08), Math.max(this.u.g.y, g.y * 0.08), Math.max(this.u.g.z, g.z * 0.08)).multiplyScalar(q);
  }
  /* 落地、摔倒的那一下 */
  burst(st, k, n) {
    const v = st.vel, p = st.pos, h = st.heading, m = Math.round(n / 7); /* 从板的两侧贴着雪面炸开，中间留空，看得见人 */
    for (let i = 0; i < 7; i++) { const a = h + (i / 7) * Math.PI * 2 + 0.4, x = Math.sin(a), z = -Math.cos(a), o = 0.9 + k * 0.13; this.spray.emit({ x: p.x + x * 0.55, y: p.y, z: p.z + z * 0.55, vx: v.x * 0.42 + x * o * 1.7, vy: 0.9 + k * 0.13, vz: v.z * 0.42 + z * o * 1.7, n: m, spread: 1.6 + k * 0.16, puff: 0.14, w: 0.5, size: 0.2 }); }
  }
}
