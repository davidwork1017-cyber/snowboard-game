/* 缆车：塔位、索线、吊椅。塔位和高度在烘焙时按最终地形算好（meta.lifts[].towers），所以不用等地形块加载也不会悬空。纯数据部分不依赖 three。 */
export const HALF_GAUGE = 2.6;
export function liftPath(l) {
  const tw = l.towers, n = tw.length - 1, A = tw[0], B = tw[n], dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, S = tw.map((t) => (t[0] - A[0]) * ux + (t[1] - A[1]) * uz);
  const pt = (s) => { s = Math.min(len - 1e-6, Math.max(0, s)); let i = 0; while (i < n - 1 && S[i + 1] <= s) i++; const k = (s - S[i]) / (S[i + 1] - S[i]), a = tw[i], b = tw[i + 1], sp = S[i + 1] - S[i], sag = Math.min(3.2, sp * sp / 7000); return [A[0] + ux * s, a[2] + a[3] + (b[2] + b[3] - a[2] - a[3]) * k - sag * 4 * k * (1 - k), A[1] + uz * s]; };
  return { len, ux, uz, rx: -uz, rz: ux, yaw: Math.atan2(ux, -uz), pt, S };
}
/* 坐在吊椅上时板底走过的点（上行侧）：从下站雪面升到索下，再落到上站雪面 */
export function ridePoints(l) {
  const p = liftPath(l), out = [], n = Math.ceil(p.len / 12), h = HALF_GAUGE, A = l.towers[0], B = l.towers[l.towers.length - 1];
  for (let i = 0; i <= n; i++) { const s = p.len * i / n, q = p.pt(s), k = Math.min(1, s / 26), e = Math.min(1, (p.len - s) / 22), y = q[1] - 4.45; const lo = A[2] + .05, hi = B[2] + .05; let Y = y; if (k < 1) Y = lo + (y - lo) * k * k * (3 - 2 * k); if (e < 1) Y = hi + (y - hi) * e * e * (3 - 2 * e); out.push({ x: +(q[0] + p.rx * h).toFixed(2), y: +Y.toFixed(2), z: +(q[2] + p.rz * h).toFixed(2) }); }
  return out;
}
