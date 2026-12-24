/* 半管里的贴地。平地上雪粒把起点附近当成一块斜平面就够了；管壁是弧面、近沿口接近竖直，按平面算会把雪抬到半空或塞进墙里。
   所以在半管里发射时就沿真的墙面推一遍，找到落点：落在缓处，用落点那块平面贴住；落在陡墙上，碰到就散掉。
   墙面高度先做成一张小表，几千粒一起发也不卡。 */
const DS = 1, DT = 0.25, TM = 14, K = 0.5;
export class PipeGround {
  constructor(T) {
    const q = T.patch && T.patch.pipe; this.on = !!q; if (!q) return; this.G = q.grid; this.s0 = -18; this.ns = Math.floor((q.len + 60) / DS) + 1; this.nt = Math.round(2 * TM / DT) + 1; this.H = new Float32Array(this.ns * this.nt); this.T = T; this.ready = false;
  }
  /* 加载时调一次；没调过就在第一次用到时做 */
  build() { if (!this.on || this.ready) return; const { G, H, T } = this; for (let j = 0; j < this.ns; j++) for (let i = 0; i < this.nt; i++) { const s = this.s0 + j * DS, t = -TM + i * DT; H[j * this.nt + i] = T.height(G.x + G.dx * s - G.dz * t, G.z + G.dz * s + G.dx * t); } this.ready = true; }
  has(x, z) { if (!this.on) return false; const G = this.G, X = x - G.x, Z = z - G.z, s = (X * G.dx + Z * G.dz - this.s0) / DS, t = (-X * G.dz + Z * G.dx + TM) / DT; return s >= 0 && t >= 0 && s < this.ns - 1 && t < this.nt - 1; }
  h(x, z) { const G = this.G, X = x - G.x, Z = z - G.z, s = Math.max(0, Math.min(this.ns - 1.001, (X * G.dx + Z * G.dz - this.s0) / DS)), t = Math.max(0, Math.min(this.nt - 1.001, (-X * G.dz + Z * G.dx + TM) / DT)), j = s | 0, i = t | 0, a = s - j, b = t - i, q = j * this.nt + i, H = this.H, n = this.nt; return (H[q] * (1 - b) + H[q + 1] * b) * (1 - a) + (H[q + n] * (1 - b) + H[q + n + 1] * b) * a; }
  /* 从 p 以 v 出发、阻力 k 的一粒。返回 null = 不在半管里，照旧；否则 { life, g, gx, gz } 换掉原来的寿命和地面 */
  land(x, y, z, vx, vy, vz, k, life) {
    if (!this.has(x, z)) return null; if (!this.ready) this.build(); const vt = -9.8 / k, o = PipeGround.out; o.life = life; o.g = -1000; o.gx = o.gz = 0;
    let X = x, Z = z; const under = (t) => { const e = (1 - Math.exp(-k * t)) / k; X = x + vx * e; Z = z + vz * e; return y + vt * t + (vy - vt) * e < this.h(X, Z); };
    for (let t = 0.07; t < life + 0.07; t += 0.07) if (under(t)) {
      let a = t - 0.07, b = t; for (let i = 0; i < 4; i++) { const m = (a + b) / 2; if (under(m)) b = m; else a = m; } under(a);
      const E = 0.2, gx = (this.h(X + E, Z) - this.h(X - E, Z)) / (2 * E), gz = (this.h(X, Z + E) - this.h(X, Z - E)) / (2 * E); if (gx * gx + gz * gz > K) o.life = Math.min(life, a); else { o.gx = gx; o.gz = gz; o.g = this.h(X, Z) - gx * (X - x) - gz * (Z - z) - y; } break;
    } return o;
  }
  /* 有多陡：0 = 不在半管里或是缓坡，1 = 陡墙 */
  steep(x, z) { if (!this.has(x, z)) return 0; if (!this.ready) this.build(); const E = 0.25, s = Math.hypot(this.h(x + E, z) - this.h(x - E, z), this.h(x, z + E) - this.h(x, z - E)) / (2 * E), f = Math.max(0, Math.min(1, (s - 0.5) / 0.6)); return f * f * (3 - 2 * f); }
  /* 陡墙上，雪沿着墙面散开、朝墙外扬，而不是朝水平方向和正上方。n 是墙面法线，w 是 0..1 的程度，缓坡为 0 */
  tilt(x, z, ox, oy, oz, up, r = {}) {
    r.ox = ox; r.oy = oy; r.oz = oz; r.ux = r.uz = 0; r.uy = up; if (!this.has(x, z)) return r; if (!this.ready) this.build(); const E = 0.25, gx = (this.h(x + E, z) - this.h(x - E, z)) / (2 * E), gz = (this.h(x, z + E) - this.h(x, z - E)) / (2 * E), s = Math.hypot(gx, gz), f = Math.max(0, Math.min(1, (s - 0.5) / 0.6)), w = f * f * (3 - 2 * f); if (w <= 0) return r;
    const l = Math.hypot(s, 1), nx = -gx / l, ny = 1 / l, nz = -gz / l, d = ox * nx + oy * ny + oz * nz; let tx = ox - nx * d, ty = oy - ny * d, tz = oz - nz * d; const a = Math.hypot(ox, oy, oz), b = Math.hypot(tx, ty, tz) || 1, m = Math.min(3, a / b); tx *= m; ty *= m; tz *= m; r.ox += (tx - ox) * w; r.oy += (ty - oy) * w; r.oz += (tz - oz) * w; r.ux = nx * up * w; r.uy = up * (1 + (ny - 1) * w); r.uz = nz * up * w; return r;
  }
}
PipeGround.out = { life: 0, g: 0, gx: 0, gz: 0 };
/* 每张地形一份 */
const M = new WeakMap(); export const pipeGround = (T) => { let p = M.get(T); if (!p) M.set(T, (p = new PipeGround(T))); return p; };
