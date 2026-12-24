/* 步行：脱板、走、跑、爬、跳、坐着滑、上板。纯 JS、确定性，状态全在 S.wk 里（随倒带一起存）。
   S.p 是两脚之间的落脚点，S.v 是真实速度；身体始终竖直，朝向 wk.face 和镜头用的朝向 S.hikeYaw 分开。
   wk.ph：off 正在脱板 → walk 走 → on 正在上板。脱板、上板时 wk.bd 是板在雪上的真实姿态，骑手的手和脚按它来 */
import { V, add, mad, mul, len, norm, clamp, lerp, smooth, wrap, tangent, cross, qmul, qconj, qvec, qnorm } from './vec.js';
import { DEG } from './params.js';
import { boardQuat, comOf } from './air.js';
import { rotvec } from './pose.js';
import { bends } from './guard.js';

const slerpQ = (a, b, k) => { let r = qmul(b, qconj(a)); if (r.w < 0) r = { x: -r.x, y: -r.y, z: -r.z, w: -r.w }; return qnorm(qmul(qvec(mul(rotvec(r), k)), a)); };
const table = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, p] = T[i - 1], [b, q] = T[i]; return p + (q - p) * (x - a) / (b - a); } return T[T.length - 1][1]; };
const yawOf = (x, z) => Math.atan2(x, -z);

/* 落脚的高度：矮石头、倒木（比雪面高不到 step）直接踩过去 */
export function footing(sim, x, z) {
  let h = sim.T.height(x, z); const N = sim._near, M = sim.P.walk.step; if (N) for (const o of N.list) { const d = Math.hypot(o.x - x, o.z - z); if (d < o.r + 0.15 && o.top > h && low(sim, o, M)) h = Math.max(h, lerp(o.top, h, smooth(o.r * 0.7, o.r + 0.15, d))); }
  return h;
}
export const low = (sim, o, m = sim.P.walk.step) => o.top - sim.T.height(o.x, o.z) < m;

/* 板平放在 (x, z)、板头朝 yaw 时的姿态，和 _put 放下来的完全一样 */
export function seat(T, x, z, yaw) {
  const e = 0.6, gx = (T.height(x + e, z) - T.height(x - e, z)) / (2 * e), gz = (T.height(x, z + e) - T.height(x, z - e)) / (2 * e), n = norm(V(-gx, 1, -gz)), hx = Math.sin(yaw), hz = -Math.cos(yaw), t = norm(V(hx, -(hx * n.x + hz * n.z) / n.y, hz));
  return { p: V(x, T.height(x, z), z), n, t, q: boardQuat({ t, n, th: 0 }), slope: Math.hypot(gx, gz), down: Math.hypot(gx, gz) > 0.02 ? yawOf(-gx, -gz) : yaw };
}
const side = (sim, yaw) => { const r = sim.P.stance === 'goofy' ? -1 : 1; return { x: Math.cos(yaw) * r, z: Math.sin(yaw) * r }; }; // 板头朝 yaw 时脚尖那一侧

