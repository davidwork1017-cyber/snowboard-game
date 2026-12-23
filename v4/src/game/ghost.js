/* 幽灵回放：每 0.2 秒记一个点，存二阶差分的变长整数。匀速直线时每个点 4 字节，5 分钟约 6 KB。
   精度 0.1 米；回放用 Catmull-Rom 插值。太长的自动抽稀，保证单条不超过上限。 */
const Q = 10, MODES = ['ride', 'air', 'crash', 'hike'], MAXN = 2400, TAU = Math.PI * 2;
const zz = (n) => (n < 0 ? -2 * n - 1 : 2 * n), uz = (n) => (n & 1 ? -((n + 1) >> 1) : n >> 1);
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 3) { const n = (u[i] << 16) | ((u[i + 1] || 0) << 8) | (u[i + 2] || 0); s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < u.length ? B64[(n >> 6) & 63] : '') + (i + 2 < u.length ? B64[n & 63] : ''); } return s; }
export function unb64(s) { const o = new Uint8Array(Math.floor(s.length * 3 / 4)); let a = 0, n = 0, k = 0; for (const c of s) { const v = B64.indexOf(c); if (v < 0) throw new Error('回放数据有误'); a = (a << 6) | v; n += 6; if (n >= 8) { n -= 8; o[k++] = (a >> n) & 255; a &= (1 << n) - 1; } } return o; }

export class GhostRecorder {
  constructor() { this.dt = 0.2; this.p = []; this.t = 0; }
  step(dt, st) { if (!this.p.length) this._add(st); this.t += dt; while (this.t >= this.dt * this.p.length - 1e-9) { this._add(st); if (this.p.length > MAXN) { this.p = this.p.filter((_, i) => i % 2 === 0); this.dt *= 2; } } }
  _add(st) { const m = st.mode === 'air' ? 1 : st.mode === 'crash' || st.mode === 'getup' ? 2 : st.mode === 'hike' ? 3 : 0; this.p.push([Math.round(st.pos.x * Q), Math.round(st.pos.y * Q), Math.round(st.pos.z * Q), (Math.round((((st.heading % TAU) + TAU) % TAU) / TAU * 64) & 63) | (m << 6)]); }
  encode() {
    const o = [1, Math.round(this.dt * 20)], put = (n) => { while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); }; put(this.p.length); const a = [0, 0, 0], v = [0, 0, 0];
    for (const p of this.p) { for (let k = 0; k < 3; k++) { const d = p[k] - a[k]; put(zz(d - v[k])); v[k] = d; a[k] = p[k]; } if (p === this.p[0]) v.fill(0); o.push(p[3]); } return b64(Uint8Array.from(o));
  }
}
export class Ghost {
  constructor(txt) {
    const u = unb64(txt); if (u[0] !== 1) throw new Error('回放版本不对'); let i = 2; const get = () => { let n = 0, m = 1; for (;;) { const b = u[i++]; if (b === undefined) throw new Error('回放数据不完整'); n += (b & 127) * m; if (b < 128) return n; m *= 128; } };
    this.dt = u[1] / 20; const n = (this.n = get()); if (!(n > 0 && n <= MAXN + 2) || !(this.dt > 0)) throw new Error('回放数据有误'); this.p = new Float32Array(n * 3); this.y = new Float32Array(n); this.m = new Uint8Array(n); const a = [0, 0, 0], v = [0, 0, 0];
    for (let j = 0; j < n; j++) { for (let k = 0; k < 3; k++) { v[k] += uz(get()); a[k] += v[k]; this.p[j * 3 + k] = a[k] / Q; } if (!j) v.fill(0); const b = u[i++]; if (b === undefined) throw new Error('回放数据不完整'); this.y[j] = (b & 63) / 64 * TAU; this.m[j] = b >> 6; } this.time = (n - 1) * this.dt;
  }
  /* t 秒时的位置：out {x,y,z,yaw,mode,done} */
  at(t, out = {}) {
    const f = Math.max(0, Math.min(this.n - 1, t / this.dt)), i = Math.min(this.n - 2, Math.floor(f)), u = f - i, P = this.p, g = (j, k) => P[Math.max(0, Math.min(this.n - 1, j)) * 3 + k]; if (this.n < 2) { out.x = P[0]; out.y = P[1]; out.z = P[2]; out.yaw = this.y[0]; out.mode = 'ride'; out.done = true; return out; }
    ['x', 'y', 'z'].forEach((q, k) => { const a = g(i - 1, k), b = g(i, k), c = g(i + 1, k), d = g(i + 2, k); out[q] = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u); });
    let e = this.y[i + 1] - this.y[i]; e = Math.atan2(Math.sin(e), Math.cos(e)); out.yaw = this.y[i] + e * u; out.mode = MODES[this.m[i]]; out.done = t >= this.time; return out;
  }
}
