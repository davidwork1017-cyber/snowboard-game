/* 公开姿态：把各模式的内部量换算成“板、重心”的世界姿态，并保证逐子步连续。
   连续性靠物理本身（腿有质量、有肌肉力上限；摔倒是刚体积分），这里只兜底：
   换模式时两套算法对同一姿态会差几厘米、几度，把差值记成偏移，再按临界阻尼收回；
   单步变化超过人体可能的速度时，超出的部分也进偏移。倒带、传送不衔接，cut 计数加一。 */
import { V, add, sub, mul, mad, len, qmul, qconj, qvec, qnorm } from './vec.js';
import { boardQuat, comOf, airBoardQuat, PRESS } from './air.js';

const CAP = { board: 10.5, com: 1.6, sway: 5, turn: 14 }; // 单步允许的板相对速度 m/s、重心修正速度 m/s、滑行时倾身让重心横移的速度 m/s、板角速度 rad/s
export const rotvec = (q) => { const s = q.w < 0 ? -1 : 1, l = Math.hypot(q.x, q.y, q.z); if (l < 1e-9) return V(2 * q.x * s, 2 * q.y * s, 2 * q.z * s); const a = 2 * Math.atan2(l, q.w * s); return V(q.x * s * a / l, q.y * s * a / l, q.z * s * a / l); };

export const boardPos = (sim, S) => { const p = mad(S.p, S.n, sim.P.board.waist / 2 * Math.sin(Math.abs(S.th)) - (S.e - S.mean) * 0.5); if (!S.pk) return p; /* 立刃时板底中心抬高半个板宽；压板时脚下的支点是板头或板尾，板的中心往另一头挪、往上抬 */ const d = -S.pk * sim.P.board.effEdge / 2, a = S.pk * PRESS; return mad(mad(p, S.t, d * Math.cos(a)), S.n, -d * Math.sin(a)); };
export function rawPose(sim, S) {
  switch (S.mode) {
    case 'air': return { p: S.p, q: airBoardQuat(S), c: S.c };
    case 'crash': case 'getup': return { p: S.p, q: S.q, c: S.c };
    case 'hike': case 'lift': return { p: S.p, q: boardQuat(S), c: S.c };
    default: return { p: boardPos(sim, S), q: boardQuat(S), c: comOf(S) };
  }
}
const decay = (x, v, w, dt) => { const e = Math.exp(-w * dt), t = add(v, mul(x, w)); return [mul(mad(x, t, dt), e), mul(mad(v, t, -w * dt), e)]; }; // 临界阻尼的精确解

export function poseStep(sim, S, dt, switched) {
  const r = rawPose(sim, S), O = S.out;
  if (!O) { S.out = { p: { ...r.p }, q: { ...r.q }, c: { ...r.c } }; /* 要复制：S.p、S.c 有的地方就地改，共用一份会把上一步的位置也改掉 */ S.off = { p: V(), pv: V(), c: V(), cv: V(), r: V(), rv: V() }; return; }
  const f = S.off; [f.p, f.pv] = decay(f.p, f.pv, S.mode === 'air' ? 7 : 13, dt); // 空中腿本来就在动，偏移收得慢些，不叠出太大的加速度
  [f.c, f.cv] = decay(f.c, f.cv, 11, dt); [f.r, f.rv] = decay(f.r, f.rv, 11, dt);
  /* 重心：应该正好走 vel·dt */
  let c = add(r.c, f.c); const ec = sub(mad(O.c, S.v, dt), c), lc = len(ec), mc = (S.mode === 'ride' || S.mode === 'skate' ? CAP.sway : S.mode === 'air' ? CAP.com + (CAP.sway - CAP.com) * Math.exp(-S.air.t / 0.25) /* 刚离地时接着滑行时的上限，慢慢收 */ : CAP.com) * dt;
  if (switched) { f.c = add(f.c, ec); c = add(c, ec); } else if (lc > mc) { const k = 1 - mc / lc; f.c = mad(f.c, ec, k); c = mad(c, ec, k); }
  /* 板：相对重心的速度有上限 */
  let p = add(r.p, f.p); const ep = sub(add(O.p, sub(c, O.c)), p), lp = len(ep), mp = CAP.board * dt;
  if (switched) { const e = S.relV ? mad(ep, S.relV, dt) : ep; f.p = add(f.p, e); p = add(p, e); } else if (lp > mp) { const k = 1 - mp / lp; f.p = mad(f.p, ep, k); p = mad(p, ep, k); }
  /* 落地衔接时不让板底穿到雪面下面去 */
  if (S.mode === 'ride' || S.mode === 'skate') { const y = sim.T.height(p.x, p.z) - S.pen - 0.004; if (p.y < y) f.pv = V(f.pv.x, f.pv.y + Math.min(90 * dt, (y - p.y) * 30), f.pv.z); }
  /* 板姿态 */
  let q = qnorm(qmul(qvec(f.r), r.q)); const er = rotvec(qmul(O.q, qconj(q))), lr = len(er), mr = CAP.turn * dt;
  if (switched ? lr > 0.004 : lr > mr) { const k = switched ? 1 : 1 - mr / lr, q1 = qnorm(qmul(qvec(mul(er, k)), q)); f.r = rotvec(qmul(q1, qconj(r.q))); q = q1; }
  S.relV = mul(sub(sub(p, c), sub(O.p, O.c)), 1 / dt); S.relR = sub(S.relV, sub(f.pv, f.cv)); S.out = { p, q, c }; // relV 看得见的板相对速度，relR 去掉衔接偏移后的
  sim.fix = { p: len(f.p), c: len(f.c), r: len(f.r) }; // 兜底偏移有多大，供测试和排查
}
