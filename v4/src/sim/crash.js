/* 摔倒和起身。人和板当作一个刚体：重心、转动惯量，外加头、胸、胯和板头板尾几个会碰雪的点。
   翻滚完全由角动量和接触冲量积分出来；板那一端隔着腿，腿只能扛有限的力，所以会先被压短，再轮到身体着雪。 */
import { V, add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, smooth, tangent, qmul, qvec, qnorm, qrot, qconj, qbasis } from './vec.js';
import { groundNormal } from './ride.js';
import { boardQuat, airBoardQuat, comOf } from './air.js';
import { boardPos, rotvec } from './pose.js';
import { bends } from './guard.js';

/* 碰雪的点：u 沿“板 → 重心”这根轴，x 朝脚尖、z 沿板身。胯和肩有宽度，手臂和膝盖支在外面，所以身体滚起来是一颠一颠的，不是一根圆棍贴着雪滑。
   cap 是手臂、膝盖最多扛几倍体重，超过就软下去，轮到躯干着雪 */
const BODY = [{ u: 0.66, x: 0, z: 0, r: 0.13 }, { u: 0.42, x: 0, z: 0.23, r: 0.13 }, { u: 0.42, x: 0, z: -0.23, r: 0.13 }, { u: -0.04, x: 0, z: 0.16, r: 0.15 }, { u: -0.04, x: 0, z: -0.16, r: 0.15 }, { u: 0.3, x: 0.14, z: 0.58, r: 0.06, cap: 1 }, { u: 0.3, x: 0.14, z: -0.58, r: 0.06, cap: 1 }, { u: -0.34, x: 0.24, z: 0, r: 0.08, cap: 1.6 }], BOARD = [[0, -0.7], [0, 0.7], [0.126, 0], [-0.126, 0]];
const inertia = (P) => { const b = P.body; return [lerp(b.Iflip[1], b.Iflip[0], 0.4), lerp(b.Ispin[1], b.Ispin[0], 0.3), lerp(b.Iflip[1], b.Iflip[0], 0.4)]; };
const spinBy = (I, q, L) => { const l = qrot(qconj(q), L); return qrot(q, V(l.x / I[0], l.y / I[1], l.z / I[2])); }; // 世界系里 I⁻¹·L

export function startCrash(sim, S, kind, impulse, v, why, hit) {
  const { P } = sim, m = P.body.mass, air = S.mode === 'air', sp = len(v), dir = sp > 0.2 ? mul(v, 1 / sp) : V(S.t.x, 0, S.t.z);
  /* 姿态、重心、转速都从上一刻接过来 */
  const q = air ? airBoardQuat(S) : boardQuat(S), c = air ? S.c : comOf(S), p = air ? S.p : boardPos(sim, S);
  let om = air ? S.om || V() : mad(mul(S.n, -S.w), S.t, S.phiV || 0); const ol = len(om), O = P.crash.maxSpin; if (ol > O) om = mul(om, O / ol);
  /* 绊倒那一下的冲量，摊在 trip 秒里施加：卡刃和扎头是雪拽住板，撞击是障碍顶在身上 */
  const up = norm(sub(c, p), S.n); let J = V(), arm = sub(p, c);
  if (kind === 'catch' || kind === 'nosedive') { const h = tangent(dir, S.n, dir); J = mul(h, -m * Math.min(P.crash.trip * sp, 1.7)); }
  else if (hit) { J = hit.J; arm = add(mul(up, hit.up), hit.side || V()); }
  S.crash = { kind, why: why || kind, impulse, dir, speed: sp, t: 0, bounce: 0, side: Math.sign(S.phi) || 1, J, tw: cross(arm, J), dv: hit ? V() : J };
  Object.assign(S, { mode: 'crash', modeT: 0, q, c, p, om, v: { ...v }, legB: qrot(qconj(q), sub(c, p)), air: { on: false }, w: 0, th: 0, dive: 0, hand: 0, launch: false, pushT: 0, held: false, charge: 0, bottom: 0, free: 0, bal: 0.5 });
}

