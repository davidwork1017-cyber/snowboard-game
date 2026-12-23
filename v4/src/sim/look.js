/* 视线方向：yaw 0 = 朝 -z，向 +x 为正；pitch 向上为正。
   滑行看弯内和前方目标，空中看落点。目标经二阶临界阻尼滤波并限速，输出一阶、二阶都连续。 */
import { clamp, smooth, wrap, lerp } from './vec.js';

export function lookStep(sim, S, dt) {
  const C = sim.P.look, T = sim.T, K = S.look, p = S.p, eye = S.p.y + 1.5; let x, y, z;
  if (S.tick % 8 === 0 || K.ty === undefined) { // 目标 30 Hz 更新，滤波 240 Hz
    const sp = Math.hypot(S.v.x, S.v.z);
    if (S.mode === 'air' && S.pred) { x = S.pred.x; y = S.pred.y; z = S.pred.z; }
    else {
      const f = S.t, hv = sp > 1.2 ? Math.atan2(S.v.x, -S.v.z) : Math.atan2(f.x * S.dir, -f.z * S.dir), hold = smooth(0.8, 2, sp);
      const turn = S.mode === 'ride' && sp > 1 ? clamp((S.aP || 0) / Math.max(sp, 4) * C.ahead, -C.maxYaw, C.maxYaw) : 0;
      let yaw = hv + turn * hold; const d = Math.max(7, sp * 1.25), g = sim.lookTarget;
      if (g) { // 下一道门或自动驾驶的目标点
        const dx = g.x - p.x, dz = g.z - p.z, dist = Math.hypot(dx, dz), e = wrap(Math.atan2(dx, -dz) - hv);
        yaw = hv + lerp(wrap(yaw - hv), clamp(e, -C.maxYaw, C.maxYaw), 0.65 * smooth(90, 35, dist) * smooth(1, 5, dist) * smooth(1.9, 1.1, Math.abs(e)));
      }
      x = p.x + Math.sin(yaw) * d; z = p.z - Math.cos(yaw) * d; y = T.height(x, z) + 0.6;
      K.dist = d;
    }
    const dx = x - p.x, dz = z - p.z, l = Math.max(0.8, Math.hypot(dx, dz));
    K.ty = Math.atan2(dx, -dz); K.tp = clamp(Math.atan2(y - eye, l), -1.25, 0.9);
    if (S.mode === 'crash') { K.ty = K.yaw || 0; K.tp = -0.25; }
  }
  const w = C.freq, st = (v, a, e, lim) => clamp(v + (w * w * e - 2 * w * v) * dt, -lim, lim);
  K.vy = st(K.vy, 0, wrap(K.ty - K.yaw), C.maxRate); K.yaw = wrap(K.yaw + K.vy * dt);
  K.vp = st(K.vp, 0, K.tp - K.pitch, C.maxRate * 0.7); K.pitch += K.vp * dt;
}
