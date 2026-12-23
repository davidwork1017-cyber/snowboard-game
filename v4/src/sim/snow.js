/* 雪面力学：压入深度、横向抓地上限、摩擦、粉雪浮力和阻力。
   压入力与排开雪的体积成正比 Fn = H·V，剪切上限 Ft = S·e·L（Mössner 等 2013）。 */
import { clamp, lerp, smooth } from './vec.js';

/* 把 terrain.surface() 和天气合成一组连续数值；类型突变由上层做时间平滑 */
export function snowOf(P, surf, fresh, tempC) {
  const b = P.snow[surf.type] || P.snow.groomed, pw = P.snow.powder;
  const dh = surf.hardness === undefined ? 0 : clamp(surf.hardness - b.hRef, -0.6, 0.6);
  const solid = surf.type === 'rock' || surf.type === 'wood' || surf.type === 'lake';
  const loose = Math.max(0, surf.depth || 0);
  // 新雪落在压雪道上也算松雪；岩石、道具上基本存不住
  let depth = (surf.type === 'groomed' || surf.type === 'ice' ? loose * 0.6 : loose) + (solid ? 0.04 : P.powder.fresh) * fresh;
  if (surf.type === 'powder') depth = Math.max(depth, 0.05);
  const base = surf.type === 'powder' ? P.snow.windpack : b; // 粉雪下面当作风压雪
  const F = P.friction, dT = tempC - F.tBest;
  const tf = 1 + (dT < 0 ? F.tCold * dT * dT : 0) + (tempC > 0 ? F.tWet * tempC * 10 : 0);
  return {
    H: base.H * Math.exp(dh * 3.2), S: base.S * Math.exp(dh * 1.4), mu: base.mu * (solid ? 1 : tf), lat: base.lat, rho: base.rho,
    Hp: pw.H * (surf.type === 'powder' ? Math.exp(dh * 3) : 1.6), Sp: pw.S, mup: pw.mu * tf, latp: pw.lat, rhop: pw.rho, depth, turn: lerp(base.turn || 1, 1, smooth(0, 0.1, depth)),
  };
}
export const SNOW_KEYS = ['H', 'S', 'mu', 'lat', 'rho', 'Hp', 'Sp', 'mup', 'latp', 'rhop', 'depth', 'turn'];

/* 单位长度载荷 q (N/m)、刃角 th、板宽 W：反解压入深度。排开面积是三角形，压满板宽后变梯形 */
export function sink(q, H, th, W) {
  const t = Math.tan(clamp(Math.abs(th), 0.004, 1.4)), a = q / H; // a = 排开的截面积
  const eMax = W * t; // 整个板底刚好都进雪时的刃深
  return a < eMax * W / 2 ? Math.sqrt(2 * a * t) : a / W + eMax / 2;
}

/* 一段板的接触：返回 {e 刃深, mean 板底平均陷深, cap 横向力上限, mu} */
export function contact(P, sn, q, dl, th, W, v) {
  const E = P.edge, ath = Math.abs(th);
  let e = 0, mean = 0, cap = 0, onLoose = 0, qHard = q;
  if (sn.depth > 0.015) {
    const lift = 1 + (v / P.powder.lift) ** 2; // 速度越高越浮
    const Hp = sn.Hp * lift, ep = sink(q, Hp, ath, W);
    const lim = sn.depth;
    if (ep <= lim) { e = ep; qHard = 0; onLoose = 1; } else {
      // 松雪层压穿，剩下的载荷由硬底承担
      const t = Math.tan(Math.max(ath, 0.004)), eM = W * t;
      const area = lim < eM ? lim * lim / (2 * t) : lim * W - W * eM / 2;
      const qp = Math.min(q, Hp * area); e = lim; qHard = q - qp; onLoose = q > 0 ? qp / q : 0;
    }
    cap += E.kShear * sn.Sp * e * dl * (0.35 + 0.65 * Math.min(1, ath * 2.2)) + q * onLoose * dl * Math.tan(sn.latp);
  }
  if (qHard > 0) {
    const eh = sink(qHard, sn.H, ath, W);
    // 抓地 = 剪切强度限制 与 “刃角平台”几何限制 取小；平放时退化成横向摩擦
    const plat = qHard * dl * Math.tan(Math.min(ath + sn.lat, 1.35)), shear = E.kShear * sn.S * eh * dl + qHard * dl * Math.tan(sn.lat) * 0.8;
    cap += Math.min(plat, shear); e += eh;
  }
  mean = Math.max(0, e - W * Math.tan(ath) / 2);
  return { e, mean, cap, mu: sn.mup * onLoose + sn.mu * (1 - onLoose), loose: onLoose };
}

/* 反解：想要横向力 F（总），整板载荷 N，需要多大刃角 */
export function edgeFor(P, sn, F, N, L, W, v) {
  F = Math.abs(F); if (N < 1) return 0;
  let lo = 0, hi = P.body.maxEdge; const q = N / L;
  if (contact(P, sn, q, L, hi, W, v).cap < F) return hi;
  for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (contact(P, sn, q, L, m, W, v).cap < F) lo = m; else hi = m; }
  return hi;
}
export const speedMu = (P, mu, v, run = 1) => mu * (1 + P.friction.vUp * v) * lerp(1, P.friction.glide, run * smooth(P.friction.glideV[1], P.friction.glideV[0], v));
