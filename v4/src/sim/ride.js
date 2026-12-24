/* 贴雪滑行：腿部悬挂、平衡控制器、分段板刃受力。全部在“板头坐标系”里算：
   t = 板头方向（贴坡面），n = 坡面法线，r = t × n（板的右侧）。倒滑时沿 t 的速度为负。 */
import { V, add, mul, mad, dot, cross, len, norm, clamp, lerp, smooth, wrap, tangent, rot } from './vec.js';
import { DEG } from './params.js';
import { shape } from './input.js';
import { guardStep } from './guard.js';
import { snowOf, SNOW_KEYS, contact, edgeFor, speedMu } from './snow.js';

/* 按表插值 */
const along = (T, x) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return lerp(T[i - 1][1], T[i][1], clamp((x - T[i - 1][0]) / (T[i][0] - T[i - 1][0]), 0, 1)); return T[T.length - 1][1]; };

/* 地面法线：沿运动方向和横向各取两点。前方突然下坠（台口、崖边）时板不会跟着折下去，用后半段的坡度 */
export function groundNormal(T, x, z, dx, dz, d = 0.55, w = 0.32) {
  const h0 = T.height(x, z), hf = T.height(x + dx * d, z + dz * d), hb = T.height(x - dx * d, z - dz * d);
  const hr = T.height(x - dz * w, z + dx * w), hl = T.height(x + dz * w, z - dx * w);
  const sb = (h0 - hb) / d, sf = (hf - h0) / d, drop = sb - sf;
  const g = (sb + sf) / 2 + Math.max(0, drop - 0.16) / 2, q = (hr - hl) / (2 * w);
  const gx = g * dx - q * dz, gz = g * dz + q * dx, l = 1 / Math.sqrt(1 + gx * gx + gz * gz);
  // 坑里板两端搭住，中间悬空
  return { n: V(-gx * l, l, -gz * l), h: h0 + 0.7 * Math.max(0, (hf + hb) / 2 - h0 - 0.01), sb, sf };
}
const heading2 = (v, t) => { const l = Math.hypot(v.x, v.z); if (l > 0.8) return [v.x / l, v.z / l]; const m = Math.hypot(t.x, t.z) || 1; return [t.x / m, t.z / m]; };

export function sampleSnow(sim, S, dt) { // 雪面参数随板走过平滑过渡，避免分区边界上受力突跳
  const s = sim.T.surface(S.p.x, S.p.z, sim._surf), w = sim.wx, sn = snowOf(sim.P, s, w.fresh, w.tempC);
  S.surf = s.type;
  if (!S.sn) { S.sn = sn; return; }
  const k = 1 - Math.exp(-dt / 0.07);
  for (const q of SNOW_KEYS) S.sn[q] = q === 'H' || q === 'S' ? Math.exp(lerp(Math.log(S.sn[q] + 1), Math.log(sn[q] + 1), k)) - 1 : lerp(S.sn[q], sn[q], k);
}

