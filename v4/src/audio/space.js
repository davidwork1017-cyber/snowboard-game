/* 从地形接口量出周围的空间：树有多密、两侧有没有高墙、是不是在山脊上。给混响、风和擦树声用。
   每秒两次，每次约 40 个高度采样；没有 terrain 就不用。 */
import { clamp, smooth, wrapPi } from './dsp/core.js';
export class SpaceProbe {
  constructor() { this.t = 0; this.o = { trees: 0, wall: 0, wallL: 30, wallR: 30, high: 0 }; this.near = new Map(); this.nt = 0; }
  update(dt, T, pos, vel, yaw, speed, onBrush) {
    this.t -= dt; this.nt -= dt; const o = this.o; if (!T || !T.height) return o;
    if (this.t <= 0) {
      this.t = 0.5; try {
        const D = [9, 18, 32, 55]; let hit = 0, dl = 0, dr = 0, up = 0; const y0 = T.height(pos.x, pos.z);
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, sx = Math.sin(a), sz = -Math.cos(a); let best = 0, bd = 0; for (const d of D) { const r = Math.atan2(T.height(pos.x + sx * d, pos.z + sz * d) - y0 - 1.6, d); if (r > best) { best = r; bd = d; } } const w = smooth(0.45, 1.0, best); hit += w; const side = Math.sin(wrapPi(a - yaw)); if (w > 0.2) { if (side < -0.3) dl = dl ? Math.min(dl, bd) : bd; if (side > 0.3) dr = dr ? Math.min(dr, bd) : bd; } up += T.height(pos.x + sx * 130, pos.z + sz * 130) - y0; }
        o.wall = clamp(hit / 3.4) * (dl && dr ? 1 : 0.55); o.wallL = dl || dr * 1.6 || 40; o.wallR = dr || dl * 1.6 || 40; o.high = smooth(12, -30, up / 8 + 8);
        if (T.collidersNear) { const L = T.collidersNear(pos.x, pos.z, 16) || []; let n = 0; for (const c of L) if (c.kind === 'tree') n++; o.trees = clamp(n / 16); }
      } catch { /* 该处数据还没加载：沿用上次的结果 */ }
    }
    if (this.nt <= 0 && speed > 6 && o.trees > 0.05 && T.collidersNear) { // 贴着树滑过去：枝叶擦过的一声，在树那一侧
      this.nt = 0.06; try { for (const c of T.collidersNear(pos.x, pos.z, 2.6) || []) { if (c.kind !== 'tree') continue; const k = c.x.toFixed(1) + ',' + c.z.toFixed(1), dx = c.x - pos.x, dz = c.z - pos.z, d = Math.hypot(dx, dz) - c.r; if (d < 2.1 && !this.near.has(k) && dx * vel.x + dz * vel.z < 1.2 * speed) { this.near.set(k, 1); if (this.near.size > 40) this.near.delete(this.near.keys().next().value); onBrush({ type: 'brush', v: speed * smooth(2.3, 0.6, d), az: wrapPi(Math.atan2(dx, -dz) - yaw) }); } } } catch { /* 同上 */ }
    }
    return o;
  }
}
