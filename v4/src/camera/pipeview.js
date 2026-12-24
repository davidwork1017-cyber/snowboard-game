/* 半管里的跟拍：人贴着墙或从沿口外落回来时，镜头按速度方向后退会退到沿口外面，人就被沿口挡住了。
   这里把镜头收在管里（离管轴不超过沿口内 1.3 m），横着少退的那段改成往上坡退，距离不变，人始终看得见。
   pipeView(T, a, X, Z) → [dx, dz]：a 是跟随点，X、Z 是原来的镜头位置；不在管里返回 [0, 0]。平滑由调用方做。 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function pipeView(T, a, X, Z) {
  const p = T.patch && T.patch.pipe; if (!p) return [0, 0];
  const g = p.grid, ex = a.x - g.x, ez = a.z - g.z, s = ex * g.dx + ez * g.dz, t = -ex * g.dz + ez * g.dx, k = sm(-2, 10, s) * sm(p.len + 12, p.len - 2, s) * sm(p.rim + 2.6, p.rim + 1, Math.abs(t)); if (k <= 0) return [0, 0];
  const cx = X - g.x, cz = Z - g.z, cs = cx * g.dx + cz * g.dz, ct = -cx * g.dz + cz * g.dx, lim = p.rim - 1.3, nt = clamp(ct, -lim, lim), out = Math.abs(ct - nt); if (out < 1e-3) return [0, 0];
  const d = Math.hypot(cs - s, ct - t), far = Math.sqrt(Math.max(0, d * d - (nt - t) ** 2)), ns = s - Math.max(far, Math.abs(cs - s)), q = k * sm(0, 1.2, out), ds = (ns - cs) * q, dt = (nt - ct) * q;
  return [g.dx * ds - g.dz * dt, g.dz * ds + g.dx * dt];
}