/* 贴雪动作期间的骑手：肯压得更深、不收着转角。力还是雪面给，给不出就倒不下去 */
function moveAssist(sim, mg) {
  const A = sim.A, o = { ...A }; /* 每步从头取：沿用旧对象的话，上一个动作留下的 gwall 会混进来 */ if (mg.aim) { o.avoid = 0; return o; } if (mg.flat) { o.fall = 0; return o; } if (!mg.g) return o;
  o.gmax = o.gwall = mg.g; o.trav = 0; o.leanAcc = Math.max(A.leanAcc * 1.5, 22); o.lean = A.lean * 1.2; o.hold = A.hold * 2; o.rmin = Math.min(A.rmin, mg.loop ? 4.5 : 7); o.feel = Math.max(A.feel, 0.7); o.grip = Math.max(A.grip, 0.9); o.bal = Math.max(A.bal, 16); return o;
}
const br0 = (inp) => inp.brake > 0.2;
export function rideStep(sim, S, inp, dt) {
  const { P, T } = sim, mg = S.mg, A = mg ? moveAssist(sim, mg) : sim.A, B = P.body, BD = P.board, m = B.mass, g = P.g, W = BD.waist, L = BD.effEdge;
  /* ---------- 地面 ---------- */
  const [dx, dz] = heading2(S.v, S.t), gd = groundNormal(T, S.p.x, S.p.z, dx, dz);
  const wall = S.lipT > 0 && S.pushT > 0 && S.n.y < 0.75, k = wall && gd.n.y > S.n.y ? 0 : 1 - Math.exp(-dt / (!wall && (S.free > 0 || S.launch || S.pushT > 0) ? 0.2 : 0.028)); // 出沿前那一蹬始终顺着墙面，不跟着平台转平
  // 悬空时板不会立刻贴着下坠的地形转
  S.n = norm(V(lerp(S.n.x, gd.n.x, k), lerp(S.n.y, gd.n.y, k), lerp(S.n.z, gd.n.z, k)));
  const n = S.n; S.t = tangent(S.t, n); let t = S.t;
  sampleSnow(sim, S, dt);
  const gn = g * n.y;

  /* ---------- 腿：悬挂 + 蹬伸 ---------- */
  const vn = dot(S.v, n), cphi = Math.cos(S.phi) * Math.cos(S.zeta);
  const crouch = Math.max(lerp(inp.crouch, S.drv.crouch, clamp(S.drv.on, 0, 1)) * 0.95, S.held || S.popT > 0 ? 1 : 0, S.charge, mg && mg.low || 0, inp.brake * 0.35, P.flow.rise * Math.min(1, 1.4 * Math.abs(S.phi)));
  const tgt = lerp(B.legStand, B.legCrouch, crouch);
  S.leg0 += clamp(tgt - S.leg0, -2.2 * dt, 1.7 * dt); // 主动屈伸速度有限
  const hs = above(S, gd.h), h = hs + S.pen; // 质心到板底
  S.pump = inp.crouch > 0.5 ? Math.min(1, (S.pump || 0) + 3 * dt) : Math.max(0, (S.pump || 0) - 1.5 * dt); // 蹲过之后主动蹬起：肌肉顶住过载把身体送上去，在弧面上就是“泵”
  const ks = (2 * Math.PI * B.legFreq) ** 2 * (1 + (inp.crouch > 0.5 || br0(inp) ? 0 : B.pump * S.pump)), cs = 2 * B.legDamp * Math.sqrt(ks), hWant = S.leg0 * cphi;
  // 屈伸和换刃时质心高度的变化也受体重限制：往下收不能快过自由落体的一部分，否则板会飘起来
  if (S.hT === undefined) { S.hT = h; S.hV = 0; }
  const hV0 = S.hV; S.hV = clamp(hV0 + clamp(90 * (hWant - S.hT) - 17 * hV0, -lerp(0.42, P.snap.press, smooth(0, 0.07, B.legMax * cphi - h) * clamp(A.snap * Math.min(1, Math.abs(inp.steer) * 2) * (inp.steer - S.twS) * Math.sign(inp.steer) * (inp.steer * S.phi >= 0 ? 1.5 : 0), 0, 1) * (1 - br0(inp))) * gn, 5.5) * dt, -2.2, 0.9); S.hT += S.hV * dt; const h0 = S.hT, hA = (S.hV - hV0) / dt;
  let aN; // 雪面法向支持力 / 质量
  if (S.pushT > 0) { // 蹬伸
    S.pushT -= dt; const vd = (S.popV || P.push.speed) * S.pushK, room = B.legMax * cphi - h, done = vn >= vd || room < 0.015 * B.legMax || S.pushT <= 0; // 先刹住下蹲的势头，再蹬到目标速度
    aN = room > 0 ? (wall ? Math.max(gn, S.wallN || 0) : gn) /* 弧面上本来就要的向心力另算 */ + Math.max((wall ? P.lip.accel : P.push.accel) * (0.5 + 0.5 * S.pushK), vd * vd / (2 * Math.max(0.05, room))) + Math.max(0, -vn) * P.push.arrest : 0;
    if (done) { if (vn > 0.3) S.v = mad(S.v, n, P.push.pop * S.pushK); S.pushT = 0; S.hT = h; S.leg0 = B.legMax; S.hV = 0; S.launch = true; aN = 0; }
  } else { // 半隐式弹簧阻尼：用步末的速度和位置算力，刚度再大也不发散
    const Dm = cs + ks * dt; aN = S.launch ? 0 : (gn + hA + ks * (h0 - h) + cs * S.hV - Dm * vn + Dm * dt * gn) / (1 + Dm * dt);
  }
  if (!wall) S.wallN = aN;
  const aMax = Math.sqrt(Math.max(0, (A.leg * g) ** 2 - Math.min(S.aF * S.aF, (A.leg * g) ** 2 * 0.6)));
  { const c = Math.max(B.soft * g, gn + 1.15 * Math.min(0, vn) ** 2 / (2 * Math.max(0.04, h - B.legMin * cphi))); /* 剩下的行程里刚好停住要多大的力 */ if (aN > c && S.pushT <= 0) aN = lerp(aN, c + B.give * (aN - c), A.soak * smooth(B.legMin, B.legMin + 0.05, h)); } // 还有行程时顺着压下去，把峰值摊平
  aN = clamp(aN, 0, aMax); if (h > B.legMax * cphi + 0.03 || S.gap > 0.02 + 0.6 * S.pen) aN = 0; // 腿到头了，或者板还悬在雪面上方
  S.free = aN <= 0.02 * g ? S.free + dt : 0;
  const N = aN * m;
  S.aN += (aN - S.aN) * (1 - Math.exp(-dt / 0.03));
  const Nf = Math.max(S.aN, 0.35 * gn), load = clamp(aN / gn, 0, 1);

  /* ---------- 切向速度分解（用半步后的朝向，二阶精度） ---------- */
  const G = V(0, -g, 0), gt = mad(G, n, gn); // 重力的切向部分
  let vT = mad(mad(S.v, n, -vn), gt, dt);
  const tm = rot(t, n, -S.w * dt / 2), r = cross(tm, n); // 右转为正：绕 n 顺时针
  let vt = dot(vT, tm), vr = dot(vT, r); const sp = Math.hypot(vt, vr);
  if (vt * S.dir < -0.12 * sp - 0.15 || (sp < 0.4 && !S.esc && S.dir < 0 && inp.brake < 0.1 && Math.abs(vt) < 0.1)) S.dir = vt < 0 ? -1 : 1;
  const D = S.dir, beta = sp > 0.3 ? Math.atan2(vr, vt * D) : 0, gr = dot(G, r);

  /* ---------- 人的意图 → 目标侧向力 ---------- */
  const sn = S.sn, react = 1 - Math.exp(-dt * 9);
  /* 半管里（刚离开过陡墙）仍用原来那套慢一点的倾身和立刃：过弧面时反应太快，过载会冲高，还容易贴着沿口滑出去 */
  const flat = smooth(0.62, 0.88, n.y) * (S.wallT === undefined ? 1 : smooth(A.wallMem || 1, (A.wallMem || 1) * 2.6, S.time - S.wallT)), fq = flat * (1 - S.brk), leanK = lerp(A.lean0 || 1.15, A.lean, fq), leanAcc = lerp(A.leanWall, A.leanAcc, fq);
  S.steer += (shape(P, S, inp, dt, A.key, flat) - S.steer) * (1 - Math.exp(-dt * P.keys.follow)); S.brk += (inp.brake - S.brk) * react;
  const moving = smooth(0.7, 2.4, sp), br = S.brk;
  // 雪面能给多大侧向力（按约 50° 刃角估），辅助会把动作收在这个范围内
  const capA = S.capA += (contact(P, sn, Math.max(S.aN, 0.5 * g) * m / L, L, 50 * DEG, W, sp).cap / m - S.capA) * (1 - Math.exp(-dt / 0.1));
  // 侧切弧比人扛得住的弧更紧时（速度超过 √(g·Rsc) ≈ 9 m/s 必然如此），板头板尾跟不上轨迹，整条弯是带一点搓的漂弯：可用的侧向力往动摩擦靠
  const over = S.over2 = smooth(0.25, 0.8, 1 - (Math.abs(S.aP) || 1) * BD.sidecut * Math.cos(S.th) / Math.max(sp * sp, 1)) * smooth(9, 20, sp) * (1 - S.loose);
  const down = norm(gt, tm), slope = len(gt) / g, ld = sp > 0.8 ? norm(add(mul(tm, vt), mul(r, vr)), tm) : mul(tm, D), ang = Math.atan2(-dot(cross(ld, down), n), dot(ld, down)); // 行进方向到下坡方向的有号角，右为正
  // 低速时弯不能比刃走得出的弧还紧，不然全程搓雪，坡给的加速全耗掉、一直慢下去；往坡下拐时不限，好尽快回到滚落线
  const quick = lerp(A.quickWall ?? A.quick, A.quick, flat) * smooth(0.6, 0.9, n.y); // 半管墙、陡壁上不抢着立刃：那里坡面自己会把人甩回来，抢了反而贴着沿口滑出管外
  const free = inp.analog ? 1 : smooth(2.2, 4, S.keyT); // 这两条限制是替键盘收着的：手柄推多少给多少，键盘按着不放超过两秒，说明就是要横过去，也慢慢放开
  const rHard = lerp(3.1, inp.analog ? 3.1 : A.rmin, smooth(-0.15, 0.35, -ang * Math.sign(S.steer)) * smooth(0.06, 0.14, slope));
  const gm = lerp(A.gwall || A.gmax, A.gmax, smooth(0.6, 0.92, n.y)); // 墙面上给足侧向力，不然上不到沿口
  const soft = lerp(1, (along(P.depth.turn, sn.depth) * sn.turn) ** (lerp(1, 0.5, smooth(12, 20, sp)) * lerp(0.25, 1, smooth(0.87, 0.96, n.y))), smooth(3, 8, sp)); // 雪越厚越难拐；快起来板浮着，差别小一些；陡坡上要靠转弯控速，也收小
  let aStar = S.steer * D * soft * Math.min(gm * g * (1 - 0.35 * inp.crouch) * (1 - 0.28 * S.loose) * (1 - BD.drift * over), sp * sp / lerp(rHard, lerp(7.5, 3.6, smooth(0.15, 0.5, gr * S.steer * D / g)), S.loose)) * (1 - 0.75 * br); // 粉雪里往坡下拐时，身子一扔板就能拧过去，弯可以更小
  if (br > 0.05 && sp > 0.4 && Math.abs(beta) > 0.25) aStar -= Math.sign(vr) * br * 6.5 * Math.abs(Math.sin(beta)) * moving;
  // 一直按着转向：转到还能靠坡度滑得动的最横角度就停住，不会拐上山停死。缓坡、软雪里这个角度小一些
  const run = Math.acos(clamp((sn.mu + 0.05 + 0.13 * S.loose) / Math.max(slope, 0.01), 0.12, 0.95)), hold0 = Math.min(lerp(A.travMax, Math.max(A.travMax, 74 * DEG), free), Math.acos(clamp((sn.mu + 0.05 + (0.2 * A.glideK - 0.07) * S.loose + A.glide * (1 + P.keys.slow * smooth(P.keys.slowV[1], P.keys.slowV[0], sp)) * (1 - free)) / Math.max(slope, 0.01), 0.12, 0.95)));
  if (A.trav && slope > 0.05 && ang * S.steer < 0) aStar *= 1 - A.trav * smooth(hold0, hold0 + 26 * DEG, Math.abs(ang) + 0.3 * Math.abs(S.aP) / Math.max(sp, 3)) * smooth(0.05, 0.12, slope);
  { const k = lipEdge(sim, S); if (k > 0.01) { const q = Math.sign(-(S.lipO.x * r.x + S.lipO.z * r.z)) || 1, a = q * Math.max(P.lip.back * g + P.lip.brake * (1 + 2.5 * smooth(0.1, 0.7, S.lipD)) * Math.max(0, S.lipV), aStar * q); /* 贴着凹墙沿口横着滑：眼睛看得见沿口，不会再往外拐，板头往管里放 */ aStar = lerp(aStar, a, k); } } // 往外冲的速度够就不管，那是要起飞
  /* 松着手、已经横过头往坡上滑了：半秒后自己慢慢把板头放回坡下。冲上小包顶、半管墙面、窄沟里来回荡、按着 W 时都不管 */
  const idle = Math.abs(S.steer) < 0.05 && br < 0.05 && !S.held && !mg && inp.crouch < 0.1 && !(inp.push > 0);
  S.upT = idle && !S.gut && slope > 0.06 && n.y > 0.88 && Math.abs(ang) > 86 * DEG && sp > 3 ? Math.min(1.5, (S.upT || 0) + dt) : Math.max(0, (S.upT || 0) - 3 * dt);
  if (S.upT > 0.4 && idle) aStar += D * Math.sign(ang) * smooth(0.4, 1, S.upT) * Math.min(1, A.fall) * Math.min(0.3 * g, sp * sp / 4);
  { const b = guardStep(sim, S, inp, aStar * D, idle ? ang : null, slope) * D; /* 避让按行进方向分左右，倒滑时和板的左右相反 */ aStar = clamp(aStar + b * (S.held ? 0.8 : 1), -1.25 * A.gmax * g, 1.25 * A.gmax * g); S.avoid = b; } // 看路避让
  // 松手一会儿后，骑手把刃放平一点，不再把侧向重力全顶住：人和板慢慢被重力带向滚落线
  const eff = Math.max(Math.abs(S.steer), Math.min(1, Math.abs(S.avoid) / (0.5 * A.gmax * g))); // 玩家的舵和避让里大的那个：避让时也要真的转弯
  S.relax = eff < 0.05 && br < 0.05 && !S.held ? Math.min(1, (S.relax || 0) + dt / 0.6) : 0;
  let aNeed = aStar - gr * (1 - 0.22 * S.relax * Math.min(1, 0.3 + A.fall)); // 立在坡上本来就要抵掉的侧向重力
  const lim = lerp(0.92, 1.15, br) * capA; if (Math.abs(aNeed) > lim) aNeed = lerp(aNeed, Math.sign(aNeed) * lim, A.grip);
  // 过雪包顶时雪面几乎不托人，这时不会趁机把身体放得更倒，按平稳时的支持力估
  const Nl = Math.max(S.aN, lerp(0.35, 0.9, A.feel) * gn);
  let phiRef = clamp(Math.atan2(aNeed, mg && mg.edge ? Math.min(Nl, 1.02 * gn) : Nl), -B.maxLean, B.maxLean);
  // 感觉到刃在打滑、撑不住现在的倾角，就收一点身子
  const phiF = Math.atan2(S.aF, Nf), short = Math.abs(S.phi) - Math.abs(phiF);
  if (S.phi * phiF >= 0 || Math.abs(phiF) < 0.1) phiRef = lerp(phiRef, phiF, A.feel * smooth(0.1, 0.4, short) * smooth(0.6, 0.9, Math.abs(S.aF) / S.capNow) * (Math.abs(phiRef) > Math.abs(phiF) ? 1 : 0));

  phiRef *= 1 - 0.6 * A.feel * smooth(0.6, 0.15, S.bal); // 站不稳了就先立起来

  /* ---------- 倾身：倒立摆 ---------- */
  const wl = B.leanFreq * leanK, ell = Math.max(0.6, h);
  const grav = (aN * Math.sin(S.phi) - S.aFr * Math.cos(S.phi)) / ell;
  const hold = A.hold * (1 + 2 * smooth(5, 1.5, S.sp)), auth = (hold + (leanAcc - hold) * smooth(0, 0.35, S.bal)) * (0.35 + 0.65 * load) + B.copLat * Math.max(0, aN - g) / ell;
  const u = clamp(wl * wl * (phiRef - S.phi) - 2 * wl * S.phiV - grav, -auth, auth);
  S.bal = clamp(S.bal + (A.steady || 0) * (1 - S.bal) * dt + (B.leanRecover * smooth(3.5, 0.5, Math.abs(u)) - Math.max(0, Math.abs(u) - hold)) / lerp(A.balWall || A.bal, A.bal, flat) * dt, 0, 1);
  const lay = mg && mg.lay; if (lay) { const a = clamp(144 * (lay.phi - S.phi) - 24 * S.phiV, -45, 45); S.phiV += a * dt; S.bal = Math.min(1, S.bal + dt * 2); } else S.phiV += (grav + u) * dt; S.phi += S.phiV * dt; // 手、肘、胯撑在雪上时，倾身由撑着的地方托住，不靠刃
  // 前后方向同理：减速把人往前抛，加速往后
  const deep = smooth(P.powder.dive * 0.5, P.powder.dive * 2, S.mean) * smooth(3, 7, sp);
  const zRef = clamp(Math.atan2(S.aT, Nf) * 0.9, -0.45, 0.45) + D * (inp.flip * 10 * DEG - A.back * P.powder.backLean * deep);
  const zg = (aN * Math.sin(S.zeta) - S.aTr * Math.cos(S.zeta)) / ell, zu = clamp(49 * (zRef - S.zeta) - 14 * S.zetaV - zg, -auth * 1.2 - B.copFore * aN / ell, auth * 1.2 + B.copFore * aN / ell);
  S.zetaV += (zg + zu) * dt; S.zeta += S.zetaV * dt;

  /* ---------- 刃角：产生与倾身匹配的侧向力 ---------- */
  const want0 = Nf * Math.tan(clamp(S.phi + S.phiV * 0.05, -1.3, 1.3)), out = quick * flat * A.snap * smooth(0.02, 0.3, Math.abs(S.steer - S.twS)) * (Math.abs(phiRef) < Math.abs(S.phi) || phiRef * S.phi < 0 ? 1 : 0), want = want0 + quick * lerp(B.ankle, P.snap.out, out) * moving * (1 - br) * clamp(Nf * Math.tan(phiRef) - want0, -lerp(0.3, 0.9, out) * g, lerp(0.3, 0.9, out) * g); // 脚踝先动，重心随后跟上
  const rest = 1 - moving, pivot = S.pivot;
  let th = Math.sign(want) * edgeFor(P, sn, Math.abs(want) * m * 1.1 * (1 - 0.45 * pivot * rest), Nf * m, L, W, sp);
  // 踝、膝、胯能让刃角比倾身多出来的量有限：雪面抓不住时，再使劲也立不上去，只会打滑
  const mxe = Math.abs(S.phi) + B.angulation * lerp(1.5, 1, moving); if (Math.abs(th) > mxe) th = Math.sign(th) * mxe;
  // 板面大致垂直于腿：倾身时刃角不会低于一个比例，粉雪里靠这个压出弧
  const flo = Math.abs(S.phi) * lerp(0.35, 0.65, S.loose) * moving * smooth(35 * DEG, 15 * DEG, Math.abs(beta)); if (Math.abs(th) < flo) th = Math.sign(S.phi) * flo;
  if (mg && mg.edge) { const f = Math.abs(S.phi) + mg.edge * DEG * smooth(8 * DEG, 40 * DEG, Math.abs(S.phi)); if (Math.abs(th) < f) th = Math.sign(S.phi) * f; } // 压弯动作：板面垂直于腿，再靠膝和踝多立一点，刃跟着身子一起进、一起出
  // 一有转弯的意图，脚踝先把刃压起来：板底平放也能扛一点侧向力，只按受力算的话，轻点时刃根本不动
  { const fa = quick * B.ankle * Math.abs(phiRef) * Math.min(1, eff * 3) * moving * (1 - br) * (1 - 0.4 * S.loose); if (Math.abs(aStar) > 0.05 && phiRef * aStar > 0 && th * Math.sign(phiRef) < fa) th = lerp(th, Math.sign(phiRef) * fa, S.phi * phiRef >= 0 ? 1 : smooth(0.35, 0.05, Math.abs(S.phi))); }
  { const fb = Math.abs(S.phi) * 0.78 * br * (1 - S.loose) * smooth(35 * DEG, 60 * DEG, Math.abs(beta)); if (Math.abs(th) < fb && S.phi * vr < 0) th = Math.sign(S.phi) * fb; } // 横板刹车：刃角由倾斜的身体撑着，颠簸时支持力忽大忽小也不放平
  { const e = S.tw * D * P.snap.edge * smooth(0, 0.16, (phiRef - S.phi) * Math.sign(S.tw * D)); if (e * th > 0) th = clamp(th + e, -mxe, mxe); } // 膝和脚踝往弯里压，刃比身子先立一点；身子跟上来就不用了
  /* 板面垂直于小腿，小腿又跟着身体倒：立刃 = 身体倾角 + 踝膝胯往弯里折的那几度，不会比身体平。换刃时板和身体一起过零，膝和脚踝最多让刃早走几度 */
  const thB = th; { const a = Math.abs(S.phi), s = Math.sign(S.phi), k = moving * smooth(35 * DEG, 15 * DEG, Math.abs(beta)) * (1 - br) * flat, lo = a + lerp(B.fold, 0.75 * B.fold, S.loose) * smooth(4 * DEG, 25 * DEG, a) - B.early * out, hi = a + B.lead2 * lerp(0.6, 1, soft); if (k > 0.01) th = lerp(th, s * clamp(th * s, lo, Math.max(hi, sn.H > 1e10 ? mxe : 0)), k); } const thA = th;
  // 防卡刃：横着滑时，把刃压到上坡（拖后）一侧
  const vs = Math.abs(vr), sgn = Math.sign(vr), slide = smooth(0.35, 1.1, vs) * load;
  const safe = -sgn * Math.max(6 * DEG, -sgn * th);
  if (th * sgn > -6 * DEG) th = lerp(th, safe, A.guard * slide);
  if (lay) th = Math.sign(lay.phi || S.phi) * (Math.abs(S.phi) + lay.edge * DEG * lay.k);
  { const e = mg && (mg.edge || lay) ? 80 * DEG : B.maxEdge; th = clamp(th, -e, e); }
  const we = (B.edgeFreq * lerp(0.52, 1, quick)), ta = we * we * (th - S.th) - 2 * we * (S.thV - A.along * flat * moving * (1 - br) * S.phiV) /* 小腿跟着身体一起倒，板跟着小腿走，不是等身体倒完再追 */;
  S.thV = clamp(S.thV + ta * dt, -B.edgeRate, B.edgeRate); S.th += S.thV * dt;
  S.fold += ((lay || mg && mg.edge) ? 0 - S.fold : Math.max(0, Math.abs(thA) - Math.max(0, thB * Math.sign(thA))) - S.fold) * (1 - Math.exp(-dt * we * 0.5));
  const ath = Math.abs(S.th), aB = Math.max(ath * 0.3, ath - S.fold), aG = lerp(ath, aB, Math.max(S.loose, smooth(0.8, 0.93, n.y), S.wallT === undefined ? 0 : smooth(2.6, 1, S.time - S.wallT))); // 陡的硬雪坡上要靠刃挂住（半管墙上不算），多立的几度全算抓地（aG）。aB：真正参与刃弧的角度。为了和身体对齐多立的那几度，板头板尾被两脚拧平了，不让弯变得更急，抓地也按它算：身子只倒了那么多，雪给的侧向力就该是那么多
  S.catchRisk += (smooth(0.4, 1.5, vs) * smooth(7 * DEG, -1 * DEG, -sgn * S.th) * load - S.catchRisk) * (1 - Math.exp(-dt / 0.05));

  /* ---------- 板向：刻滑时板自己转，其余靠反拧 ---------- */
  const geo = 1 / (BD.sidecut * Math.cos(aB)) + 8 * 0.4 * S.e * Math.tan(aB) / (L * L); // 立刃 + 压入后的刃弧曲率
  const bend = ath > 0.02 ? N * L / (12 * BD.EI) / Math.sin(ath) + 0.02 : 1e3; // 载荷能把板压弯到什么程度
  let kap = Math.min(geo, bend); // 受力接近上限时板头板尾扭平，弧度变缓
  kap /= Math.sqrt(1 + (BD.detwist * sp * sp * kap / Math.max(1, S.capNow, quick * Math.min(Math.abs(want) * 1.15, capA))) ** 2); // 刃刚立起来时抓地还没建立，按马上能有的算，不然入弯会空等
  // 松雪里弧度主要由压板轻重决定：骑手不会压得比平衡需要的更弯。
  // 斜滑时上坡刃顶住的那份侧向重力不产生转弯，要先扣掉，只有净侧向力才对应弧度；不扣的话，不按键板也会一路往坡上拐
  // 硬雪上松手时，骑手用两脚拧板（扭转）抵掉侧切弧，同样只剩净侧向力
  const kf = Math.max(S.loose, smooth(0.3, 0.05, eff) * (1 - br));
  if (kf > 0.02) kap = lerp(kap, Math.min(kap, 1.15 * Math.max((want + gr) * Math.sign(S.th), 0.6 * eff) / Math.max(4, sp * sp)), kf);
  if (mg && mg.edge) kap = Math.min(kap, Math.max(0.3, gn * Math.tan(Math.min(Math.abs(S.phi), 1.2)) + gr * Math.sign(S.th)) / Math.max(4, sp * sp)); // 贴地压弯：刃立得再高，弯也只弯到身子撑得住的程度，压不住的部分由板头板尾扭平
  kap *= Math.sign(S.th) * smooth(0.5 * DEG, 5 * DEG, ath);
  const gA = Math.abs(aStar), need = clamp((gA - sp * sp * 0.92 / BD.sidecut) / Math.max(gA, 0.6), 0, 1);
  // 漂弯的侧滑角：侧切弧和实际轨迹在半个板长上错开的角度；雪面给的力不够时，板会继续往弯里转，越横越多
  const mis = 0.25 * L * Math.max(0, geo - Math.abs(S.aP) / Math.max(sp * sp, 9)) * smooth(3 * DEG, 14 * DEG, ath) * smooth(4, 9, sp) * (1 - S.loose) * lerp(1, smooth(0.35, 0.85, Math.abs(S.aF) / Math.max(1, Math.abs(want))), quick) /* 受上力以后才谈得上漂 */, lack = smooth(0.12, 0.6, 1 - Math.abs(S.aF) / Math.max(1.5, Math.abs(aStar - gr))) * smooth(0.45, 0.7, Math.abs(S.aF) / S.capNow) * smooth(0.95, 0.55, capA / (Math.abs(aStar) + 0.1)) * smooth(3, 7, sp);
  S.drift += ((Math.min(mis, 4 * DEG) + lack * Math.abs(S.steer) * BD.slideOut) * (1 - br) * -Math.sign(S.th) * (S.th * aStar > 0 ? 1 : 0) - S.drift) * (1 - Math.exp(-dt * 6));
  let bDes = -Math.sign(aStar) * need * 30 * DEG * (1 - br) + S.drift;
  if (br > 0.08 && sp > 0.5) {
    if (!S.brkSide) S.brkSide = Math.abs(beta) > 0.2 ? Math.sign(beta) : Math.abs(S.phi) > 6 * DEG ? -Math.sign(S.phi) : Math.abs(S.steer) > 0.3 ? -Math.sign(S.steer * D) : P.stance === 'goofy' ? -1 : 1; // 默认脚跟刃刹车
    if (br < 0.7 && Math.abs(S.steer) > 0.3 && sp > 2 && S.phi * S.steer * D > 0) S.brkSide = -Math.sign(S.steer * D); // 边转边刹：往弯里搓。刃还踩在另一侧时不换，否则板横不过来
    if (S.brkSide * S.phi > 0 && Math.abs(S.phi) > 10 * DEG && Math.abs(beta) < 0.15) S.brkSide = -S.brkSide; // 用正踩着的那条刃刹
    bDes = S.brkSide * Math.min(1, br * 1.15) * 80 * DEG;
  } else if (br < 0.05) S.brkSide = 0;
  // 换刃前先把板摆正，减少横滑
  if (th * sgn > 0 && vs > 0.5) bDes *= 0.3;
  /* 两脚拧板：一按方向，前脚往弯里、后脚往外推，板头先转过去带一点搓；身子倒进来、刃咬住以后再慢慢收掉，弯还是刃弧画的。
     松手时反过来把板拧回行进方向。目标 = 按键 − 它的慢速平均，所以按住不放会自己消失 */
  { const K = P.snap, cmd = clamp(inp.steer, -1, 1); { const k = 1 - Math.exp(-dt / K.fade); S.twM += (cmd - S.twM) * k; S.twS += (S.twM - S.twS) * k; } // 两级平均：头半秒几乎不减，一秒后基本收完
    let g = clamp(cmd - S.twS, -1, 1) * A.snap * flat * (1 - (1 - A.guard) * smooth(0.3, 0.7, Math.abs(beta))) /* 写实档横着滑时拧板救不回来 */; if (g * S.th < 0) g *= smooth(K.flat[1], K.flat[0], ath); // 刃还立在另一侧时不硬拧，那样会卡刃
    g *= lerp(K.slow, K.angle, smooth(4, 10, sp)) * lerp(1, K.fast, smooth(10, 22, sp)) * moving * (1 - br) * load * (S.held ? 0.5 : 1) * (S.esc ? 1 - S.esc.k : 1) /* 脱困时由 walk.js 拧板 */;
    S.twV += (K.freq * K.freq * (g - S.tw) - 2 * K.freq * S.twV) * dt; S.tw += S.twV * dt; bDes -= D * S.tw; }
  // 刃一立起来就按这条刃该走的弧先转，不等侧向力出来再跟：侧向力本来就是板转了才有的
  const aP = clamp(S.aF + gr + quick * B.lead * (1 - br) * clamp(clamp(want, -S.capNow, S.capNow) - S.aF, -8, 8) * smooth(1 * DEG, 6 * DEG, ath), -20, 20);
  let wDes = D * (aP / Math.max(sp, 1.5) + 7 * (beta - bDes)) + S.twV * moving;
  let wRest = slope > 0.05 ? 2.6 * clamp(wrap(ang + S.steer * Math.min(62 * DEG, run)), -0.9, 0.9) : S.steer * 1.9;
  if (br > 0.2) wRest = slope > 0.04 ? 2.4 * wrap(ang - Math.sign(ang || 1) * Math.PI / 2) : 0;
  else if (Math.abs(S.steer) < 0.12 && slope > 0.03) wRest = A.fall * clamp(ang, -1.4, 1.4) * 1.2;
  if (idle && S.hitN && S.time - S.hitT < 0.3 && sp < 1.2) { // 松着手顶在树干上：推一把，把板头转到贴着树能滑下去的那一侧，不会一直靠在那儿
    const h = S.hitN, l = Math.hypot(ld.x, ld.z) || 1, x = ld.x / l, z = ld.z / l, s = -h.z * n.x + h.x * n.z > 0 ? 1 : -1, tx = -h.z * s + 0.25 * h.x, tz = h.x * s + 0.25 * h.z; if (x * h.x + z * h.z < 0.15) wRest = 2.2 * clamp(Math.atan2(-tx * z + tz * x, tx * x + tz * z), -1.2, 1.2);
  }
  if (inp.push > 0 && slope < 0.09) wRest = S.steer * 1.9;
  wDes = lerp(wRest, wDes, moving);
  const esc = S.esc; if (esc) wDes = lerp(wDes, esc.rate, esc.w); // 低速脱困：把板拧向出得去的方向，见 walk.js
  const yaw = mg && mg.yaw, mv = S.mv; if (yaw) { wDes = yaw.rate + 9 * (yaw.want - mv.psi); kap = 0; } else if (S.pk) kap *= 1 - Math.min(1, Math.abs(S.pk)); // 板上转：上下身反拧给力矩，雪面阻力照算
  const TK = esc ? 2 + 2.8 * esc.k * smooth(0.05, 0.4, sn.depth) : 1; // 深雪里要拧得更使劲
  const tq = clamp((wDes - S.w) * BD.yawInertia * 22 * TK, -B.twist * A.twistK * TK * (yaw ? 2 : 1), B.twist * A.twistK * TK * (yaw ? 2 : 1)) * (0.25 + 0.75 * load);
  S.pivot += (clamp(Math.abs(wDes - S.w) / 1.6 - 0.15, 0, 1) - S.pivot) * (1 - Math.exp(-dt * 12));

  /* ---------- 分段受力：关于 (vr, w) 的隐式解，力永远与滑动方向相反，只会耗能 ---------- */
  const K = BD.segments, sw = Math.sin(S.zeta) * h, x = sim._x, c = sim._c, seg = S.seg; let sum = 0;
  // 载荷分布：前后重心 + 反拱 + 地形凹凸；换向时把重量收到脚下
  const pkA = Math.min(1, Math.abs(S.pk || 0)), hop = Math.max(S.pivot * rest, 0.92 * pkA, yaw ? 0.75 : 0), conv = clamp((gd.sb - gd.sf) * 0.5, -0.5, 0.5);
  for (let i = 0; i < K; i++) {
    const q = 2 * ((i + 0.5) / K - 0.5); x[i] = q * L / 2 * (1 - 0.88 * hop); // 几乎停住时靠小跳换向，板头板尾离开雪面
    let w = 1 + q * clamp(3.2 * sw / L, -0.95, 0.95) + (q * q - 0.33) * (BD.camber * 25 - conv * 2);
    w = Math.max(0, w) * Math.exp(-q * q * 5 * Math.max(S.pivot, pkA)); seg[i].w = w; sum += w;
  }
  const settle = 1 - A.guard * smooth(0.5, 0.15, S.time - S.landT); // 落地瞬间板会先滑一下再吃住
  const bear = lay ? 1 - 0.88 * lay.k : 1, lift = bear * (1 - 0.85 * S.pivot * smooth(0.05, 0.25, sn.depth) * lerp(1, 0.45, smooth(5, 11, sp)) * (esc ? 1 - esc.k * esc.lift : 1)); // 松雪里换向：起身减重、小跳，把板从雪里提出来再拧，雪对板侧面的阻力小很多
  let cap = 0, eA = 0, mean = 0, mu = 0, lo = 0;
  for (let i = 0; i < K; i++) {
    const q = N * seg[i].w / (sum || 1), ct = contact(P, sn, q / (L / K), L / K, aG, W, sp), f = q / (N || 1); ct.cap *= lift;
    seg[i].N = q; seg[i].e = ct.e; seg[i].cap = ct.cap; cap += ct.cap; eA += ct.e / K; mean += ct.mean / K; mu += ct.mu * f; lo += ct.loose * f;
  }
  if (N <= 0) mu = sn.mu;
  const v0 = 0.008 + P.edge.v0 * Math.min(1, sp / 2.5), IY = BD.yawInertia, E = P.edge;
  const scrape = 1 + (sn.H > 1e10 ? E.iceScrape * smooth(0.3, 0.8, br) * smooth(40 * DEG, 65 * DEG, Math.abs(beta)) : 0);
  const vr0 = vr, w0 = S.w + tq / IY * dt; let vrN = vr, wN = w0, dig = 0; const off = Math.abs(vt) * Math.tan(S.drift); // 漂着走时，刃槽的方向和板身差一个 drift 角
  for (let it = 0; it < 5; it++) {
    let a = 0, b = 0, d = 0, p = 0, q = 0; dig = 0;
    for (let i = 0; i < K; i++) {
      const bi = x[i] * kap * vt + off, s = vrN + x[i] * wN - bi, as = Math.abs(s);
      let f = seg[i].cap * (1 - (1 - E.kinetic) * smooth(0.5, 1.8, as)) * scrape;
      if (s * S.th > 0) { const gk = settle * (E.catchGain - 1) * smooth(E.catchMin, E.catchMin + 1.3, as) * smooth(1.2 * DEG, 6 * DEG, ath) * bear * bear; f *= 1 + gk; f += N * seg[i].w / (sum || 1) * gk * 0.6; dig += gk / K; }
      const ci = c[i] = f / Math.sqrt(s * s + v0 * v0);
      a += ci; b += ci * x[i]; d += ci * x[i] * x[i]; p += ci * bi; q += ci * bi * x[i];
    }
    // m(vr'−vr)/dt = −Σc(vr'+x w'−b)； I(w'−w)/dt = −Σc x(vr'+x w'−b)
    const a11 = m / dt + a, a12 = b, a22 = IY / dt + d, r1 = m / dt * vr0 + p, r2 = IY / dt * w0 + q, det = a11 * a22 - a12 * a12;
    vrN = (r1 * a22 - a12 * r2) / det; wN = (a11 * r2 - a12 * r1) / det;
  }
  let Fr = 0, Ft = 0;
  for (let i = 0; i < K; i++) { const s = vrN + x[i] * wN - x[i] * kap * vt - off, f = -c[i] * s; seg[i].F = f; seg[i].s = s; Fr += f; Ft -= f * x[i] * kap; }
  S.w = clamp(wN, -12, 12); if (yaw) mv.psi += S.w * dt; vr = vrN; vt += Ft / m * dt;
  /* ---------- 板底摩擦、推雪、风阻 ---------- */
  const sp2 = Math.hypot(vt, vr);
  let snowF = speedMu(P, mu, sp2, (1 - br) * smooth(0.35, 0.1, Math.abs(Math.sin(beta))) * smooth(0.25, 0.1, slope) /* 只在缓坡上顺着板滑时 */) * N;
  snowF += A.glideK * (P.powder.drag * sn.rhop * W * mean * lo * sp2 * sp2 + P.powder.pack * N * lo * mean / (2 * L)); // 推开雪 + 压实雪做的功
  snowF += m * along(P.depth.drag, sn.depth) * (1 - A.glideK) / 0.65 * sp2 * sp2 * load; // 雪越厚，板和小腿要推开的雪越多。辅助档的雪阻打过折（glideK），厚薄拉不开，在这里补；写实档没打折，不补
  /* 站着滑陡坡：微微搓着控速。蹲下、起跳蓄力、正在刹车时不管 */
  S.fallS += (-S.v.y / Math.max(3, sp2) - S.fallS) * (1 - Math.exp(-dt / 1.6)); // 看的是一两秒里的平均坡度，过弧面、过包不算陡坡
  S.dragA += (snowF / m - S.dragA) * (1 - Math.exp(-dt / 0.2)); /* 不含自动控速的雪阻，预测起跳用 */ const prep = S.held || S.mv && S.mv.kind === 'air' && S.mv.stage === 'wind'; // 动作的下蹲和按着空格蓄力一样：不控速
  if (A.cruise) { const C = P.cruise; snowF += m * g * Math.min(1, A.cruise * C.k) * Math.max(0, S.fallS - Math.sin(C.from)) * smooth(C.v[0], C.v[1], sp2) * (1 - inp.crouch) * (prep ? 0 : 1) * (1 - br) * load; if (S.guard) snowF += m * A.avoid * P.guard.crowdAcc * smooth(0.25, 1, S.guard.crowd) * smooth(P.guard.crowdV[0], P.guard.crowdV[1], sp2) * (1 - 0.35 * inp.crouch) * load + m * P.guard.dropAcc * (S.guard.slow || 0) * smooth(5, 9, sp2) * load; }
  if (lay) snowF += (lay.drag || 0.12) * lay.k * N; // 身子蹭着雪
  if (esc) snowF *= 1 - esc.k * esc.lift * 0.8;
  snowF *= 1 + 1.5 * S.dive; snowF += Math.abs(Fr) * Math.abs(Math.sin(S.drift)); // 漂的那点角度要推雪，耗的功算进阻力
  S.snowA += (snowF / m - S.snowA) * (1 - Math.exp(-dt / 0.2));
  const fr = sp2 > 1e-6 ? Math.min(1, snowF / m * dt / sp2) : 0;
  /* 压弯攒的劲在换刃时放出来：只在真的压出过载、并且换到另一侧时才有 */
  { const F = P.flow, c = Math.sign(S.th), lat = Math.abs(S.aF); if (Math.abs(S.phi) > 0.2 && Math.abs(S.steer) > 0.2) S.flow = Math.min(1, (S.flow || 0) + Math.max(0, Math.hypot(aN, lat) / g - 1.05) * dt / F.full); else S.flow = Math.max(0, (S.flow || 0) - dt * 0.8);
    if (c && Math.abs(S.phi) > 0.12 && Math.sign(S.phi) !== S.flowS) { if (S.flowS && sp > 4) { S.flowW = S.flow; S.flowT = F.time; } S.flowS = Math.sign(S.phi); S.flow = 0; } }
  let Fsk = S.skateF * (esc ? 1 - esc.k * smooth(25 * DEG, 60 * DEG, Math.abs(esc.err)) : 1) + (S.escF || 0); if (S.flowT > 0) { S.flowT -= dt; Fsk += m * P.flow.work * S.flowW / (P.flow.time * Math.max(4, sp2)) * load; } vt = vt * (1 - fr) + Fsk * D / m * dt; vr *= 1 - fr;
  S.v = add(add(mul(tm, vt), mul(r, vr)), mul(n, vn + (aN - gn) * dt));
  const wind = sim.windAt(S), rel = V(wind.x - S.v.x, -S.v.y, wind.z - S.v.z), rl = len(rel);
  const cda = lerp(lerp(B.cdaStand, B.cdaTuck, clamp(inp.crouch, 0, 1)), B.cdaBrake, br * Math.abs(Math.sin(beta)));
  S.v = mad(S.v, rel, Math.min(0.5 / dt / m, 0.5 * P.rhoAir * cda * rl / m) * dt);
  const ka = 1 - Math.exp(-dt / 0.035);
  S.aFr = Fr / m; S.aTr = (Ft - snowF * (sp2 > 1e-6 ? vt / sp2 : 0)) / m; S.aF += (S.aFr - S.aF) * ka; S.aT += (S.aTr - S.aT) * ka;
  S.capNow += (Math.max(cap / m, 1) - S.capNow) * ka;
  S.e += (eA - S.e) * ka; S.mean += (mean - S.mean) * ka; S.pen = S.mean; S.loose += (lo - S.loose) * ka; S.sp = sp2; S.beta = beta; S.kap = kap; S.dig = dig; S.N = N;
  if (dig > 0.25) S.catchT = S.time; if (load > 0.2) S.lastLoad = S.time;

  /* ---------- 推进 ---------- */
  S.t = tangent(rot(t, n, -S.w * dt), n);
  S.c = mad(S.c, S.v, dt);
  const hOld = S.h; place(sim, S, dt);
  const cf = Math.cos(S.phi) * Math.cos(S.zeta), h1 = above(S, S.p.y) ;
  if (h1 < B.legMin * cf) { // 压到底：剩余法向速度被硬顶住
    const vv = dot(S.v, n); let b = 0;
    if (vv < 0) { S.v = mad(S.v, n, -vv); b = -vv; if (b > 0.25) S.bottom = b; }
    const v2 = dot(S.v, gd.n); if (v2 < 0) { S.v = mad(S.v, gd.n, -v2); b -= v2; } // 迎面是陡壁时，平滑过的法线还没跟上，按真实坡面再挡一次
    S.slam += b;
    S.c.y += (B.legMin * cf - h1) / Math.max(0.35, n.y);
  }
  S.h = clamp(h1, B.legMin * cf, Math.max(B.legMax * cf + 0.04 + S.pen, hOld - 2.5 * dt)); S.hv = (S.h - hOld) / dt; // 悬空或变腿短时长度连续变化
  { const fm = Math.acos(clamp(S.h / ((B.legMax + 0.05) * Math.cos(S.zeta)), 0.15, 1)); if (Math.abs(S.phi) > fm) { const k = Math.min(1, 40 * dt); S.phi += (Math.sign(S.phi) * fm - S.phi) * k; if (S.phiV * S.phi > 0) S.phiV *= 1 - 5 * dt; if (fm > 50 * DEG && S.aN > 0.35 * gn && !lay) S.over += dt; } else S.over = Math.max(0, S.over - dt); } // 腿就这么长：重心还在这个高度时，身子倒不到那么斜
  S.slam *= Math.exp(-dt / 0.15); S.gap = (S.p.y - T.height(S.p.x, S.p.z)) * n.y + S.pen;

  /* ---------- 粉雪扎头 ---------- */
  const ex = deep * (S.zeta * D + P.powder.backLean * 0.62) / P.powder.backLean;
  S.dive = clamp(S.dive + (ex > 0 ? ex * 0.9 : -1.6) * dt, 0, 1);
}