/* 板平放在这里会有多少扎进雪里（米） */
function bury(T, x, z, yaw) { const s = seat(T, x, z, yaw), q = s.q, r = cross(s.n, s.t); let m = 0; for (const e of [-0.76, -0.45, 0.45, 0.76]) for (const w of [-0.126, 0.126]) { const px = x + s.t.x * e + r.x * w, pz = z + s.t.z * e + r.z * w; m = Math.max(m, T.height(px, pz) - s.p.y - s.t.y * e - r.y * w); } return m; }
/* 站的地方旁边哪里能把板放平：先试面前，再试另一边、近一点、脚下，还不行就换板头朝向（窄沟里板只能顺着沟放） */
function spot(sim, S, yaw) {
  const T = sim.T, W = sim.P.walk; let best = null, bc = 1e9;
  for (const da of [0, 0.6, -0.6, 1.2, -1.2, Math.PI / 2, -Math.PI / 2]) { if (da && bc < 0.6) break; const y = yaw + da, s = side(sim, y); for (const [g, c] of [[1, 0], [-1, 0.12], [0.6, 0.2], [-0.6, 0.3], [0.3, 0.4], [-0.3, 0.45], [0, 0.6]]) { const x = S.p.x + s.x * W.beside * g, z = S.p.z + s.z * W.beside * g, up = Math.abs(T.height(x, z) - S.p.y), cost = c + Math.abs(da) * 0.35 + 12 * Math.max(0, bury(T, x, z, y) - 0.03) + 3 * Math.max(0, up - W.beside) + (g && blocked(sim, S, x, z) ? 5 : 0); if (cost < bc) { bc = cost; best = { x, z, yaw: wrap(y) }; } } }
  return best;
}
export function walkStart(sim, S) {
  const O = S.out || { p: S.p, q: boardQuat(S) }, yaw = Math.atan2(S.t.x, -S.t.z), c = comOf(S), W = sim.P.walk;
  const toe = side(sim, yaw), T = sim.T, rise = (g) => Math.abs(T.height(O.p.x + toe.x * g, O.p.z + toe.z * g) - O.p.y); let back = -1, far = W.beside, bc = 1e9; for (const [g, c] of [[1, 0], [-1, 0.15], [0.7, 0.12], [-0.7, 0.25], [0.45, 0.25], [-0.45, 0.35]]) { const q = c + 3 * Math.max(0, rise(-g * W.beside) - Math.abs(g) * W.beside * 1.15) + (blocked(sim, S, O.p.x - toe.x * g * W.beside, O.p.z - toe.z * g * W.beside) ? 5 : 0); if (q < bc) { bc = q; back = -Math.sign(g); far = Math.abs(g) * W.beside; } }; // 平常往脚跟那边退一步，板就在面前；那边是陡壁就少退一点或者往前跨
  S.hr = V(c.x - S.p.x, c.y - S.p.y, c.z - S.p.z); S.pk = S.pkV = 0; S.mode = 'hike'; S.modeT = 0; S.hikeV = 0; S.hikeYaw = yaw; S.unstrap = false; S.walkReq = 0; S.held = false; S.charge = S.chargeT = 0;
  S.wk = { ph: 'off', t: 0, D: W.off, face: yawOf(-toe.x * back, -toe.z * back), vy: 0, air: false, airT: 0, phase: 0, slide: 0, dev: 0, scan: 0, side: 0, up: 0, slope: 0, gait: 'stand', jump: true, dist: 0, hintT: 0, land: 0, run: false, back, far,
    bd: { p: V(O.p.x, O.p.y, O.p.z), q: { ...O.q } }, bv: V(S.v.x, 0, S.v.z), by: O.p.y - T.height(O.p.x, O.p.z), d0: 0, foot: 3 };
  S.p.y = O.p.y; S.p.x = O.p.x; S.p.z = O.p.z; S.th = S.phi = S.zeta = S.phiV = S.zetaV = S.thV = S.w = 0; S.gn = { ...S.n }; S.v = V(S.v.x, 0, S.v.z); S.esc = null; S.gut = null; S.hintT = 0;
}

/* 滑得快时按 F：先刹到 slow 以下再脱板；腾空、摔倒时等落地起身。再按一次取消 */
export function walkBrake(sim, S, i, dt) {
  if (S.mode !== 'ride' && S.mode !== 'skate') { if (S.mode === 'lift' || S.finished) S.walkReq = 0; return; } S.walkReq += dt; const W = sim.P.walk, v = len(S.v);
  if (v < W.slow || (S.walkReq > 5 && v < W.slow * 1.8)) { S.walkReq = 0; walkStart(sim, S); return; } if (S.walkReq > 9) { S.walkReq = 0; return; }
  i.brake = 1; i.crouch = i.push = i.steer = 0; i.jump = false; i.act = 0;
}

/* 往这边走 0.9 米会不会撞上树干、石头；能跨过去的和拨得开的幼树不算 */
function trunk(sim, x, z, dx, dz) {
  const L = sim._near && sim._near.list, y = sim.S.p.y; if (!L) return false; for (const o of L) { const ex = o.x - x, ez = o.z - z, t = ex * dx + ez * dz, R = o.r + sim.P.hit.rider + 0.02; if (t <= 0 || t > 0.9 + R || y > o.top - 0.05) continue; const q = Math.min(t, 0.9); if (Math.hypot(ex - dx * q, ez - dz * q) < R && !low(sim, o) && !bends(sim.P, o)) return true; } return false;
}

