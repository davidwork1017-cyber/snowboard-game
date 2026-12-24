/* 看路：沿当前弧线往前看一两秒，前面有树、石头、露岩时给一点侧向加速度的偏置，并在障碍密的地方慢下来。
   规则：
   - 玩家按着方向时，弯的方向永远是玩家的：可以朝同一边加一点，或者把弯放宽一点（最多 ease 成），不会反过来拐。松着手才会自己选边。
   - 悬崖只在“照现在的速度飞出去，落地必摔”时才管：先收速，再偏向好落的一边。落得住的一律不拦，按住跳跃时只用六成力。
  - 偏置随“还有多久撞上”渐强，离得远几乎没有；强度、提前量、余量都在 params.js 的 guard 和 assists.avoid 里。
   - 只改“想要多大的侧向力”，倾身、立刃、抓地照样走物理，雪面给不出力就躲不开。
   写实档 avoid = 0，完全不做。 */
import { clamp, smooth } from './vec.js';

const D2 = Math.PI / 180, N = 6; // 每侧候选几档
/* 沿某个方向把“贴地滑、飞出去、落下来”在纵剖面上推一遍，返回最重的一次落地：{load 落速 ÷ 腿能吸收的速度, s 离起飞点多远, v 落速} */
export function dropAhead(sim, x, z, dx, dz, v, vy, far, bend = 0) { // bend：每米往右拐多少弧度，离地后按直线走
  const { T, P, A } = sim, g = P.g, ds = Math.max(1.5, v * 0.07), dt = ds / v, cap = Math.sqrt(2 * (A.leg - 0.9) * g * 0.86 * (P.body.legStand - P.body.legMin)); let y = T.height(x, z), h0 = y, up = false, from = 0, m0 = 0, wall = false, r = { load: 0, s: 1e9, v: 0 };
  const steep = (back) => { const a = px - dx * back, b = pz - dz * back; return Math.hypot(T.height(a + 0.5, b) - T.height(a - 0.5, b), T.height(a, b + 0.5) - T.height(a, b - 0.5)); };
  let px = x, pz = z, turned = 0; const X = dx, Z = dz;
  for (let s = ds; s < far || (up && s < far + 40); s += ds) {
    if (bend && !up && Math.abs(turned) < 1.2) { turned += bend * ds; const c = Math.cos(turned), q = Math.sin(turned); dx = X * c - Z * q; dz = Z * c + X * q; }
    px += dx * ds; pz += dz * ds; const h = T.height(px, pz), m = (h - h0) / ds, yb = y + vy * dt - g * dt * dt / 2, vb = vy - g * dt;
    if (yb > h + 0.05) { if (!up) { up = true; from = s; wall = m0 > 0.05 && Math.max(steep(ds), steep(2 * ds)) > 0.9; /* 从凹墙顶上冲出去会落回墙上，不算落差；斜着上墙时前进方向不陡，所以看地面本身 */ } y = yb; vy = vb; } else { if (up) { const vn = (m * v - vb) / Math.sqrt(1 + m * m), l = vn / cap; if (l > r.load && !wall) r = { load: l, s: from, v: vn }; up = false; } else if (m > m0 && s > ds) { const vn = v * Math.min(1.2, Math.sqrt(1 + m0 * m0)) * Math.sin(Math.atan(m) - Math.atan(m0)), l = 0.9 * vn / cap; if (l > r.load) r = { load: l, s, v: vn }; /* 贴着地冲进急凹坡，压得和落地一样重；按转过的角度算，弧墙再陡也不会虚高 */ } y = h; vy = m * v; } h0 = h; m0 = m;
  }
  return r;
}

/* 按“侧向力有滞后、朝向跟着转”往前走一小段，看离障碍最近有多近。返回代价 c 和多久后会碰上 t */
const DT = 0.12, M = 17;
function run(ob, a0, a1, v, far, G) {
  let x = 0, y = 0, h = 0, a = a0, c = 0, t = 9; const w = clamp(v, 4, 30), k = 1 - Math.exp(-DT / G.lag);
  for (let i = 1; i <= M && x < far; i++) {
    const h0 = h; a += (a1 - a) * k; h = clamp(h + a / w * DT, -1.5, 1.5); const hm = (h + h0) / 2, ux = Math.cos(hm), uy = Math.sin(hm), l = v * DT;
    for (const o of ob) { const px = o[0] - x, py = o[1] - y, s = clamp(px * ux + py * uy, 0, l), d = Math.hypot(px - ux * s, py - uy * s) - o[2]; if (d < G.margin) { const q = (0.7 * smooth(G.margin, -0.1, d) + 0.3 * smooth(0, -0.6, d)) * (1.15 - 0.5 * i / M); if (q > c) c = q; if (d < 0.1 && t > 8) t = (i - 1 + s / l) * DT; } }
    x += ux * l; y += uy * l; if (t < 9) break;
  }
  return { c, t };
}

