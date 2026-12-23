/* 小型向量 / 四元数工具。向量是普通 {x,y,z}，全部返回新对象，方便快照。 */
export const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => V(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
export const mul = (a, k) => V(a.x * k, a.y * k, a.z * k);
export const mad = (a, b, k) => V(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const len = (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const norm = (a, fb) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : fb || V(0, 1, 0); };
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const wrap = (a) => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
/* 去掉沿 n 的分量并归一 */
export const tangent = (a, n, fb) => norm(mad(a, n, -dot(a, n)), fb);
/* 绕单位轴 k 旋转 */
export const rot = (v, k, ang) => {
  const c = Math.cos(ang), s = Math.sin(ang), x = cross(k, v), d = dot(k, v) * (1 - c);
  return V(v.x * c + x.x * s + k.x * d, v.y * c + x.y * s + k.y * d, v.z * c + x.z * s + k.z * d);
};
export const Q = (x = 0, y = 0, z = 0, w = 1) => ({ x, y, z, w });
export const qnorm = (q) => { const l = Math.hypot(q.x, q.y, q.z, q.w) || 1; return Q(q.x / l, q.y / l, q.z / l, q.w / l); };
export const qmul = (a, b) => Q(
  a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z);
export const qconj = (q) => Q(-q.x, -q.y, -q.z, q.w);
export const qrot = (q, v) => {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return V(v.x + q.w * tx + q.y * tz - q.z * ty, v.y + q.w * ty + q.z * tx - q.x * tz, v.z + q.w * tz + q.x * ty - q.y * tx);
};
export const qaxis = (k, a) => { const s = Math.sin(a / 2); return Q(k.x * s, k.y * s, k.z * s, Math.cos(a / 2)); };
/* 由旋转向量（轴 × 角）得到四元数 */
export const qvec = (v) => { const a = len(v); return a < 1e-9 ? Q(v.x / 2, v.y / 2, v.z / 2, 1) : qaxis(mul(v, 1 / a), a); };
/* 由正交基得到四元数：x 轴 = 右，y 轴 = 上，z 轴 = 后（板头朝 -z） */
export const qbasis = (r, u, b) => {
  const t = r.x + u.y + b.z; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = Q((u.z - b.y) / s, (b.x - r.z) / s, (r.y - u.x) / s, s / 4); }
  else if (r.x > u.y && r.x > b.z) { const s = Math.sqrt(1 + r.x - u.y - b.z) * 2; q = Q(s / 4, (u.x + r.y) / s, (b.x + r.z) / s, (u.z - b.y) / s); }
  else if (u.y > b.z) { const s = Math.sqrt(1 + u.y - r.x - b.z) * 2; q = Q((u.x + r.y) / s, s / 4, (b.y + u.z) / s, (b.x - r.z) / s); }
  else { const s = Math.sqrt(1 + b.z - r.x - u.y) * 2; q = Q((b.x + r.z) / s, (b.y + u.z) / s, s / 4, (r.y - u.x) / s); }
  return qnorm(q);
};
export const qslerp = (a, b, t) => { // 小步长用归一化线性插值足够
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  return qnorm(Q(lerp(a.x, b.x * s, t), lerp(a.y, b.y * s, t), lerp(a.z, b.z * s, t), lerp(a.w, b.w * s, t)));
};
/* 固定种子随机，只供测试和自动驾驶使用 */
export const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