/* 是不是正贴着凹墙的沿口横滑：脚下往里很陡、往外 1 米多就平了，并且没有往外冲的速度。返回 0–1，沿口朝外的水平方向记在 S.lipO */
function lipEdge(sim, S) {
  if (S.n.y < 0.78) S.wallT = S.time; else if (!(S.time - S.wallT < sim.P.lip.keep)) return S.lipK = S.lipD = 0;
  if (S.tick % 4 === 0 || !S.lipO) {
    const T = sim.T, L = sim.P.lip, x = S.p.x, z = S.p.z, e = 1.1, h0 = T.height(x, z); let gx = T.height(x + e, z) - T.height(x - e, z), gz = T.height(x, z + e) - T.height(x, z - e); const l = Math.hypot(gx, gz) || 1; gx /= l; gz /= l;
    const inn = (h0 - T.height(x - gx * e, z - gz * e)) / e, far = T.height(x + gx * 2, z + gz * 2), out = (far - T.height(x + gx * 0.6, z + gz * 0.6)) / 1.4, vo = S.v.x * gx + S.v.z * gz;
    S.lipO = { x: gx, z: gz }; S.lipV = vo; S.lipW = smooth(0.7, 1.1, inn) * smooth(0.75, 0.45, out) * smooth(L.go[1], L.go[0], vo);
  }
  S.lipD = S.lipW > 0.3 ? (S.lipD || 0) + sim.P.step : 0; // 已经贴了多久
  return S.lipK = (S.lipK || 0) + ((S.lipW || 0) - (S.lipK || 0)) * (1 - Math.exp(-sim.P.step * 14));
}