/* 在不在半管的收尾段：离管尾 a 到 b 米（负的在管里）。这一段墙越来越矮，冲出沿口就落不回墙上 */
export const pipeTail = (T, x, z, a, b) => { const p = T.patch && T.patch.pipe; if (!p) return false; const g = p.grid, X = x - g.x, Z = z - g.z, s = X * g.dx + Z * g.dz - p.len; return s > a && s < b && Math.abs(Z * g.dx - X * g.dz) < p.rim + 6; };

export function guardStep(sim, S, inp, aCmd, ang = null, slope = 0) { // ang：玩家松着手时，下坡在行进方向的右边多少弧度；按着方向时不给。 aCmd 和返回值都以行进方向的右边为正
  const { A, P, T } = sim, G = P.guard; if (!A.avoid || !T.collidersNear) return 0;
  const gd = S.guard || (S.guard = { b: 0, want: 0, crowd: 0, list: null, x: 0, z: 0, ttc: 9 }), sp = S.sp, dt = P.step;
  if (sp < G.vMin || S.brk > 0.5) { gd.want = gd.jam = 0; gd.crowd *= 1 - 2 * dt; }
  else if (S.tick % 6 === 0) { // 40 Hz
    const hv = Math.hypot(S.v.x, S.v.z) || 1, dx = S.v.x / hv, dz = S.v.z / hv, far = Math.min(G.far, 4 + sp * G.ahead);
    if (!gd.list || Math.hypot(S.p.x - gd.x, S.p.z - gd.z) > 5 || (gd.dx * dx + gd.dz * dz) < 0.94) { const c = far * 0.5 + 2; gd.list = (T.collidersNear(S.p.x + dx * c, S.p.z + dz * c, c + 6) || []).filter((o) => !bends(P, o)).map((o) => [o.x, o.z, o.r, o.top]); gd.x = S.p.x; gd.z = S.p.z; gd.dx = dx; gd.dz = dz; }
    const ob = []; let near = 0; // 换到“沿路 s、偏右 y”坐标
    for (const [x, z, r, top] of gd.list) { const s = (x - S.p.x) * dx + (z - S.p.z) * dz, y = -(x - S.p.x) * dz + (z - S.p.z) * dx; if (s < -1 || s > far || Math.abs(y) > 0.8 * far || top < S.p.y - 40) continue; ob.push([s, y, r + P.hit.rider]); if (s > 0.2 && Math.abs(y) < 5) near += 1 / (1 + s / 8); }
    gd.crowd += (clamp(near / 1.8, 0, 1) - gd.crowd) * 0.06;
    const base = clamp(aCmd, -9, 9), bMax = G.acc * P.g, key = Math.abs(S.steer) > 0.15 ? Math.sign(S.steer) : 0; let best = 1e9, bb = 0, ttc = 9;
    if (ob.length) for (let i = -N; i <= N; i++) {
      const b = i / N * bMax; if (key && b * key < -G.ease * Math.abs(base)) continue; let c = 0.05 * Math.abs(i / N) + (gd.want && b * gd.want < 0 ? 0.08 + 0.3 * smooth(1.3, 0.7, gd.ttc) : 0); // 不来回换边
      if (ang !== null && slope > 0.08) c += 0.35 * smooth(78 * D2, 112 * D2, Math.abs(ang - b * 1.2 / Math.max(sp, 4))); /* 松着手时尽量往坡下让，不往坡上拐 */ const h = run(ob, S.aP || 0, base + b, sp, far, G); c += h.c; if (!i) ttc = h.t; if (c < best - 1e-9) { best = c; bb = b; }
    }
    gd.ttc = ttc; gd.want = ttc > 8 ? 0.3 * bb * A.avoid : bb * A.avoid * Math.max(0.25 * smooth(2.4, 1.4, ttc), smooth(G.ttc[0], G.ttc[1], ttc)); gd.jam = ttc < 8 ? smooth(0.35, 0.8, best) * smooth(1.6, 0.8, ttc) * A.avoid : 0; // 哪边都不通：先收速
  }
  /* 前方的大落差：10 Hz */
  if (A.cliff && sp > 5 && !(S.n.y < 0.8 && S.v.y > 0) /* 正往弧面上冲，不管 */ && S.tick % 24 === 0) {
    const hv = Math.hypot(S.v.x, S.v.z) || 1, dx = S.v.x / hv, dz = S.v.z / hv, far = clamp(sp * 2.6, 14, 75), risk = (a, k) => { const c = Math.cos(a), s = Math.sin(a); return dropAhead(sim, S.p.x, S.p.z, dx * c - dz * s, dz * c + dx * s, hv, S.v.y, far, k); }, C = risk(0), K = clamp((S.aP || 0) / (hv * hv), -0.08, 0.08), C2 = Math.abs(K) > 0.004 ? risk(0, K) : C /* 正在走的弧线 */, bad = (r) => smooth(G.load[0], G.load[1], r.load) * smooth(3.2, 1.2, r.s / sp);
    const c0 = Math.max(bad(C) * (C2 === C ? 1 : G.straight), bad(C2)); let side = 0; if (c0 > 0.05) { const kd = Math.abs(S.steer) > 0.15 ? Math.sign(S.steer) : 0, L = kd > 0 ? 9 : Math.min(bad(risk(-0.35)), bad(risk(-0.75)) + 0.1), R = kd < 0 ? 9 : Math.min(bad(risk(0.35)), bad(risk(0.75)) + 0.1); if (Math.min(L, R) < c0 - 0.15) side = R < L ? 1 : -1; }
    gd.drop = c0 * A.cliff * (S.held ? 0.6 : 1); gd.side = side * G.side * P.g * gd.drop;
  } else if (!(sp > 5) || (S.n.y < 0.8 && S.v.y > 0)) gd.drop = gd.side = 0;
  if (S.mv && S.mv.lip && !S.mv.idle && S.mv.stage === 'wind') gd.drop = gd.side = 0; // 已经决定从这儿起跳，落点也算过了：不再躲这个落差，树石照躲
  gd.slow = (gd.slow || 0) + (Math.max(gd.drop || 0, gd.jam || 0) - (gd.slow || 0)) * (1 - Math.exp(-dt * 5));
  { const k = key0(S), m = G.ease * Math.abs(aCmd); if (k && gd.b * k < -m) gd.b += (-m * k - gd.b) * 14 * dt; } // 玩家往回按，马上让开
  gd.b += (clamp(gd.want + (gd.side || 0), -G.acc * P.g, G.acc * P.g) - gd.b) * (1 - Math.exp(-dt * G.rate)); return gd.b;
}
const CLEAR = { t: 9, c: 0 };
/* 前面有没有东西要撞上，往哪边拐让得开。a 是往右的侧向加速度，返回 { t 按它走多久后碰上（9 = 两秒内碰不到）, c 离得有多近 0..1 } */
export function lookOut(sim, S) {
  const { T, P } = sim, G = P.guard, sp = Math.max(S.sp, 1), hv = Math.hypot(S.v.x, S.v.z) || 1, dx = S.v.x / hv, dz = S.v.z / hv, far = 4 + sp * 2.1, c = far / 2, ob = [];
  for (const o of (T.collidersNear && T.collidersNear(S.p.x + dx * c, S.p.z + dz * c, c + 4)) || []) { if (bends(P, o)) continue; const x = o.x - S.p.x, z = o.z - S.p.z, s = x * dx + z * dz; if (s > -1) ob.push([s, -x * dz + z * dx, o.r + P.hit.rider]); }
  return (a) => (ob.length ? run(ob, S.aP || 0, a, sp, far, G) : CLEAR);
}
const key0 = (S) => (Math.abs(S.key) > 0.1 ? Math.sign(S.key) : 0);
/* 幼树细，压弯了从身上扫过去，不会把人挡住 */
export const bends = (P, o) => o.kind === 'tree' && !o.log && o.h !== undefined && o.h < P.hit.sapling;
