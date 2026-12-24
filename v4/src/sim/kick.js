/* 冲向跳台时看看是不是太快：照现在的速度滑到台口、跳出去，落点会不会过了落坡末端。
   只读地形和速度，不碰滑行；结果写进 S.fast（发布成 state.fast），变化时发 fast 事件 { on }。提示只在雪面上、离台口还来得及减速时给。 */
const K = { far: 60, wide: 4, late: 1.1, gone: 0.35, over: 2, back: 6, keep: 0.25, pop: 0.8, drag: 0.07, air: 0.0042, push: 0.3 };
/* far 台口前多远开始看 m；wide 对着台口的左右余量 m；late 离台口不到这么久就不再新给 s（按了也来不及）；gone 到台口前这么久收掉 s；
   over 预测过末端这么多米才提示，回到末端以内才收，免得一闪一闪；keep 合适了多久才收 s；back 量台面坡度的长度 m；pop 离地时平均蹬出来的速度 m/s；drag / air / push 雪阻、风阻、按 W 的推力（按实测落点拟合） */

/* 从台口前 m 米（负数）、速度 v 出发，落点离台口多远 */
export function reach(T, g, k, m, v, W) {
  const H = (s) => T.height(k.x + k.dx * s, k.z + k.dz * s), e = -0.3; let E = v * v / 2 + g * H(m), s = m, u = v;
  while (s < e) { const d = Math.min(1, e - s); s += d; E -= d * (K.drag * g + K.air * u * u - W * K.push); u = Math.sqrt(Math.max(1, 2 * (E - g * H(s)))); }
  const h0 = H(e), a = (h0 - H(e - K.back)) / K.back, c = 1 / Math.hypot(1, a), vh = u * c - K.pop * a * c, vy = u * a * c + K.pop * c; let t = 0.2;
  for (; t < 4; t += 0.03) if (h0 + vy * t - g * t * t / 2 < H(e + vh * t)) break; return e + vh * t;
}
export function fastStep(sim, S, W, brake) {
  const L = sim.T.meta && sim.T.meta.kickers; if (!L) return; const v = Math.hypot(S.v.x, S.v.z), t0 = S.time; let on = false, near = false;
  if (brake < 0.1) S.fastW = W; // 刹车那会儿仍按刚才按没按 W 来算，不然一松刹车又提示
  if ((S.mode === 'ride' || S.mode === 'skate' || (S.mode === 'air' && S.fast)) && v > 6 && !S.finished) for (const k of L) {
    const x = S.p.x - k.x, z = S.p.z - k.z, m = x * k.dx + z * k.dz; if (m > -0.5 || m < -K.far) continue; const f = (S.v.x * k.dx + S.v.z * k.dz) / v; if (f < 0.85) continue;
    const y = z * k.dx - x * k.dz, vy = S.v.z * k.dx - S.v.x * k.dz, t = -m / (v * f); if (Math.abs(y) > K.wide + 0.12 * -m || Math.abs(y + vy * t) > K.wide + 0.1 * -m /* 还能摆正 */ || t < (S.fast ? K.gone : K.late)) continue;
    near = true; on = S.mode === 'air' /* 颠了一下：先不变 */ || reach(sim.T, sim.P.g, k, m, S.sp, S.fastW || 0) > k.land + (S.fast ? 0 : K.over); break;
  }
  if (on) S.fastT = t0; if (!on && S.fast && near && t0 - S.fastT < K.keep) return; // 刚合适不到一会儿：等稳了再收
  if (on !== !!S.fast) { S.fast = on; sim.emit('fast', { on }); }
}
