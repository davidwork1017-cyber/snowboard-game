/* 按住 W 主动发力。慢的时候单脚蹬，快一点两脚站住蹲起压板、一前一后换小刃，坡上收身往下扑。
   三段共用一条“越快越使不上劲”的加速度曲线，换动作时力不断；力跟着动作一下一下地来。
   输出：S.skateF（沿行进方向的推力 N，rideStep 里用）和 S.drv（动作、相位、力度，发布成 state.pump）。 */
import { clamp, lerp, smooth } from './vec.js';
const curve = (T, x) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return lerp(T[i - 1][1], T[i][1], clamp((x - T[i - 1][0]) / (T[i][0] - T[i - 1][0]), 0, 1)); return T[T.length - 1][1]; };
export function driveStep(sim, S, i, dt) {
  const P = sim.P, A = sim.A, K = P.drive, v = S.sp, down = -S.t.y * S.dir, slope = Math.hypot(S.n.x, S.n.z) / Math.max(0.2, S.n.y); let W = Math.max(i.push, i.crouch), max = 99;
  /* 新手不知道要蹬：几乎停在缓处又按着方向，就替他蹬几脚 */
  if (A.push && !W && i.brake < 0.3 && !i.jump && Math.abs(i.steer) > 0.3) { if (S.mode === 'skate' ? v < K.auto[1] && down < 0.14 : v < K.auto[0] && Math.abs(down) < 0.16) { S.wantT += dt; if (S.wantT > 0.5) { W = 0.7; max = K.auto[1]; } } else S.wantT = 0; } else S.wantT = 0;
  const G = S.guard, see = G ? 1 - Math.max(smooth(0.1, 0.6, G.crowd || 0), smooth(0, 0.6, G.slow || 0)) : 1; // 前面挤、前面断了路，就不使劲
  const wall = S.wallT === undefined ? 1 : smooth(1, 2.6, S.time - S.wallT); // 半管里 W 只管蹲起，不推
  const go = A.drive && W > 0.1 && i.brake < 0.3 && !i.jump && S.popT <= 0 ? W * wall * smooth(0.62, 0.88, S.n.y) * see * smooth(0.45, 0.8, S.bal) * (1 - (S.gut ? S.gut.k : 0)) /* 窄沟里由 walk.js 顺着沟推，这里再使劲就来回荡 */ : 0, D = S.drv;
  D.on += clamp(go - D.on, -K.off * dt, K.up * dt);
  /* 动作：换动作只在一下做完的时候换，不会蹬到一半 */
  const steep = smooth(K.steep[0], K.steep[1], down), want = v < (D.kind === 'skate' ? K.skate[1] : K.skate[0]) && steep < 0.5 ? 'skate' : v > (D.kind === 'tuck' ? K.tuck[0] : K.tuck[1]) || steep >= (D.kind === 'tuck' ? 0.4 : 0.6) ? 'tuck' : 'pump';
  if (D.on > 0.02) {
    if (!D.kind) { D.kind = want; D.ph = 0; }
    const T = D.kind === 'skate' ? lerp(K.period[0], K.period[1], smooth(0, K.skate[1], v)) : K.period[2], p = D.ph + dt / T; D.ph = p % 1;
    if ((p >= 1 || D.kind === 'tuck') && want !== D.kind) { D.kind = want; D.ph = 0; D.side = 0; }
    if (p >= 1 && D.kind === 'pump') D.side = D.side > 0 ? -1 : 1;
    if (D.kind === 'pump' && !D.side) D.side = 1;
  } else if (D.kind && !(W > 0.1)) { D.kind = null; D.ph = 0; D.side = 0; }
  if (D.kind === 'skate' !== (S.mode === 'skate')) { S.mode = S.mode === 'skate' ? 'ride' : 'skate'; S.modeT = 0; sim.emit('skate', { on: S.mode === 'skate' }); }
  if (D.kind === 'skate') S.skateT += dt;
  const w = D.kind === 'skate' ? 0.35 + 0.65 * (D.ph < 0.5 ? Math.PI * Math.sin(2 * Math.PI * D.ph) : 0) : D.kind === 'pump' ? 1 - 0.6 * Math.cos(2 * Math.PI * D.ph) : 1; // 平均都是 1
  D.w += ((D.kind ? w : 0) - D.w) * (1 - Math.exp(-dt / 0.04));
  const a = curve(K.acc, v) + K.dive * smooth(K.slope[0], K.slope[1], down) * smooth(lerp(K.fade[1], K.fade[2], smooth(0.07, 0.26, down)), K.fade[0], v) + K.climb * smooth(0.02, 0.09, -down) * smooth(5, 2.5, v) + K.res * Math.min(K.resMax, S.snowA) * S.loose * smooth(K.resV[1], K.resV[0], v);
  S.skateF = D.on * D.w * a * A.drive * P.body.mass * smooth(max, max - 1.2, v) * clamp(S.aN / (9.81 * S.n.y), 0, 1.2);
  D.crouch = D.kind === 'skate' ? 0.3 : D.kind === 'pump' ? 0.58 - 0.36 * Math.cos(2 * Math.PI * D.ph) : 1;
}