/* 想往 (dx, dz) 走一步：前面有多陡、有没有挡住 */
function probe(sim, S, dx, dz) {
  const x = S.p.x, z = S.p.z, h0 = Math.max(S.p.y, footing(sim, x, z)), a = footing(sim, x + dx * 0.45, z + dz * 0.45) - h0, b = footing(sim, x + dx * 1.2, z + dz * 1.2) - h0, W = sim.P.walk, sf = sim.T.surface(x + dx * 0.9, z + dz * 0.9, sim._surf), rk = sf.rock > 0.5 || sf.type === 'rock', lim = rk && !S.wk.free ? W.rock /* 四面都是岩壁：手脚并用也得让人出来 */ : W.snow;
  return { hit: trunk(sim, x, z, dx, dz), up: b / 1.2, near: a / 0.45, bar: Math.max(b - Math.max(1.2 * lim, W.step + 0.15) - ((rk && !S.wk.free) || !(S.wk.hold > 1.2) ? 0 : 1.4) /* 已经在陡壁上了：直着往上，不在半壁上来回找路 */, rk && !S.wk.free ? a - Math.max(0.45 * lim, W.step) : a - (S.wk.hold > 1.2 ? 2.8 : 2.2)) };
}

/* 平地跑、上坡慢、深雪慢。a 是前进方向的坡度（弧度），sl 是脚下的坡度 */
export function walkSpeed(P, a, sl, deep) { const W = P.walk, d = a / DEG, up = d >= 0 ? table(W.up, d) : table(W.down, -d), side = smooth(20 * DEG, 50 * DEG, sl); return Math.min(up, lerp(W.up[0][1], W.across, side)) * (1 - 0.4 * smooth(0.02, 0.55, deep) * (1 - 0.7 * smooth(38, 55, d))); } // 陡壁上是踢出来的脚窝，深不深差别不大

export function walkStep(sim, S, i, dt) {
  const P = sim.P, W = P.walk, T = sim.T, k = S.wk, F = i.walk && !S.lastWalk || i.interact && !S.lastInteract; k.t += dt; k.land = Math.max(0, k.land - 2.2 * dt);
  const e5 = 1 - Math.exp(-dt * 9); S.hr = V(lerp(S.hr.x, 0, e5), lerp(S.hr.y, 0.95, e5), lerp(S.hr.z, 0, e5));
  if (k.ph === 'off') offStep(sim, S, k, F, dt); else if (k.ph === 'on') { if (onStep(sim, S, k, F, dt)) return; }
  else if (F && !k.air) { onStart(sim, S, k, i); }
  else move(sim, S, k, i, dt);
  /* 对外：速度、重心、雪面 */
  const sp = Math.hypot(S.v.x, S.v.z); S.sp = Math.hypot(sp, k.air ? k.vy : 0); S.hikeV = sp; S.c = add(S.p, S.hr); S.h = 0.95; S.surf = T.surface(S.p.x, S.p.z, sim._surf).type;
  const e = 0.5, gx = (T.height(S.p.x + e, S.p.z) - T.height(S.p.x - e, S.p.z)) / (2 * e), gz = (T.height(S.p.x, S.p.z + e) - T.height(S.p.x, S.p.z - e)) / (2 * e), q = 1 - Math.exp(-dt * 10), g = S.gn, n = norm(V(-gx, 1, -gz)); S.gn = norm(V(lerp(g.x, n.x, q), lerp(g.y, n.y, q), lerp(g.z, n.z, q))); k.slope = Math.atan(Math.hypot(gx, gz)); k.gx = gx; k.gz = gz;
  { const l = Math.hypot(gx, gz); if (l > 1e-4) { const x = gx / l * e, z = gz / l * e, h = T.height(S.p.x, S.p.z); k.hold = Math.max(0, Math.min(T.height(S.p.x + x, S.p.z + z) - h, h - T.height(S.p.x - x, S.p.z - z)) / e); } else k.hold = 0; } // 坎底、墙根：只要有一边是平的就站得住
  if (k.ph !== 'on') { const w = 1 - Math.exp(-dt * 12), u = norm(V(lerp(S.n.x, 0, w), lerp(S.n.y, 1, w), lerp(S.n.z, 0, w))); S.n = u; S.t = tangent(V(Math.sin(S.hikeYaw), 0, -Math.cos(S.hikeYaw)), u); }
}