/* 悬挂点到接触点处雪面（高度 y）的距离，沿法线量 */
export const above = (S, y) => (S.c.x - S.p.x) * S.n.x + (S.c.y - y) * S.n.y + (S.c.z - S.p.z) * S.n.z;
/* 由悬挂点 c 求板底接触点 p：沿法线落到雪面。腿伸长有加速度和速度上限，前方悬空时板停在半空，不会追着地面掉下去 */
export function place(sim, S, dt = 0) {
  const n = S.n, B = sim.P.body, hi = B.legMax * Math.cos(S.phi) * Math.cos(S.zeta) + 0.04, h0 = S.h - S.pen, ext = dt ? clamp(Math.max(0, S.hv || 0) + B.legExtAcc * dt, 0, B.legExt) * dt : 1; let h = h0; const cap = Math.min(Math.max(hi, h0), h0 + ext);
  for (let i = 0; i < 3; i++) { const px = S.c.x - n.x * h, pz = S.c.z - n.z * h; h += (S.c.y - n.y * h - sim.T.height(px, pz)) * n.y; h = clamp(h, -2, cap); /* 重心沉到雪面以下也照实算，压到底那一关才拦得住 */ S.p.x = S.c.x - n.x * h; S.p.z = S.c.z - n.z * h; }
  h += S.pen; S.p.x = S.c.x - n.x * h; S.p.z = S.c.z - n.z * h; S.p.y = S.c.y - n.y * h;
}
