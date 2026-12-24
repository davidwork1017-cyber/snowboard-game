/* 雪面力学：压入深度、横向抓地上限、摩擦、粉雪浮力。照 src/sim/snow.js。 */
#include "core.h"

namespace sbcore {
SnowState snowOf(const Params& P, const Surface& s, double fresh, double tempC) {
  const SnowKind &b = P.snow[code(s.kind)], &pw = P.snow[code(SurfKind::Powder)]; const bool powder = s.kind == SurfKind::Powder;
  const double dh = clampv(s.hardness - b.hRef, -0.6, 0.6); const bool solid = s.kind == SurfKind::Rock || s.kind == SurfKind::Wood || s.kind == SurfKind::Lake;
  const double loose = mx(0, or0(s.depth));
  double depth = (s.kind == SurfKind::Groomed || s.kind == SurfKind::Ice ? loose * 0.6 : loose) + (solid ? 0.04 : P.powder.fresh) * fresh; // 新雪落在压雪道上也算松雪；岩石、道具上基本存不住
  if (powder) depth = mx(depth, 0.05);
  const SnowKind& base = powder ? P.snow[code(SurfKind::Windpack)] : b; // 粉雪下面当作风压雪
  const auto& F = P.friction; const double dT = tempC - F.tBest, tf = 1 + (dT < 0 ? F.tCold * dT * dT : 0) + (tempC > 0 ? F.tWet * tempC * 10 : 0);
  SnowState o; o.has = true; o.H = base.H * jexp(dh * 3.2); o.S = base.S * jexp(dh * 1.4); o.mu = base.mu * (solid ? 1 : tf); o.lat = base.lat; o.rho = base.rho;
  o.Hp = pw.H * (powder ? jexp(dh * 3) : 1.6); o.Sp = pw.S; o.mup = pw.mu * tf; o.latp = pw.lat; o.rhop = pw.rho; o.depth = depth; o.turn = lerp(orOne(base.turn), 1, smooth(0, 0.1, depth)); return o;
}
/* 单位长度载荷 q、刃角 th、板宽 W：反解压入深度。排开面积是三角形，压满板宽后变梯形 */
static double sink(double q, double H, double th, double W) {
  const double t = jtan(clampv(std::fabs(th), 0.004, 1.4)), a = q / H, eMax = W * t; return a < eMax * W / 2 ? std::sqrt(2 * a * t) : a / W + eMax / 2;
}
/* 一段板的接触：刃深、板底平均陷深、横向力上限、摩擦、松雪扛了几成 */
Contact contact(const Params& P, const SnowState& sn, double q, double dl, double th, double W, double v) {
  const auto& E = P.edge; const double ath = std::fabs(th); double e = 0, cap = 0, onLoose = 0, qHard = q;
  if (sn.depth > 0.015) {
    const double lift = 1 + sq(v / P.powder.lift), Hp = sn.Hp * lift, ep = sink(q, Hp, ath, W), lim = sn.depth;
    if (ep <= lim) { e = ep; qHard = 0; onLoose = 1; } else { // 松雪层压穿，剩下的载荷由硬底承担
      const double t = jtan(mx(ath, 0.004)), eM = W * t, area = lim < eM ? lim * lim / (2 * t) : lim * W - W * eM / 2, qp = mn(q, Hp * area); e = lim; qHard = q - qp; onLoose = q > 0 ? qp / q : 0;
    }
    cap += E.kShear * sn.Sp * e * dl * (0.35 + 0.65 * mn(1, ath * 2.2)) + q * onLoose * dl * jtan(sn.latp);
  }
  if (qHard > 0) { // 抓地 = 剪切强度限制 与“刃角平台”几何限制 取小；平放时退化成横向摩擦
    const double eh = sink(qHard, sn.H, ath, W), plat = qHard * dl * jtan(mn(ath + sn.lat, 1.35)), shear = E.kShear * sn.S * eh * dl + qHard * dl * jtan(sn.lat) * 0.8;
    cap += mn(plat, shear); e += eh;
  }
  const double mean = mx(0, e - W * jtan(ath) / 2); return {e, mean, cap, sn.mup * onLoose + sn.mu * (1 - onLoose), onLoose};
}
/* 反解：想要横向力 F（总），整板载荷 N，需要多大刃角 */
double edgeFor(const Params& P, const SnowState& sn, double F, double N, double L, double W, double v) {
  F = std::fabs(F); if (N < 1) return 0; double lo = 0, hi = P.body.maxEdge; const double q = N / L;
  if (contact(P, sn, q, L, hi, W, v).cap < F) return hi;
  for (int32_t i = 0; i < 9; i++) { const double m = (lo + hi) / 2; if (contact(P, sn, q, L, m, W, v).cap < F) lo = m; else hi = m; }
  return hi;
}
} // namespace sbcore