function offStep(sim, S, k, F, dt) {
  const W = sim.P.walk, T = sim.T, u = Math.min(1, k.t / k.D), yaw = S.hikeYaw, toe = side(sim, yaw), f = Math.exp(-dt * 9);
  if (k.foot === 3 && u > 0.26) { k.foot = 1; sim.emit('strap', { foot: 'rear', on: false }); } if (k.foot === 1 && u > 0.5) { k.foot = 0; sim.emit('strap', { foot: 'front', on: false }); }
  k.bv.x *= f; k.bv.z *= f; const b = k.bd.p; b.x += k.bv.x * dt; b.z += k.bv.z * dt; b.y = T.height(b.x, b.z) + k.by; if (Math.hypot(k.bv.x, k.bv.z) > 0.05) { const s = seat(T, b.x, b.z, yaw); k.bd.q = slerpQ(k.bd.q, s.q, 1 - Math.exp(-dt * 14)); }
  const d = lerp(k.d0, (k.far ?? W.beside) * k.back, smooth(0.15, 0.75, u)), on = k.t > dt * 1.5; if (on) { k.sx = clamp((k.sx || 0) + S.p.x - k.px, -1, 1); k.sz = clamp((k.sz || 0) + S.p.z - k.pz, -1, 1); } else k.sx = k.sz = 0; const x = b.x + toe.x * d + k.sx, z = b.z + toe.z * d + k.sz; k.px = x; k.pz = z; /* 被树、石头挤开多少就留着，不和它较劲 */ S.v = V((x - S.p.x) / dt, 0, (z - S.p.z) / dt); S.p.x = x; S.p.z = z; S.p.y = lerp(b.y, footing(sim, x, z), smooth(0.1, 0.6, u)); k.gait = 'off';
  if (F && k.t > 0.1) { onStart(sim, S, k, null, true); return; }
  if (u >= 1) { k.ph = 'walk'; k.t = 0; k.early = W.tail; k.dist = 0; k.bd = null; k.gait = 'stand'; k.foot = 0; S.v = V(); sim.emit('hike', { on: true }); }
}

/* 上板。慢走或站着：板放在面前、板头朝要去的方向，前脚后脚依次踩进去；跑着：板往前一放，带着速度踏上去 */
function onStart(sim, S, k, i, same) {
  const W = sim.P.walk, T = sim.T, v = Math.hypot(S.v.x, S.v.z), dir = v > 0.5 ? yawOf(S.v.x, S.v.z) : S.hikeYaw, here = seat(T, S.p.x, S.p.z, dir), rise = v > 0.5 ? (T.height(S.p.x + S.v.x / v * 2, S.p.z + S.v.z / v * 2) - S.p.y) / 2 : 0, run = !same && v > W.runOn && rise < 0.12;
  let yaw = dir, B; if (same) { yaw = S.hikeYaw; B = k.bd.p; } else {
    if (!run && here.slope > 0.07) { const D = 1 / DEG, d = wrap(dir - here.down) * D; /* 朝着山上时板头斜着指下坡，挑手里的板转得过去的那一边 */ yaw = here.down + DEG * (Math.abs(d) <= 110 ? clamp(d, -70, 70) * (v > 0.5 ? 1 : 0.5) : d > 0 ? clamp(d - 120, 56, 70) : d < -160 ? 70 : clamp(d + 78, -82, -56)); }
    if (run) B = V(S.p.x + S.v.x * W.hop, 0, S.p.z + S.v.z * W.hop); else { const g = same ? 0 : 0.1, x0 = S.p.x, z0 = S.p.z; S.p.x += S.v.x * g; S.p.z += S.v.z * g; const b = spot(sim, S, yaw); S.p.x = x0; S.p.z = z0; yaw = b.yaw; B = V(b.x, 0, b.z); }
  }
  k.ph = 'on'; k.t = 0; k.D = run ? W.hop : W.on; k.run = run; k.yaw = yaw; k.yaw0 = S.hikeYaw; k.face0 = k.face; k.to = { x: B.x, z: B.z }; if (run) { k.to.x = S.p.x + S.v.x * k.D; k.to.z = S.p.z + S.v.z * k.D; } k.p0 = { x: S.p.x, y: S.p.y, z: S.p.z }; k.bv = run ? V(S.v.x, 0, S.v.z) : V(); k.v0 = run ? null : { x: S.v.x, z: S.v.z }; k.n0 = { ...S.n }; k.slide = 0; k.foot = 0; k.gait = 'on'; k.same = !!same;
  k.bd = boardAt(sim, k, 0);
}
const blocked = (sim, S, x, z) => !!(sim._near && sim._near.list.some((o) => !low(sim, o, 0.15) && Math.hypot(o.x - x, o.z - z) < o.r + 0.3));
const boardAt = (sim, k, t) => { const s = seat(sim.T, k.to.x - k.bv.x * (k.D - t), k.to.z - k.bv.z * (k.D - t), k.yaw); return { p: s.p, q: s.q, n: s.n, t: s.t }; };

