/* 外套下摆：绕腰一圈 20 列 × 4 行的小布料（Verlet + 距离约束），撞大腿和胯，受重力、惯性和相对风。
   顶行缝在腰上，跟着胯和脊柱；下面三行自由。着色器按（角度，高度）在这张网里取偏移，代替原来的蒙皮，见 material.js。 */
import { add, sub, mul, qrot, qmul, qconj, clamp } from './vec.js';
export const COLS = 20, ROWS = 4, SKIRT_Y = [1.0, 0.93, 0.86, 0.79]; // 每行在绑定姿势里的高度
/* 绑定姿势里外套面到身体中轴的半径，从正前方（+z）往左（+x）转一圈 */
const RAD = [
  [0.192, 0.191, 0.195, 0.213, 0.222, 0.212, 0.206, 0.184, 0.163, 0.143, 0.135, 0.143, 0.163, 0.184, 0.206, 0.212, 0.222, 0.213, 0.195, 0.191],
  [0.175, 0.180, 0.205, 0.226, 0.238, 0.225, 0.213, 0.193, 0.163, 0.146, 0.141, 0.146, 0.163, 0.193, 0.213, 0.225, 0.238, 0.226, 0.205, 0.180],
  [0.178, 0.190, 0.226, 0.250, 0.240, 0.238, 0.228, 0.198, 0.172, 0.152, 0.146, 0.152, 0.172, 0.198, 0.228, 0.238, 0.240, 0.250, 0.226, 0.190],
  [0.195, 0.210, 0.238, 0.256, 0.252, 0.243, 0.233, 0.208, 0.180, 0.158, 0.150, 0.158, 0.180, 0.208, 0.233, 0.243, 0.252, 0.256, 0.238, 0.210]];
