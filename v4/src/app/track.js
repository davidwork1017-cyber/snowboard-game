/* 滑行状态 → 板痕和雪粉（src/fx/ride.js），并补上板底本身压出的凹槽、身体着雪的坑和脚印。 */
import * as THREE from 'three';
import { RideFx } from '../fx/ride.js';
import { G } from '../render/common.js';
export class Tracks {
  constructor(T, deform, spray) { Object.assign(this, { T, deform, spray }); this.fx = new RideFx({ terrain: T, deform, spray }); this.reset(); this.sun = 1; this.st = 0; this.to = 1; const u = spray.mesh.material.uniforms; this.u = { g: new THREE.Vector3(), s: new THREE.Vector3() }; u.uGround = { value: this.u.g }; u.uSunCol = { value: this.u.s }; }
  /* 传送、倒带：断开板痕，清掉还飘在空中的雪 */
  reset() { this.fx.reset(); this.spray.clear(); this.last = null; this.bc = null; }
  event(e) {
    if (e.type !== 'crash') { this.fx.event(e); return; }
    /* 摔倒：雪扬多高看雪有多松、摔得多快。压雪道上只是一蓬，盖不住人；后面每一下由 body 按真实撞击点来 */
    const st = this.st1, p = st && st.pos; if (!p) return; const sf = this.T.surface(p.x, p.z, (this.bs ||= {})), pw = Math.min(1, (sf.depth || 0) / 0.22) * (sf.groomed ? 0.4 : 1) * (1 - (sf.ice || 0)), v = st.vel; this.spray.burst(p.x, this.T.height(p.x, p.z), p.z, { power: (0.10 + 0.42 * pw) * Math.min(1.2, 0.3 + (st.speed || 0) / 16), pw, vx: v.x * 0.7, vz: v.z * 0.7, r: 0.5 }); if ((sf.ice || 0) < 0.5) this.deform.pit(p.x, p.z, 0.55, 0.03 + 0.2 * pw, 0.02 + 0.04 * pw);
  }
  update(st, dt) {
    const T = this.T, p = st.pos, air = st.mode === 'air' || st.mode === 'lift' || st.mode === 'hike'; this.st1 = st; if (st.mode === 'crash') { this.deform.lift(1); this.fx.last = null; } else if (st.mode !== 'hike') this.fx.update(dt, st); /* 徒步的脚印用真实脚的位置，见 steps */
    if (air || st.mode === 'crash' || st.mode === 'getup') { this.last = null; return; }
    const l = this.last; if (l && Math.hypot(p.x - l.x, p.z - l.z) < 0.05 && Math.abs(st.heading - l.h) < 0.03) return; this.last = { x: p.x, z: p.z, h: st.heading };
    const d = Math.max(0, T.height(p.x, p.z) - p.y) + 0.008, a = Math.min(0.34, d);
    /* 板横着走时，两帧之间要补盖，不然板头板尾会留下一排齿 */
    const g = l ? Math.hypot(p.x - l.x, p.z - l.z) : 0, dh = l ? Math.atan2(Math.sin(st.heading - l.h), Math.cos(st.heading - l.h)) : 0, sl = Math.abs(Math.sin(st.slip || 0)), n = l && g < 3 ? Math.max(1, Math.min(12, Math.ceil(g * Math.min(1, sl * 4 + Math.abs(dh) * 6) / 0.035))) : 1;
    for (let i = 1; i <= n; i++) { const k = i / n, x = l ? l.x + (p.x - l.x) * k : p.x, z = l ? l.z + (p.z - l.z) * k : p.z, h = l ? l.h + dh * k : st.heading, ex = Math.sin(h) * 0.62, ez = -Math.cos(h) * 0.62; this.deform.stamp({ x0: x - ex, z0: z - ez, x1: x + ex, z1: z + ez, half: 0.155, depth: a, rim: 0, side: 0 }); }
  }
  /* 身体着雪：撞到的地方压出坑、炸起雪团，贴着滑的部位拖一道浅沟。R 是人物对象，impacts / contacts 见 src/rider/README.md。
     返回头部这一帧撞得多重（0..1），给雪镜用。没有这两个字段时什么也不做 */
  body(R) {
    const D = this.deform, T = this.T, sf = (this.bs ||= {}), old = this.bc || {}, now = {}; let head = 0; if (!R || !R.impacts) return 0;
    for (const h of R.impacts) {
      T.surface(h.x, h.z, sf); if (sf.type === 'rock' || sf.type === 'wood') continue; const hard = Math.max(sf.ice || 0, sf.type === 'lake' ? 1 : 0), soft = Math.min(0.5, sf.depth || 0), k = Math.min(1, h.impulse / 90), v = Math.hypot(h.vx, h.vz), d = (0.02 + 0.45 * soft) * (0.35 + 0.65 * k) * (1 - 0.9 * hard), L = Math.min(0.7, 0.12 + 0.02 * v), a = Math.atan2(h.vx, h.vz), ux = Math.sin(a) * L, uz = Math.cos(a) * L; if (h.part === 'head') head = Math.max(head, 0.35 + 0.65 * k); else if (h.part === 'shoulder' || h.part === 'hand') head = Math.max(head, 0.25 * k);
      if (d > 0.004) for (let i = -1; i <= 1; i += L > 0.3 ? 1 : 2) { const w = 1 - 0.35 * Math.abs(i); D.pit(h.x + ux * i * 0.6, h.z + uz * i * 0.6, h.r * (1.1 + 0.5 * k) * w, d * w, d * 0.35); }
      const n = Math.round((8 + 46 * k) * (1 - 0.6 * hard) * (0.45 + 0.55 * Math.min(1, soft * 5))), out = 0.6 + 0.10 * h.speed; for (let i = 0; i < 3; i++) { const b = a + (i - 1) * 1.1; this.spray.emit({ x: h.x + Math.sin(b) * h.r, y: h.y + 0.04, z: h.z + Math.cos(b) * h.r, vx: h.vx * 0.45 + Math.sin(b) * out, vy: 0.8 + h.speed * 0.45, vz: h.vz * 0.45 + Math.cos(b) * out, n: Math.ceil(n / 3), spread: 1.2 + h.speed * 0.4, puff: 0.05 + 0.25 * Math.min(1, soft * 4), w: h.r * 2.4, size: 0.18 + 0.15 * k }); }
    }
    for (const c of R.contacts || []) { const k = c.part + (c.side || ''), o = old[k]; now[k] = { x: c.x, z: c.z }; if (!o) continue; const g = Math.hypot(c.x - o.x, c.z - o.z); if (g < Math.max(0.13, c.r * 0.9)) { now[k] = o; continue; } if (g > 1.5) continue; T.surface(c.x, c.z, sf); if (sf.type === 'rock' || sf.type === 'lake') continue; const d = 0.010 + 0.12 * Math.min(0.5, sf.depth || 0); for (let i = 1, m = Math.min(5, Math.ceil(g / 0.2)); i <= m; i++) { const q = i / m, j = 0.75 + 0.5 * this.spray.R(); D.pit(o.x + (c.x - o.x) * q, o.z + (c.z - o.z) * q, c.r * 1.05 * j, d * j, d * 0.3); } if (c.part === 'head') head = Math.max(head, Math.min(0.6, g * 6)); }
    this.bc = now; return head;
  }
  /* 徒步：鞋底压到雪面时留一个脚印。feet = [[脚踝, 脚尖], …]，世界坐标 */
  steps(feet) {
    const T = this.T; feet.forEach(([a, b], i) => { const h = T.height(a.x, a.z), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l, k = 'st' + i, o = this[k]; if ((a.y - h) * T.normal(a.x, a.z, {}).y > 0.145) { this[k] = null; return; } if (o && Math.hypot(a.x - o.x, a.z - o.z) < 0.22) return; this[k] = { x: a.x, z: a.z }; const s = T.surface(a.x, a.z), d = s.type === 'rock' ? 0 : Math.min(0.2, 0.012 + (s.groomed ? 0.01 : 0.6 * (s.depth || 0))) * (1 - 0.9 * (s.ice || 0)); if (d < 0.004) return;
      this.deform.stamp({ x0: a.x - dx * 0.05, z0: a.z - dz * 0.05, x1: a.x + dx * 0.17, z1: a.z + dz * 0.17, half: 0.07, depth: d, rim: d * 0.22, side: 0 }); });
  }
  /* 雪粉跟着人进出山影：顺着太阳方向在高度图上找遮挡，背阴处只剩天光 */
  light(p, dt, snap) {
    const S = G.uSunDir.value, sc = G.uSunCol.value, g = G.uGround.value, el = Math.max(0, S.y), T = this.T; if (snap || (this.st -= dt) <= 0) { this.st = 0.12; let v = el > 0.005 ? 1 : 0; if (v) for (let d = 3, k = 0; k < 30; k++, d *= 1.24) { const y = p.y + 1 + S.y * d, h = T.height(p.x + S.x * d, p.z + S.z * d); if (h > y) { v = 0; break; } if (y > 1700) break; v = Math.min(v, (y - h) / (d * 0.012 + 0.3)); } this.to = Math.max(0, Math.min(1, v)); }
    this.sun = snap ? this.to : this.sun + (this.to - this.sun) * (1 - Math.exp(-dt * 7)); const k = this.sun; const q = 0.66 + 0.34 * k, nn = T.normal(p.x, p.z, {}), ns = Math.max(0.42, nn.x * S.x + nn.y * S.y + nn.z * S.z); /* 太阳很低时，飞在空中的雪粒四面受光，不能只按平地的入射角算 */ this.u.s.copy(sc).multiplyScalar(k); this.u.g.copy(g).addScaledVector(sc, 0.86 / Math.PI * (Math.max(el, ns) * k - el)); this.u.g.set(Math.max(this.u.g.x, g.x * 0.08), Math.max(this.u.g.y, g.y * 0.08), Math.max(this.u.g.z, g.z * 0.08)).multiplyScalar(q);
  }
  /* 整个人又砸了一下：身体各处的撞击点由 body 处理，这里只在松雪里再扬一点 */
  thud(st, v) { const p = st.pos, u = st.vel, pw = Math.min(1, (this.T.surface(p.x, p.z).depth || 0) / 0.22); if (pw > 0.3) this.spray.burst(p.x, this.T.height(p.x, p.z), p.z, { power: Math.min(0.35, v / 24) * pw, pw, vx: u.x * 0.7, vz: u.z * 0.7, r: 0.4 }); }
}