function onStep(sim, S, k, F, dt) {
  const W = sim.P.walk, u = Math.min(1, k.t / k.D), s = boardAt(sim, k, Math.min(k.t, k.D)), a = smooth(k.run ? 0.2 : 0.5, 0.94, u);
  if (F && k.t > 0.08 && u < 0.6) { const toe = side(sim, k.yaw); k.ph = 'off'; k.t = k.D * 0; k.D = W.off * 0.8; k.foot = 0; k.d0 = (S.p.x - s.p.x) * toe.x + (S.p.z - s.p.z) * toe.z; k.back = Math.sign(k.d0) || -1; S.hikeYaw = k.yaw; k.by = 0; k.bd = { p: s.p, q: s.q }; if (Math.abs(k.d0) < 0.05) k.d0 = 0; return false; } // 反悔：板拿回来
  if (k.foot === 0 && u > (k.run ? 0.7 : 0.78)) { k.foot = 1; sim.emit('strap', { foot: 'front', on: true }); } if (k.foot === 1 && u > (k.run ? 0.92 : 0.96)) { k.foot = 3; sim.emit('strap', { foot: 'rear', on: true }); }
  k.bd = { p: s.p, q: s.q }; const bx = s.p.x, bz = s.p.z, g = k.v0 ? 0.1 * (1 - Math.exp(-k.t / 0.1)) : 0 /* 走着停下来放板：先收住步子 */, x0 = k.p0.x + k.bv.x * k.t + (k.v0 ? k.v0.x * g : 0), z0 = k.p0.z + k.bv.z * k.t + (k.v0 ? k.v0.z * g : 0), x = lerp(x0, bx, a), z = lerp(z0, bz, a), y = lerp(footing(sim, x, z), s.p.y, a);
  S.v = V((x - S.p.x) / dt, 0, (z - S.p.z) / dt); S.p.x = x; S.p.y = y; S.p.z = z; S.hikeYaw = wrap(k.yaw0 + wrap(k.yaw - k.yaw0) * smooth(0, 0.9, u));
  const toe = side(sim, k.yaw), tw = yawOf(toe.x, toe.z), back = !k.run && (k.p0.x - k.to.x) * toe.x + (k.p0.z - k.to.z) * toe.z > 0.05; k.face = wrap(k.face0 + wrap(tw + (back ? Math.PI * (1 - smooth(0.4, 0.95, u)) : 0) - k.face0) * smooth(k.run ? 0.3 : 0, k.run ? 0.95 : 0.62, u));
  const b = smooth(0.1, 1, u); S.n = norm(V(lerp(k.n0.x, s.n.x, b), lerp(k.n0.y, s.n.y, b), lerp(k.n0.z, s.n.z, b))); S.t = tangent(V(lerp(Math.sin(S.hikeYaw), s.t.x, b), lerp(0, s.t.y, b), lerp(-Math.cos(S.hikeYaw), s.t.z, b)), S.n);
  if (u < 1) return false;
  const l = S.look, v = Math.hypot(k.bv.x, k.bv.z), sp = k.run ? v * 1.06 + 0.2 : 0; sim._put(S, bx, bz, k.yaw, sp); S.look = l; S.mode = 'ride'; S.modeT = 0; S.graceT = 1; S.landT = S.time; S.wk = null; sim.emit('hike', { on: false, run: k.run }); return true;
}