const N = COLS * ROWS, W2 = 2 * Math.PI;
const LR = [[0, 0.095], [0.2, 0.152], [0.35, 0.148], [0.5, 0.136], [1, 0.116]], legR = (t) => { if (t <= 0) return LR[0][1]; for (let i = 1; i < LR.length; i++) if (t <= LR[i][0]) { const a = LR[i - 1], b = LR[i]; return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]); } return LR[4][1]; }; // 裤腿实测半径；腿根处收细：弯腰时那里是被挤扁的
const hash = (n) => { const x = Math.sin(n * 91.7) * 43758.5453; return x - Math.floor(x); }, wave = (x, k) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return (hash(i + k * 57) * (1 - u) + hash(i + 1 + k * 57) * u) * 2 - 1; };
const part = (q, w) => { const s = q[3] < 0 ? -w : w, r = [q[0] * s, q[1] * s, q[2] * s, 1 - w + q[3] * s], l = 1 / Math.hypot(...r); return r.map((x) => x * l); }; // 只转一部分
const SLACK = [0, 0.045, 0.085, 0.12]; // 每行能离开目标位置多远
export { legR };
export class Skirt {
  constructor(rig) {
    this.H = rig.heads; this.I = Object.fromEntries(rig.names.map((n, i) => [n, i])); this.rest = new Float64Array(N * 3); this.p = new Float64Array(N * 3); this.q = new Float64Array(N * 3); this.off = new Float32Array(N * 3); this.nr = new Float64Array(N * 3); this.t = 0; this.on = false;
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const a = i / COLS * W2, k = (j * COLS + i) * 3, r = RAD[j][i]; this.rest[k] = Math.sin(a) * r; this.rest[k + 1] = SKIRT_Y[j]; this.rest[k + 2] = Math.cos(a) * r; }
    this.follow = new Float64Array(N); this.left = new Float64Array(N); for (let n = 0; n < N; n++) { const f = Math.cos((n % COLS) / COLS * W2), u = clamp((f + 0.15) / 1.0, 0, 1), l = clamp(this.rest[n * 3] / 0.2 + 0.5, 0, 1); this.follow[n] = [0, 0.24, 0.30, 0.34][n / COLS | 0] * u * u * (3 - 2 * u); this.left[n] = l * l * (3 - 2 * l); }
    const C = [], d = (a, b) => Math.hypot(this.rest[a * 3] - this.rest[b * 3], this.rest[a * 3 + 1] - this.rest[b * 3 + 1], this.rest[a * 3 + 2] - this.rest[b * 3 + 2]), c = (a, b, lo, hi, k) => C.push([a * 3, b * 3, d(a, b) * lo, d(a, b) * hi, k]);
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const n = j * COLS + i, r = j * COLS + (i + 1) % COLS, r2 = j * COLS + (i + 2) % COLS; if (j) { c(n, r, 0.80, 1.06, 0.8); c(n, r2, 0.72, 1.08, 0.35); } if (j < ROWS - 1) { c(n, n + COLS, 0.94, 1.03, 1); c(n, (j + 1) * COLS + (i + 1) % COLS, 0.86, 1.07, 0.4); c(r, n + COLS, 0.86, 1.07, 0.4); } if (j < ROWS - 2) c(n, n + 2 * COLS, 0.90, 1.03, 0.4); }
    this.CA = Int32Array.from(C, (c) => c[0]); this.CB = Int32Array.from(C, (c) => c[1]); this.CL = Float64Array.from(C.flatMap((c) => [c[2], c[3], c[4]]));
  }
  reset() { this.on = false; }
  /* wq、wp：骨骼姿态（原点在 pos）；pos 世界位置；wind、vel 世界速度 */
  step(dt, wq, wp, pos, vel, wind, ground) {
    const { I, H, p, q, rest } = this, hq = wq[I.hips], hp = add(wp[I.hips], pos), h0 = H[I.hips], sq = wq[I.spine2], s0 = H[I.spine2], sp = add(wp[I.spine2], pos), s1q = wq[I.spine1], s10 = H[I.spine1], s1p = add(wp[I.spine1], pos);
    const [x, y, z, w] = hq, m = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], T = this.T ||= new Float64Array(N * 3), prev = this.T0 ||= new Float64Array(N * 3), first = !this.on || !(dt > 0); if (!first) prev.set(T);
    const rq = ['L', 'R'].map((s) => qmul(qconj(hq), wq[I['thigh' + s]]));
    for (let k = 0; k < N * 3; k += 3) {
      /* 目标位置：前片和侧片跟着大腿转一部分，深蹲时始终搭在腿上面；布料只在它周围摆动 */
      let a = rest[k] - h0[0], b = rest[k + 1] - h0[1], c = rest[k + 2] - h0[2]; const wt = this.follow[k / 3]; if (wt > 0) { const lf = this.left[k / 3]; let x0 = 0, y0 = 0, z0 = 0; for (let g = 0; g < 2; g++) { const wl = g ? 1 - lf : lf; if (!wl) continue; const J = H[I[g ? 'thighR' : 'thighL']], v = qrot(part(rq[g], wt), [rest[k] - J[0], rest[k + 1] - J[1], rest[k + 2] - J[2]]); x0 += wl * (v[0] + J[0] - h0[0]); y0 += wl * (v[1] + J[1] - h0[1]); z0 += wl * (v[2] + J[2] - h0[2]); } a = x0; b = y0; c = z0; }
      T[k] = hp[0] + m[0] * a + m[1] * b + m[2] * c; T[k + 1] = hp[1] + m[3] * a + m[4] * b + m[5] * c; T[k + 2] = hp[2] + m[6] * a + m[7] * b + m[8] * c; }
    this.top ||= new Float64Array(COLS * 3); this.top0 ||= new Float64Array(COLS * 3); if (!first) this.top0.set(this.top); for (let i = 0; i < COLS; i++) { const k = i * 3, r = [rest[k], rest[k + 1], rest[k + 2]], a = add(sp, qrot(sq, sub(r, s0))), b = add(s1p, qrot(s1q, sub(r, s10))); for (let c = 0; c < 3; c++) this.top[k + c] = 0.42 * T[k + c] + 0.36 * a[c] + 0.22 * b[c]; }
    if (!first) { let far = 0; for (let k = 0; k < N * 3; k += 3) far = Math.max(far, Math.abs(T[k] - prev[k]) + Math.abs(T[k + 1] - prev[k + 1]) + Math.abs(T[k + 2] - prev[k + 2])); if (far > 1.5 + dt * 60) this.on = false; }
    if (!this.on) { p.set(T); q.set(T); for (let k = 0; k < N * 3; k += 3) { q[k] -= vel[0] / 120; q[k + 1] -= vel[1] / 120; q[k + 2] -= vel[2] / 120; } prev.set(T); this.top0.set(this.top); this.hd = 1 / 120; this.on = true; }
    const legs = ['L', 'R'].map((s) => ({ a: add(wp[I['thigh' + s]], pos), b: add(wp[I['shin' + s]], pos) })), legs0 = this.legs || legs, n = Math.max(1, Math.ceil(dt * 100)), h = dt / n || 1 / 120; this.legs = legs; if (!(dt > 0)) return this._out(hq, hp, h0);
    const { CA, CB, CL } = this, CN = CA.length, TOP = COLS * 3;
    for (let s = 0; s < n; s++) {
      const u = (s + 1) / n, ax = wind[0] - vel[0], ay = wind[1] - vel[1], az = wind[2] - vel[2], sp2 = Math.min(26, Math.hypot(ax, ay, az)), k0 = sp2 > 0.1 ? 1 / Math.hypot(ax, ay, az) : 0; this.t += h; const t = this.t, rk = h / this.hd; this.hd = h;
      const q2 = Math.min(75, 0.17 * sp2 * sp2), dmp = Math.exp(-h * 2.4);
      for (let i = 0; i < COLS * 3; i++) { p[i] = this.top0[i] + (this.top[i] - this.top0[i]) * u; q[i] = p[i]; }
      for (let j = 1; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
        const k = (j * COLS + i) * 3, l = (j * COLS + (i + COLS - 1) % COLS) * 3, r = (j * COLS + (i + 1) % COLS) * 3, a = k - COLS * 3; let ex = p[r] - p[l], ey = p[r + 1] - p[l + 1], ez = p[r + 2] - p[l + 2], fx = p[a] - p[k], fy = p[a + 1] - p[k + 1], fz = p[a + 2] - p[k + 2], nx = fy * ez - fz * ey, ny = fz * ex - fx * ez, nz = fx * ey - fy * ex; { const L = Math.hypot(nx, ny, nz) || 1; nx /= -L; ny /= -L; nz /= -L; } // 朝外的法线
        /* 风压：迎风面往里压，侧面和背风面被扯着抖；抖动沿下摆传，越靠下越大 */
        const fc = (nx * ax + ny * ay + nz * az) * k0, side = 1 - fc * fc, fl = (wave(t * (3 + sp2 * 0.55) - i * 0.9, 1) + 0.6 * wave(t * (6 + sp2 * 0.9) + i * 1.7, 2)) * (0.25 + 0.75 * side) * j / 3, pr = q2 * (0.55 * fc + 0.75 * fl + (fc > 0 ? 0.12 : 0.05));
        const wx = T[k] - (T[k] - prev[k]) * (1 - u), wy = T[k + 1] - (T[k + 1] - prev[k + 1]) * (1 - u), wz = T[k + 2] - (T[k + 2] - prev[k + 2]) * (1 - u), st = 0.9 * h * h * [0, 260, 150, 95][j]; // 夹棉面料自己有一点挺度
        /* 阻尼相对胯的运动，不拖整个人的速度 */
        const bx = (T[k] - prev[k]) / n, by = (T[k + 1] - prev[k + 1]) / n, bz = (T[k + 2] - prev[k + 2]) / n; let vx = (p[k] - q[k]) * rk - bx, vy = (p[k + 1] - q[k + 1]) * rk - by, vz = (p[k + 2] - q[k + 2]) * rk - bz; const vl = Math.hypot(vx, vy, vz), cap = 7 * h, g = (vl > cap ? cap / vl : 1) * dmp; q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2];
        p[k] += bx + vx * g + nx * pr * h * h + (wx - p[k]) * st; p[k + 1] += by + vy * g + (ny * pr - 9.81) * h * h + (wy - p[k + 1]) * st; p[k + 2] += bz + vz * g + nz * pr * h * h + (wz - p[k + 2]) * st;
      }
      const L = legs.map((e, i) => { const o = legs0[i], a = add(o.a, mul(sub(e.a, o.a), u)), b = add(o.b, mul(sub(e.b, o.b), u)), d = sub(b, a); const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]; return { a, d, l2 }; }), hx = hp[0] - (T[0] - prev[0]) * (1 - u), hy = hp[1] - (T[1] - prev[1]) * (1 - u), hz = hp[2] - (T[2] - prev[2]) * (1 - u);
      for (let it = 0; it < 6; it++) {
        for (let c = 0; c < CN; c++) { const a = CA[c], b = CB[c], o = c * 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], l2 = dx * dx + dy * dy + dz * dz, lo = CL[o], hi = CL[o + 1]; if (l2 >= lo * lo && l2 <= hi * hi) continue; const l = Math.sqrt(l2) || 1e-6, wa = a < TOP ? 0 : 1, wb = b < TOP ? 0 : 1, e = (l - (l < lo ? lo : hi)) / l * CL[o + 2] / (wa + wb); if (wa) { p[a] += dx * e; p[a + 1] += dy * e; p[a + 2] += dz * e; } if (wb) { p[b] -= dx * e; p[b + 1] -= dy * e; p[b + 2] -= dz * e; } }
        for (let k = COLS * 3; k < N * 3; k += 3) {
          const wx = T[k] - (T[k] - prev[k]) * (1 - u), wy = T[k + 1] - (T[k + 1] - prev[k + 1]) * (1 - u), wz = T[k + 2] - (T[k + 2] - prev[k + 2]) * (1 - u), sl = SLACK[k / 3 / COLS | 0]; { const dx = p[k] - wx, dy = p[k + 1] - wy, dz = p[k + 2] - wz, l = Math.sqrt(dx * dx + dy * dy + dz * dz); if (l > sl) { const g = sl / l; p[k] = wx + dx * g; p[k + 1] = wy + dy * g; p[k + 2] = wz + dz * g; } }
          /* 胯：不陷进身体 */
          { const dx = p[k] - hx, dy = p[k + 1] - hy, dz = p[k + 2] - hz, ly = m[1] * dx + m[4] * dy + m[7] * dz; if (ly < 0.05) { const lx = m[0] * dx + m[3] * dy + m[6] * dz, lz = m[2] * dx + m[5] * dy + m[8] * dz, X = lx + h0[0], Z = lz + h0[2], R = Math.hypot(X, Z) || 1e-6, mn = Math.hypot(rest[k], rest[k + 2]) * 0.93; if (R < mn) { const sx = X * (mn / R - 1), sz = Z * (mn / R - 1); p[k] += m[0] * sx + m[2] * sz; p[k + 1] += m[3] * sx + m[5] * sz; p[k + 2] += m[6] * sx + m[8] * sz; } } }
          for (let g = 0; g < 2; g++) { const c = L[g], vx = p[k] - c.a[0], vy = p[k + 1] - c.a[1], vz = p[k + 2] - c.a[2], tt = clamp((vx * c.d[0] + vy * c.d[1] + vz * c.d[2]) / c.l2, -0.05, 0.9), ex = vx - c.d[0] * tt, ey = vy - c.d[1] * tt, ez = vz - c.d[2] * tt, l = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-6, r = legR(tt); 
            if (l < r) { const e = (r - l) / l; p[k] += ex * e; p[k + 1] += ey * e; p[k + 2] += ez * e; } }
          if (ground && it === 5) { const gy = ground(p[k] - pos[0], p[k + 2] - pos[2]) + pos[1] + 0.012; if (p[k + 1] < gy) p[k + 1] = gy; }
        }
      }
      /* 相对目标位置最快 3.5 m/s：从腿的一侧滑到另一侧要几帧，不会闪过去 */
      for (let k = COLS * 3; k < N * 3; k += 3) { const bx = (T[k] - prev[k]) / n, by = (T[k + 1] - prev[k + 1]) / n, bz = (T[k + 2] - prev[k + 2]) / n, vx = p[k] - q[k] - bx, vy = p[k + 1] - q[k + 1] - by, vz = p[k + 2] - q[k + 2] - bz, l = Math.hypot(vx, vy, vz), cap = 3.5 * h; if (l > cap) { const g = cap / l; p[k] = q[k] + bx + vx * g; p[k + 1] = q[k + 1] + by + vy * g; p[k + 2] = q[k + 2] + bz + vz * g; } }
    }
    this._out(hq, hp, h0);
  }
  /* 输出：每个点在胯坐标系里离绑定位置多远 */
  _out(hq, hp, h0) { const c = qconj(hq), { p, off, rest } = this; for (let k = 0; k < N * 3; k += 3) { const v = qrot(c, [p[k] - hp[0], p[k + 1] - hp[1], p[k + 2] - hp[2]]); off[k] = v[0] + h0[0] - rest[k]; off[k + 1] = v[1] + h0[1] - rest[k + 1]; off[k + 2] = v[2] + h0[2] - rest[k + 2]; } }
}
/* 整圈左右镜像（右脚在前的站法） */
export function mirrorSkirt(src, dst) { for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const a = (j * COLS + i) * 3, b = (j * COLS + (COLS - i) % COLS) * 3; dst[a] = -src[b]; dst[a + 1] = src[b + 1]; dst[a + 2] = src[b + 2]; } return dst; }