export function crashStep(sim, S, i, dt) {
  const { P, T } = sim, C = P.crash, R = sim.A.rise, k = S.crash, m = P.body.mass, g = P.g, I = inertia(P); k.t += dt;
  const gd = groundNormal(T, S.c.x, S.c.z, 0, -1, 0.5, 0.5), n = gd.n, hp = P.step; let v = V(S.v.x, S.v.y - g * dt, S.v.z), om = S.om;
  if (k.t <= C.tripT + hp) { v = mad(v, k.dv, dt / C.tripT / m); om = add(om, mul(spinBy(I, S.q, k.tw), dt / C.tripT)); }
  /* 接触：逐点施加冲量。摩擦随手脚刨雪逐渐变大，再陡的坡也会停住 */
  const sn = sim._landSnow(S), slope = Math.sqrt(1 - n.y * n.y) / n.y, soft = Math.min(0.5, sn.depth), hard = smooth(8, 10.4, Math.log10(sn.H)) * (1 - smooth(0.02, 0.15, soft)) /* 0 压雪 1 冰 */, mu = lerp(C.mu, C.muIce, hard) + soft * 0.9 + C.muGrow * R.dig * k.t + (k.t > 2.5 ? slope * 0.75 : 0), u = qrot(S.q, norm(S.legB, V(0, 1, 0))), bx = tangent(qrot(S.q, V(1, 0, 0)), u), bz = cross(bx, u), rest = lerp(C.bounce, 0, smooth(0.02, 0.2, soft));
  const gap = (q) => (q.y - T.height(q.x, q.z)) * n.y, vIn = -dot(v, n); let touch = 0, low = 0, pen = 0, legMax = 0;
  const push = (r, e, fr, cap, edge) => { // r 是接触点相对重心
    const vp = add(v, cross(om, r)), vn = dot(vp, n); if (vn >= 0) return 0; const rn = cross(r, n), K = 1 / m + dot(rn, spinBy(I, S.q, rn)); let j = Math.min(-(1 + (vn < -1.5 ? e : 0)) * vn / K, cap);
    const vt = mad(vp, n, -vn), vl = len(vt); let Jv = mul(n, j); if (vl > 0.02) { if (edge) { const a = Math.abs(dot(vt, edge)) / vl; fr *= lerp(1, 0.25, a); } /* 板顺着滑没什么阻力，横过来刃会啃住雪 */ const d = mul(vt, -1 / vl), rd = cross(r, d), Kd = 1 / m + dot(rd, spinBy(I, S.q, rd)); Jv = mad(Jv, d, Math.min(fr * j, vl / Kd)); }
    v = mad(v, Jv, 1 / m); om = add(om, spinBy(I, S.q, cross(r, Jv))); return j;
  };
  const bzv = qrot(S.q, V(0, 0, 1)); k.on = 0;
  const legF = (k.kind === 'land' ? 0.5 : 1) * C.legF * m * g * dt * smooth(0.36, 0.55, len(S.legB)) + 0.4 * m * g * dt; // 腿越屈越没劲，压到底就只剩关节那点力
  for (let it = 0; it < 2; it++) {
    for (const b of BODY) { const r = add(mul(u, b.u), add(mul(bx, b.x), mul(bz, b.z))), d = gap(add(S.c, r)) - b.r + soft * 0.25; if (d < 0.01) { touch = 1; push(mad(r, n, -b.r * 0.8), rest, mu, b.cap ? b.cap * m * g * dt * 1.5 : Infinity); if (!it && !b.cap) low = Math.max(low, -d); } }
    for (const [x, z] of BOARD) { const r = sub(qrot(S.q, V(x, 0, z)), qrot(S.q, S.legB)), d = gap(add(S.c, r)) + soft * 0.3; if (d < 0.005) { legMax += push(r, 0, lerp(C.edge, C.edgeIce, hard) + soft, legF / 2, bzv); if (!it) pen = Math.max(pen, -d); } }
  }
  if (touch && vIn > 1.5 && k.bounce < 6 && k.t - (k.lastB ?? -1) > 0.12) { k.bounce++; k.lastB = k.t; sim.emit('thud', { v: vIn }); }
  const sp = len(v); k.on = touch || legMax > 0 ? 1 : 0; if (touch && sp > 1e-6) v = mul(v, Math.max(0, 1 - (0.02 + C.plough * soft) * sp * dt)); // 粉雪：身体犁进去，越快越挡
  let c = mad(S.c, v, dt); if (low > 0.02) c = mad(c, n, Math.min(low - 0.02, 2.4 * dt)); // 陷进雪里的部分慢慢顶出来
  /* 人会用手臂和背顶住，不让自己倒栽过去：头快低过板的时候有一股有限的力矩往回扳。做空翻摔下来的本来就倒着，也是靠它翻回来 */
  { const cu = dot(u, n), w = smooth(0.35, -0.35, cu) * (touch || legMax > 0 ? 1 : 0.35); if (w > 0) { let ax = norm(cross(u, n), S.t), out = dot(om, ax); if (out < -2) { ax = mul(ax, -1); out = -out; } /* 已经在往那边翻，就顺势翻过去 */ om = mad(om, ax, clamp(5 - out, 0, C.brace * w * dt)); } }
  /* 滑停过程中自己把姿势调整成侧躺、板横在坡上：有限的力矩，不是直接摆过去 */
  const calm = smooth(4.5, 1, sp) * (touch ? 1 : 0), drag = (touch ? lerp(0.9, 1.8, smooth(0.05, 0.4, soft)) + 0.45 * k.t : 0.3) + 3 * calm; om = mul(om, Math.exp(-dt * drag));
  if (calm > 0) { const e = rotvec(qmul(lieQuat(S, n), qconj(S.q))), a = mad(mul(e, 14), om, -6), l = len(a), lim = 16 * calm; om = mad(om, a, dt * Math.min(1, lim / (l || 1))); }
  const ol = len(om); if (ol > C.maxSpin) om = mul(om, C.maxSpin / ol);
  S.q = qnorm(qmul(qvec(mul(om, dt)), S.q)); S.om = om; S.v = v; S.c = c; S.n = n; S.sp = sp;
  S.phi *= 1 - 3 * dt; S.zeta *= 1 - 3 * dt; S.phiV = S.zetaV = 0;
  /* 腿：雪把板往上顶就缩短，松开了再慢慢伸回半屈 */
  let l = S.legB; if (pen > 0.01) l = mad(l, qrot(qconj(S.q), n), -Math.min(pen, 9 * dt)); k.up = touch ? Math.max(0, (k.up || 0) - dt) : legMax > 0 ? Math.min(0.6, (k.up || 0) + dt) : k.up || 0; /* 只有板着雪、人还直挺挺立着：腿没劲了，往一侧坐到雪上，不会一路“站”着滑下去 */ const sit = smooth(0.03, k.kind === 'land' ? 0.16 : 0.3, k.up), tgt = V(k.side * -0.3 * sit, lerp(C.legRest, 0.22, sit), 0), e = sub(tgt, l), el = len(e); l = mad(l, e, Math.min(1, (pen > 0.01 ? 0.3 : 1.6) * dt / (el || 1))); { const L = len(l); if (L > 1.02) l = mul(l, 1.02 / L); else if (L < 0.3) l = mul(norm(l, V(0, 1, 0)), 0.3); }
  S.legB = l; S.p = sub(S.c, qrot(S.q, l));
  /* 什么时候爬起来：写实档要等停稳；休闲、标准档滑慢了就借着势头把板甩到下面站起来，按着任意键更急 */
  const want = R.v > 1 && (i.steer || i.jump || i.crouch || i.push || i.flip) ? 1 : 0, vUp = R.v + R.grow * Math.max(0, k.t - R.min) + 1.2 * want;
  if (k.t > R.min * (1 - 0.35 * want) && ((sp < vUp && ol < (R.v > 1 ? 4.5 : 1.6) && touch) || k.t > C.maxTime)) startGetup(sim, S, n, want);
}

