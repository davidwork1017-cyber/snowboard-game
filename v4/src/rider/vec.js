/* 小型向量 / 四元数工具。向量 [x,y,z]，四元数 [x,y,z,w]，矩阵 9 元素按列存。 */
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a, d) => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : d ? d.slice() : [0, 1, 0]; };
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t, mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qconj = (q) => [-q[0], -q[1], -q[2], q[3]], qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]); return l > 1e-9 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1]; };
export const qrot = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
export const qaxis = (a, t) => { const s = Math.sin(t / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(t / 2)]; };
export const slerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1; } let u, v; if (d > 0.9995) { u = 1 - t; v = t * s; } else { const o = Math.acos(d), k = 1 / Math.sin(o); u = Math.sin((1 - t) * o) * k; v = Math.sin(t * o) * k * s; } return qnorm([a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v, a[3] * u + b[3] * v]); };
/* 三个正交轴（列）-> 四元数 */
export const qbasis = (x, y, z) => { const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2], t = m00 + m11 + m22; let s; if (t > 0) { s = 0.5 / Math.sqrt(t + 1); return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s]; } if (m00 > m11 && m00 > m22) { s = 2 * Math.sqrt(1 + m00 - m11 - m22); return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; } if (m11 > m22) { s = 2 * Math.sqrt(1 + m11 - m00 - m22); return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; } s = 2 * Math.sqrt(1 + m22 - m00 - m11); return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; };
export const qbetween = (a, b) => { const d = dot(a, b); if (d < -0.99999) { const o = Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]; return qaxis(norm(cross(a, o)), Math.PI); } const c = cross(a, b); return qnorm([c[0], c[1], c[2], 1 + d]); };
/* 人物朝向：up 上、f 面朝；列 = 左、上、前 */
export const qface = (up, f) => { const u = norm(up), x = norm(cross(u, f), [1, 0, 0]); return qbasis(x, u, cross(x, u)); };
/* 绕轴 a 的扭转角 */
export const twistOf = (q, a) => wrap(2 * Math.atan2(q[0] * a[0] + q[1] * a[1] + q[2] * a[2], q[3])), angleOf = (q) => 2 * Math.acos(clamp(Math.abs(q[3]), 0, 1));
export const perp = (v, n) => mad(v, n, -dot(v, n));

/* 二阶弹簧组：f 频率（Hz）、z 阻尼比、r 起始响应（>0 抢先，<0 先反向）。支持每个通道单独调 */
export class Springs {
  constructor(n) { this.n = n; this.y = new Float64Array(n); this.v = new Float64Array(n); this.x = new Float64Array(n); this.f = new Float64Array(n).fill(3); this.z = new Float64Array(n).fill(1); this.r = new Float64Array(n); this.init = false; }
  set(i, m, f, z = 1, r = 0) { for (let k = i; k < i + m; k++) { this.f[k] = f; this.z[k] = z; this.r[k] = r; } return this; }
  reset(t) { this.y.set(t); this.x.set(t); this.v.fill(0); this.init = true; }
  step(t, dt) { // 半隐式，k2 限幅保证任意步长都稳定
    if (!this.init) return this.reset(t); const { y, v, x } = this;
    for (let i = 0; i < this.n; i++) { const w = 2 * Math.PI * this.f[i], k1 = 2 * this.z[i] / w, k2 = Math.max(1 / (w * w), dt * dt / 2 + dt * k1 / 2, dt * k1), k3 = this.r[i] * this.z[i] / w, dx = (t[i] - x[i]) / dt; x[i] = t[i]; y[i] += dt * v[i]; v[i] += dt * (t[i] + k3 * dx - y[i] - k1 * v[i]) / k2; }
  }
  get(i) { return [this.y[i], this.y[i + 1], this.y[i + 2]]; }
}