function move(sim, S, k, i, dt) {
  if (k.early > 0) k.early -= dt; const P = sim.P, W = P.walk, T = sim.T, M = i.move, p = S.p, g = P.g; let dx = 0, dz = 0, mag = 0;
  if (M) { mag = Math.min(1, Math.hypot(M.x, M.z)); if (mag > 0.05) { dx = M.x / Math.hypot(M.x, M.z); dz = M.z / Math.hypot(M.x, M.z); } else mag = 0; }
  else { S.hikeYaw = wrap(S.hikeYaw + i.steer * P.move.hikeTurn * dt); const f = i.push > 0.1 ? i.push : i.brake > 0.1 ? -0.35 * i.brake : 0; mag = Math.abs(f); if (mag) { dx = Math.sin(S.hikeYaw) * Math.sign(f); dz = -Math.cos(S.hikeYaw) * Math.sign(f); } }
  const v = Math.hypot(S.v.x, S.v.z);
  /* 身体转向：第一人称跟镜头，其它时候跟着走的方向 */
  { const back = !M && i.brake > 0.1, want = Number.isFinite(i.face) ? i.face : mag ? (back ? S.hikeYaw : yawOf(dx, dz)) : !M && Math.abs(i.steer) > 0.05 ? S.hikeYaw : null; if (want !== null) { const e = wrap(want - k.face), tn = k.early > 0 ? lerp(W.turn, 2.2, Math.min(1, k.early / W.tail)) : W.turn /* 板还没拿好，转身慢一点 */, r = clamp(e * 11, -tn, tn) * dt; k.face = wrap(k.face + (Math.abs(r) > Math.abs(e) ? e : r)); if (M) { const h = wrap((Number.isFinite(i.face) ? i.face : want) - S.hikeYaw), q = clamp(h * 8, -W.turn, W.turn) * dt; S.hikeYaw = wrap(S.hikeYaw + (Math.abs(q) > Math.abs(h) ? h : q)); } } }
  if (k.air) { // 空中：能稍微调一点方向；前面比膝盖高的就挡住
    k.airT += dt; k.vy -= g * dt; if (mag) { S.v.x += (dx * mag * 2.6 - S.v.x) * 1.2 * dt; S.v.z += (dz * mag * 2.6 - S.v.z) * 1.2 * dt; } let nx = p.x + S.v.x * dt, nz = p.z + S.v.z * dt; const h1 = footing(sim, nx + S.v.x * 0.06, nz + S.v.z * 0.06); if (h1 > p.y + 0.4) { nx = p.x; nz = p.z; S.v.x *= 0.5; S.v.z *= 0.5; }
    p.x = nx; p.z = nz; p.y += k.vy * dt; const h = footing(sim, p.x, p.z); k.gait = 'air'; k.jump = i.jump; if (p.y <= h && k.vy < 1) { k.air = false; const hit = -k.vy; k.land = clamp(hit / 6, 0.15, 1); p.y = h; k.vy = 0; const q = lerp(1, 0.35, smooth(3, 8, hit)); S.v.x *= q; S.v.z *= q; sim.emit('step', { land: true, v: hit }); } return;
  }
  if (i.jump && !k.jump && k.land < 0.5) { k.jump = true; k.air = true; k.airT = 0; k.vy = W.jump * (k.slide ? 0.7 : 1); k.slide = 0; if (mag && v < 1.2) { S.v.x += dx * 0.9; S.v.z += dz * 0.9; } sim.emit('step', { jump: true }); return; } k.jump = i.jump;
  { const a = k.at ||= { x: p.x, z: p.z }, far = Math.hypot(p.x - a.x, p.z - a.z); if (k.free) { if (far > 8) k.free = false; } else if (!mag || far > (k.wall ? 5 : 2.5)) { a.x = p.x; a.z = p.z; k.pin = 0; } else if ((k.pin = (k.pin || 0) + dt) > (k.wall ? 6 : 2.5)) k.free = true; } // 按着走却几秒没挪开：放开手脚爬，直到离开这里
  const sl = Math.hypot(k.gx ?? 0, k.gz ?? 0), gx = sl > 1e-4 ? k.gx / sl : 0, gz = sl > 1e-4 ? k.gz / sl : 0, sf = T.surface(p.x, p.z, sim._surf), deep = Math.min(0.6, sf.depth || 0), rock = sf.type === 'rock' || sf.rock > 0.5, down = -(dx * gx + dz * gz) * mag;
  /* 站不住的陡坡、或者一直往陡坡下走：坐着滑下去 */
  const stand = rock ? W.rock * (mag && down < 0.2 ? (k.free ? 9 : 1.3) : 1.05) : mag && down < 0.2 ? 9 /* 手脚都蹬进雪里，按着就不掉；太高的陡壁由 probe 拦 */ : W.sit; k.sit = down > 0.6 && (k.hold ?? 0) > W.slideAt ? (k.sit || 0) + dt : (k.hold ?? 0) > stand ? (k.sit || 0) + 2 * dt : Math.max(0, (k.sit || 0) - 2 * dt);
  if (!k.slide && k.sit > 0.3) { k.slide = 1; k.slideT = 0; }
  if (k.slide) {
    k.slideT += dt; const c = 1 / (1 + sl * sl), brk = mag ? lerp(0.30, 0.75, smooth(0.1, -0.5, down)) : 0.72, mu = Math.min(brk + 0.35 * deep, sl > stand ? sl * 0.7 : 9) * g * Math.sqrt(c); let ax = -g * sl * c * gx, az = -g * sl * c * gz; if (mag) { const c0 = Math.max(0, dx * gx + dz * gz); ax += (dx - c0 * gx) * 1.8; az += (dz - c0 * gz) * 1.8; } /* 往山上蹬没有用 */ S.v.x += ax * dt; S.v.z += az * dt; const q = Math.hypot(S.v.x, S.v.z), d = Math.min(q, (mu + 0.075 * q * q) * dt); if (q > 1e-6) { S.v.x *= 1 - d / q; S.v.z *= 1 - d / q; } k.gait = 'slide';
    if (k.slideT > 0.5 && ((sl < 0.36 && q < 2.4) || (q < 0.7 && (k.hold ?? 0) < stand * 0.96))) { k.slide = 0; k.sit = 0; }
  } else {
    let vm = 0; if (mag) { // 前面走不通就换条离得最近的路，沿着坎走；认准一边，不来回换
      if ((k.scan -= dt) <= 0) { k.scan = 0.05; let r = probe(sim, S, dx, dz); const d0 = k.dev; k.dev = 0; if (r.bar > 0 || r.hit) { const bar = r.bar > 0; let best = 1e9; for (let q = 1; q <= (r.hit ? 22 : 16); q++) { const a = (q & 1 ? 1 : -1) * ((q + 1) >> 1) * 15 * DEG, c = Math.cos(a), s = Math.sin(a), o = probe(sim, S, dx * c - dz * s, dx * s + dz * c), w = Math.abs(a) + 1.2 * Math.max(0, o.up - 0.6) + (d0 && Math.sign(a) !== Math.sign(d0) ? 0.8 : 0) + (o.hit ? 3.5 : 0) + (o.bar > 0 ? 9 + o.bar : 0); if (w < best) { best = w; k.dev = a; r = o; } } if (best > 9) { k.dev = 0; if (bar) r.shut = true; } } k.brush = !!(sim._near && sim._near.list.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.5 && !low(sim, o) && bends(sim.P, o))); k.up = r.up; k.nearUp = r.near; k.shut = !!r.shut; }
      if (k.dev) { const c = Math.cos(k.dev), s = Math.sin(k.dev), x = dx * c - dz * s; dz = dx * s + dz * c; dx = x; }
      if (rock && !k.free && (k.hold ?? 0) > W.rock * 0.85) { const c = dx * gx + dz * gz; if (c > 0) { dx -= c * gx; dz -= c * gz; const l = Math.hypot(dx, dz), side = dx * -gz + dz * gx; if (l > 0.15) k.side = Math.sign(side); const w = k.side || 1; dx = -gz * w; dz = gx * w; k.wall = true; } } else if (k.dev === 0) k.wall = false; if (k.dev) k.wall = true; // 贴着岩壁：只留沿着壁走的分量
      const a = Math.atan(k.up); vm = walkSpeed(P, a, k.slope, deep) * mag * (k.dev ? 0.85 : 1); if (k.nearUp > 0.9 && k.up < 0.6) vm = Math.min(vm, 1.5); /* 跨坎、上台阶 */ if (k.shut) vm = 0; vm *= 1 - 0.75 * k.land; if (k.early > 0) vm *= lerp(1, 0.45, Math.min(1, k.early / W.tail)); /* 刚下板：边迈步边把板提到身侧 */ if (k.brush) vm *= 0.7; /* 拨开幼树 */
    } else { k.dev = 0; k.up *= 1 - Math.min(1, 6 * dt); }
    const r = 1 - Math.exp(-dt * (vm > v ? 5.5 : 8)); S.v.x += (dx * vm - S.v.x) * r; S.v.z += (dz * vm - S.v.z) * r; if (!mag && v < 0.03) S.v.x = S.v.z = 0; k.gait = v < 0.12 && !mag ? 'stand' : k.up > 0.9 ? 'climb' : v > 2.05 ? 'jog' : 'walk';
  }
  const q = Math.hypot(S.v.x, S.v.z); p.x += S.v.x * dt; p.z += S.v.z * dt; const h = footing(sim, p.x, p.z), y = Math.max(Math.min(h, p.y + (2.2 + 1.35 * q * Math.max(0.2, k.hold ?? 0)) * dt), p.y - (q * 1.5 + 1.2) * dt); // 踩空：地面掉得比走的还快；上坎：身体跟着腿抬上去，不是一下子窜上去
  if (y - h > 0.32) { k.air = true; k.airT = 0; k.vy = -Math.min(2.5, q * 0.4); p.y = y; } else p.y = y;
  k.long = mag && k.gait === 'climb' ? (k.long || 0) + dt : Math.max(0, (k.long || 0) - dt * 0.7); if (k.long > 10 && !k.told) { k.told = true; k.tell = 5; } if (k.long < 1) k.told = false; k.tell = Math.max(0, (k.tell || 0) - dt); // 爬了十秒还没上去：提示一次可以回安全点
  k.dist += q * dt; const L = strideLen(q, k.up, deep); k.phase = (k.phase + q * dt / L) % 1;
  if (S.tick % 30 === 0) { const s = seat(T, p.x, p.z, 0); let ok = false; if (s.slope > 0.13 && s.slope < 0.75 && !k.slide && deep < 0.6) { const ux = Math.sin(s.down), uz = -Math.cos(s.down), a = T.height(p.x + ux * 6, p.z + uz * 6), b = T.height(p.x + ux * 15, p.z + uz * 15); ok = p.y - a > 0.6 && a - b > 0.8 && !blocked(sim, S, p.x + ux * 1.5, p.z + uz * 1.5); } k.hintT = ok && k.dist > 6 ? 1 : 0; }
}
/* 一整步（左右各一脚）走多远：越快跨得越大，上坡、深雪里步子小 */
export const strideLen = (v, up, deep) => clamp(0.52 + 0.56 * v, 0.62, 2.5) * (1 - 0.32 * smooth(0.1, 0.9, up)) * (1 - 0.2 * smooth(0.1, 0.5, deep));

export function walkPublish(sim, S, o) {
  const k = S.wk; o.normal = { ...S.gn }; const u = k.ph === 'walk' ? 0 : Math.min(1, k.t / k.D);
  o.hike = { speed: S.hikeV, strap: k.ph === 'walk' ? 0 : 1 - u, ph: k.ph, u, run: k.ph === 'on' && k.run, gait: k.gait, phase: k.phase, face: k.face, up: Math.atan(k.up), air: k.air, vy: k.air ? k.vy : 0, airT: k.air ? k.airT : 0, slide: !!k.slide, land: k.land, foot: k.foot, board: k.bd ? { pos: { ...k.bd.p }, quat: { ...k.bd.q } } : null };
  o.hint = k.tell > 0 ? 'safe' : k.ph === 'walk' && k.hintT > 0 && !k.air ? 'board' : null;
}