function lieQuat(S, n) { // 侧躺：板底朝下坡，板身横在坡上
  let d = tangent(V(0, -1, 0), n, V(0, 0, -1)); const f0 = qrot(S.q, V(0, 0, -1)); if (n.y > 0.998) d = tangent(V(S.crash.dir.x, 0, S.crash.dir.z), n, V(0, 0, -1));
  let f = norm(cross(n, d)); if (dot(f, f0) < 0) f = mul(f, -1); const up = norm(add(mul(d, -0.94), mul(n, 0.34))), r = norm(cross(f, up)); return qbasis(r, up, mul(f, -1));
}

function startGetup(sim, S, n, hurry) {
  const f = qrot(S.q, V(0, 0, -1)), d = tangent(V(0, -1, 0), n, V(0, 0, -1)); let t = norm(cross(n, d)); if (n.y > 0.999) t = tangent(f, n); if (dot(t, f) < 0) t = mul(t, -1);
  // 还在往下滑：板转到滑行方向上站起来，速度接着用
  const vt = mad(S.v, n, -dot(S.v, n)), v0 = len(vt), go = v0 > 1.2 && sim.A.rise.v > 1; if (go) { t = mul(vt, 1 / v0); if (dot(t, f) < 0) t = mul(t, -1); }
  // 站起来的位置避开障碍
  let x = S.p.x, z = S.p.z; for (let r = 0; r < 24 && sim._around(x, z, 0.75).length; r++) { const a = r * 2.4, d2 = 0.35 * Math.sqrt(r + 1) * 1.6; x = S.p.x + Math.cos(a) * d2; z = S.p.z + Math.sin(a) * d2; }
  S.up = { q0: S.q, p0: S.p, c0: S.c, x, z, t, D: sim.A.rise.up * (hurry ? 0.8 : 1), vx: go ? vt.x : 0, vz: go ? vt.z : 0, sx: 0, sz: 0, go }; S.mode = 'getup'; S.modeT = 0; S.v = go ? vt : V(); S.sp = go ? v0 : 0; sim.emit('getup', { crash: S.crash.kind });
}
/* 站起来。还有速度时起点和终点一起顺着坡往前走（坐在板后跟上滑着站起来），站稳那一刻速度直接接给滑行 */
export function getupStep(sim, S, dt) {
  const { P, T } = sim, u = S.up, D = u.D, ramp = (a, b) => { const t = clamp((S.modeT / D - a) / (b - a), 0, 1); return [t * t * (3 - 2 * t), 6 * t * (1 - t) / (b - a) / D]; }, [k, dk] = ramp(0, 0.66), [kc, dkc] = ramp(0.26, 1), /* 先撑着地把板收到身下放平，人还是坐着的，然后才站直 */ DEG = Math.PI / 180; let v = Math.hypot(u.vx, u.vz);
  if (v > 0) {
    const e = 0.6, x = u.x + u.sx, z = u.z + u.sz, ux = u.vx / v, uz = u.vz / v, s = (T.height(x + ux * e, z + uz * e) - T.height(x - ux * e, z - uz * e)) / (2 * e); v = clamp(v + P.g * (-s / Math.sqrt(1 + s * s) - 0.28) * dt, 0, 9);
    const nx = u.sx + ux * v * dt, nz = u.sz + uz * v * dt; if (v < 0.05 || sim._around(u.x + nx + ux * 0.4, u.z + nz + uz * 0.4, 0.3).some((o) => !bends(P, o))) v = 0; else { u.sx = nx; u.sz = nz; } u.vx = ux * v; u.vz = uz * v;
  }
  const s = sim._fresh(); sim._put(s, u.x + u.sx, u.z + u.sz, Math.atan2(u.t.x, -u.t.z), 0); const dn = dot(cross(s.t, s.n), V(0, -1, 0)); s.th = s.n.y < 0.996 && !u.go ? -Math.sign(dn) * 9 * DEG : 0;
  const q1 = boardQuat(s), p1 = boardPos(sim, s), c1 = comOf(s); if (!u.r) { u.r = rotvec(qmul(q1, qconj(u.q0))); u.q1 = q1; u.y0 = p1.y; }
  const mv = V(u.sx, p1.y - u.y0, u.sz), pa = add(u.p0, mv), ca = add(u.c0, mv), my = v > 0 ? (p1.y - (u.yl ?? p1.y)) / dt : 0; u.yl = p1.y; // 起点跟着一起平移
  S.q = qnorm(qmul(qvec(mul(rotvec(qmul(q1, qconj(u.q1))), k)), qmul(qvec(mul(u.r, k)), u.q0))); S.p = mad(pa, sub(p1, pa), k); S.p.y = Math.max(S.p.y, T.height(S.p.x, S.p.z)); S.c = mad(ca, sub(c1, ca), kc); S.om = mul(u.r, dk); S.n = s.n;
  S.v = add(V(u.vx, my, u.vz), mul(sub(c1, ca), dkc)); S.sp = v;
  if (S.modeT >= D) { const look = { ...S.look }, sgn = u.vx * u.t.x + u.vz * u.t.z < 0 ? -1 : 1; sim._put(S, u.x + u.sx, u.z + u.sz, Math.atan2(u.t.x, -u.t.z), sgn * v); S.dir = sgn; S.look = look; S.th = s.th; S.mode = 'ride'; S.modeT = 0; S.up = null; S.graceT = 1.2; S.crash = null; S.leg0 = S.h; }
}
