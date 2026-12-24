/* Q / E 动作：什么时候给提示、按下后怎么做完。
   状态全在 S.mo（节奏、历史、提示）和 S.mv（正在做的动作）里，都是普通对象，倒带和存档照常工作。
   没有调用 sim.setMoves 之前整套不开，滑行和以前逐位相同。
   一个动作三段：wind 起手（贴雪蓄力）→ go 做动作 → out 收尾。空中部分的转动在 fly.js。 */
import { V, clamp, lerp, smooth, wrap, cross } from './vec.js';
import { MOVES, MOVE, STYLES, EXTRAS } from '../game/styles.data.js';
import { profile, preview, flight, bestPush, landing, landSpot, landSafe, clearAhead, pathClear, rough, popSpeed } from './predict.js';
import { needTime, startFly } from './fly.js';
import { bends, lookOut, pipeTail } from './guard.js';

const DEG = Math.PI / 180, SLOT = ['', 'Q', 'E'];
const DEF = { ...EXTRAS, ...MOVE }; // 正在做的动作可能是附带动作，按编号查它
export const PACE = {
  every: 16, // 每多少个子步看一次前方（1/15 s）
  wall: 0.54, // 上墙：按下时还估得出这么久的滞空，才冲得到沿口 s
  slip: 0.9, // 露面以后，滞空差到需要的九成以下才算做不成了
  again: 4, // 看中一个台口以后，隔多少个子步看第二眼（1/60 s）：台口不等人
  late: 0.25, // 第二眼才定下来的台口，离最晚的起蹬至少还有这么久才给：人来得及按 s
  hold: 0.5, // 提示露面后至少留多久 s；这段时间里按下去，给当时做得成的
  life: 1.5, // 没人理的提示多久收起 s
  lead: 0.9, // 就地动作的提示圈多久收到底 s
  press: 0.15, // 蹬伸到离地要多久 s：预约后离台口这么久时开始蹬
  crouch: 0.3, // 蹲下蓄力至少要多久 s
  perfect: 0.12, // “完美”时机的半宽 s
  chain: 0.6, // 一个动作结束后多久内接上算连段 s
gap: { 1: 3.4, 2: 1.6, 3: 0.4 }, home: { 1: 2.6, 2: 1.2, 3: 0.2 }, // 上一次提示出现后，隔多久才再给小 / 中 / 大。连段窗口里的接招不受限
  after: 1.5, // 小动作做完、落地以后，还要有这么久的路是空的 s
  dodge: 1.4, // 这么久之内会撞上，做不成的动作就换成“闪开” s
  dry: 5.5, // 这么久没有任何提示，就不再给大动作让位，小动作的条件也放宽 s
  wait: 3, // 前面 3 秒内有中、大机会时，小的先不给；最多让这么久 s
  idle: 7, // 一直没人理会时的间隔 s
};
/* 触发条件编号（设计稿第九节的 23 条） */
export const WHY = { lip: 1, roll: 2, steep: 3, wall: 4, bank: 5, hop: 6, bump: 7, arc: 8, link: 9, rhythm: 10, cruise: 11, brake: 12, ice: 13, powder: 14, object: 15, sapling: 16, gap: 17, gate: 18, land: 19, save: 20, gust: 21, getup: 22, pose: 23 };
const BORROW = { Q: ['indy', 'melon', 'toe_drag', 'heel_drag', 'press_nose'], E: ['sp180', 'swap', 'sp360', 'press_tail', 'deep'] }; // 本流派没有合适动作时，从这里借小动作

export const freshMo = () => ({ offers: [], q: 0, e: 0, hist: [], lastEnd: -9, lastOffer: -9, shown: -9, ignored: 0, chain: 0, chainT: -9, calm: -9, held: 0, arcS: 0, arcN: 0, arcT: 0, act: 0, seen: {}, sw: 0, no: '', fan: 0, ahead: null, aheadT: -9, pend: null, queue: null });

export function setMoves(sim, o) {
  if (!o) { sim.moves = null; sim.S.mo.offers = []; return; }
  const own = {}, fresh = { ...(sim.moves ? sim.moves.fresh : {}) }, known = (id) => MOVE[id]; for (const id of o.owned || []) if (known(id)) { own[id] = 1; if (sim.moves && !sim.moves.owned[id]) fresh[id] = 1; }
  for (const id of o.fresh || []) if (own[id]) fresh[id] = 1; const set = (a) => Object.fromEntries((a || []).filter(known).map((id) => [id, 1]));
  sim.moves = { scout: !!o.scout /* 远处大机会的预告，兑现率只有一半左右，默认不开 */, owned: own, fav: set(o.fav), off: set(o.off), fresh, more: MOVES.reduce((c, m) => { if (own[m.id] && m.need) c[m.style] = (c[m.style] || 0) + 1; return c; }, {}) /* 每个流派后来解锁了几个 */ };
}

/* ---------- 从已解锁的动作里挑 ---------- */
/* 越大越优先，刚做过的往后排，常用的靠前，刚解锁还没做过的最前。同分按总表顺序，保证确定 */
function rank(sim, S, m) {
  const M = sim.moves, h = S.mo.hist, i = h.lastIndexOf(m.id), ago = i < 0 ? 9 : h.length - 1 - i; let v = m.size * 1.5 + (m.kind === 'air' ? needTime(sim, m) : 0);
  v -= ago === 0 ? 4 : ago === 1 ? 2.6 : ago === 2 ? 1.5 : ago === 3 ? 0.7 : 0; if (M.fav[m.id]) v += 1.6; if (M.fresh[m.id]) v += 20; return v;
}
/* 上一眼已经看中的那个，还做得成就接着用它 */
const again = (S, kind, slot, ok) => { const p = S.mo.pend, m = p && p.kind === kind && S.time - p.t < 0.1 && p[slot] ? DEF[p[slot]] : null; return m && ok(m) ? m : null; };
function pick(sim, S, slot, ok, lean = 0, mix = false) {
  const M = sim.moves; let best = null, bv = -1e9; const go = (m, pen) => { if (m.slot !== slot || M.off[m.id] || !ok(m)) return; let v = rank(sim, S, m) - pen; if (lean && m.air && m.air.flip) v += lean * m.air.flip > 0 ? 6 : -3; if (v > bv) { bv = v; best = m; } };
  for (const m of MOVES) if (m.style === sim.style && M.owned[m.id]) go(m, 0); if (!best || mix) for (const id of BORROW[slot]) { const m = MOVE[id]; if (m.style !== sim.style) go(m, m.ground && m.ground.act === 'press' ? 5 : 2.2); } return best;
}

/* ---------- 能不能做 ---------- */
const reg = (sim) => (sim.P.stance === 'goofy' ? -1 : 1);
/* 往右拐时踩的是哪条刃：1 前刃（脚尖），−1 后刃。turn 是相对行进方向的左右 */
const sideOf = (sim, S, turn) => Math.sign(turn) * S.dir * reg(sim);
const fall = (S) => Math.atan2(Math.hypot(S.n.x, S.n.z), S.n.y);
/* 行进方向到下坡方向的有号角，右为正 */
export function offFall(S) { const l = Math.hypot(S.v.x, S.v.z), gl = Math.hypot(S.n.x, S.n.z); if (l < 0.5 || gl < 0.02) return 0; return -wrap(Math.atan2(S.v.x, -S.v.z) - Math.atan2(S.n.x, -S.n.z)); }

/* 压弯能不能做：雪够不够硬、够不够快、弯完之后不会横到停下。turn = 往哪边 */
function arcOk(sim, S, g, turn, X, strict) {
  const v = S.sp; if (v < (strict ? g.v : Math.min(g.v, NOVICEV)) || v > 24 || X.slope > 38 * DEG || X.rough > 0.5) return false; const loose = S.loose, ice = S.surf === 'ice' || S.surf === 'lake';
  if (g.snow === 'ice' && !ice) return false; if (g.snow === 'soft' && loose < 0.55) return false; if (!g.snow && ice && g.g > 1.1) return false;
  if (g.side && sideOf(sim, S, turn) !== g.side) return false; return room(sim, S, g, turn) > 0.35 && smoothArc(sim, S, g, turn, strict);
}
/* 刚学会这个流派，手上只有起始那几个：弯的条件放宽一点，好让人很快把每个都试一遍；解锁过新的就照原来的尺度，免得长弯太多、别的动作出不来 */
const novice = (sim, m) => m.style === sim.style && !sim.moves.more[m.style];
/* 沿着要压的那条弧看 1.3 秒：人不蹬、顺着惯性走，雪面掉下去超过 ARCLIFT 米才算颠离，腿伸一伸就跟得上的小起伏不算；迎面太陡的包也不压 */
const ARCLIFT = 0.12; const NOVICEV = 5.5; // 刚学会时，弯从多快起就提示 m/s：新手本来就滑得慢
function smoothArc(sim, S, g, turn, strict) {
  const T = sim.T, v = Math.max(S.sp, 4), l = Math.hypot(S.v.x, S.v.z) || 1, R = v * v / (g.g * sim.P.g * 0.85), n = 13, ds = v * 1.3 / n, c = Math.cos(ds / R), q = Math.sin(ds / R) * Math.sign(turn); let dx = S.v.x / l, dz = S.v.z / l, x = S.p.x, z = S.p.z, h0 = S.p.y, m0 = S.v.y / l, m1 = m0, y = h0, vy = m0 * v; const dt = ds / v;
  for (let k = 0; k < n; k++) { const a = dx * c - dz * q; dz = dz * c + dx * q; dx = a; x += dx * ds; z += dz * ds; const h = T.height(x, z), m = (h - h0) / ds, w = v * v / ds; vy -= sim.P.g * dt; y += vy * dt; if (y < h) { y = h; vy = m * v; } const bump = w * (m - m0) > 2.2 * sim.P.g; if (strict ? k && (bump || w * ((m0 + m1) / 2 - m) > 0.62 * sim.P.g * (k > 1 ? 1.5 : 1)) : bump || y - h > ARCLIFT) return false; m1 = m0; m0 = m; h0 = h; } return true;
}
/* 往这边还能拐多少弧度，才到“横得滑不动”的角度 */
function room(sim, S, g, turn) { const s = Math.tan(fall(S)); if (s < 0.05) return 1.2; const lim = Math.min(82 * DEG, Math.acos(clamp(0.09 / s, 0.1, 0.95)) + 0.25), a = -offFall(S) * Math.sign(turn); return lim - a; }

/* 小动作做完以后的路：直着走、照现在的弯走，都不能撞上。loose = 已经露面的，放宽一点 */
const bendOf = (S) => { const v = Math.max(S.sp, 4), a = Math.abs(S.key) > 0.25 ? Math.sign(S.key) * 4.5 : clamp(S.aP || 0, -6, 6); return clamp(a / (v * v), -0.08, 0.08); };
function after(sim, S, x, z, dx, dz, v, sec, loose) { const d = v * (loose ? sec * 0.75 : sec), h = loose ? 0.55 : 0.8, K = bendOf(S); return pathClear(sim, x, z, dx, dz, d, 0, h) && (Math.abs(K) < 0.004 || pathClear(sim, x, z, dx, dz, d, K, h)); }
function groundOk(sim, S, m, X) {
  const g = m.ground, v = S.sp; if (!X.clear) return false; if (m.size < 3 && !m.extra && !X.dry) { /* 太久没有提示时照原来的尺度看，不然密林里一直没得按 */ const [dx, dz] = PATH(S), T = g.act === 'hop' ? 0.5 : g.act === 'arc' || g.act === 'loop' ? 0 : g.dur; if (!(T ? after(sim, S, S.p.x, S.p.z, dx, dz, v, T + PACE.after, X.loose) : pathClear(sim, S.p.x, S.p.z, dx, dz, v * (X.loose ? 1.2 : 1.6), X.turn * g.g * 0.85 * sim.P.g / Math.max(v * v, 30), 0.8))) return false; }
  switch (g.act) {
    case 'arc': return X.turn !== 0 && arcOk(sim, S, g, X.turn, X, !novice(sim, m));
    case 'hop': return Math.abs(S.phi) < (sim.A.air < 0.5 ? 44 : 50) * DEG && X.link && v > g.v && v < 22 && X.rough < 0.4 && X.slope < 43 * DEG && X.open(1.2);
    case 'loop': return X.turn !== 0 && v > g.v && v < 12.8 /* 再快圈就太大，爬得太高 */ && S.loose < 0.6 && S.surf !== 'ice' && S.surf !== 'lake' && X.slope < 14 * DEG /* 再陡，后半圈往上走就没速度了 */ && Math.abs(offFall(S)) < 50 * DEG && Math.abs(offFall(S)) > 8 * DEG /* 正对着坡下起弯，绕回来全是上坡 */ && loopOk(sim, S, g, X.turn);
    case 'press': case 'spin': case 'slide': case 'layspin': {
      const ice = S.surf === 'ice' || S.surf === 'lake'; if (g.snow === 'ice' && !ice) return false;
      if (g.act === 'layspin' && !g.hand) return v > g.v && v < 14 && X.slope < 20 * DEG && X.rough < 0.25 && S.loose < 0.6 && X.open(1.6);
      const dry = g.act === 'press' && X.dry; return v > g.v && v < (dry ? 16 : g.act === 'press' ? 11 : 10) && X.slope < (dry ? 44 : g.act === 'press' ? 25 : 17) * DEG && X.rough < (g.act === 'press' ? 0.3 : 0.22) && (S.sn ? S.sn.depth : 0) < (g.act === 'press' ? (g.end < 0 ? 1.1 : 0.35) : 0.2) && Math.abs(S.phi) < (dry ? 34 : 26) * DEG /* 粉雪里压板尾没事，压板头会扎进去 */ && X.open(1.2);
    }
  } return false;
}
const LOOP = 12.5 * DEG;
/* 整圈刻滑：圆里要没有树石，坡面要平顺，上坡那半圈的速度要够 */
function loopOk(sim, S, g, turn) {
  const T = sim.T, l = Math.hypot(S.v.x, S.v.z) || 1, hx = S.v.x / l, hz = S.v.z / l, sx = -hz * Math.sign(turn), sz = hx * Math.sign(turn), R = Math.max(4, 0.78 * S.sp * S.sp / (g.g * sim.P.g)), cx = S.p.x + sx * R, cz = S.p.z + sz * R, h0 = S.p.y, nx = -S.n.x / S.n.y, nz = -S.n.z / S.n.y;
  if (T.collidersNear && T.collidersNear(cx, cz, R + 2).some((o) => { const d = Math.hypot(o.x - cx, o.z - cz); return d < R + 2 + o.r; })) return false;
  for (let k = 0; k < 10; k++) { const a = k * 0.6283, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R, h = T.height(x, z); if (Math.abs(h - (h0 + nx * (x - S.p.x) + nz * (z - S.p.z))) > 0.09 * R) return false; if (S.sp * S.sp - 2 * sim.P.g * (h - h0) < 45) return false; if (T.slope(x, z) > LOOP) return false; /* 圈里哪一段太陡，后半圈都会没速度 */ const s = T.surface(x, z, sim._surf2 ||= {}).type; if (s === 'rock' || s === 'ice' || s === 'lake' || s === 'wood') return false; } return true;
}

/* ---------- 附带动作：不计分、不占节奏 ---------- */
const smoothAhead = (sim, S) => { const B = profile(sim, S, 1.1); return B.n && rough(B, 1) < 0.16; };
const PATH = (S) => { const l = Math.hypot(S.v.x, S.v.z) || 1; return [S.v.x / l, S.v.z / l, l]; };
function extraOk(sim, S, m, X) { const a = m.ground && m.ground.act; return a === 'pose' ? S.sp < 0.8 && !S.key : a === 'spin' ? X.clear && S.sp > 2.5 : true; }
function extras(sim, S) {
  const mo = S.mo, t = S.time, put = (list, why, lead, keep, d = {}) => { show(sim, S, list.map((id) => offer(S, EXTRAS[id].slot, EXTRAS[id], { tier: 1, why, t: lead, lead: Math.max(lead, 0.05), keep, ...d }))); return true; };
  /* 停下来看风景：站定 1.2 秒后给一次，走开 15 米再给下一次 */
  if (S.sp < 0.5 && !S.key && !S.finished) { mo.still = (mo.still || 0) + PACE.every / 240; if (mo.still > 2 && !(mo.pose && Math.hypot(S.p.x - mo.pose.x, S.p.z - mo.pose.z) < 15)) { mo.pose = { x: S.p.x, z: S.p.z }; return put(['pose_a', 'pose_b'], WHY.pose, 0.4, 4); } return false; } mo.still = 0;
  if (blocked(sim, S)) return false;
  /* 手刚撑了一下雪、身子还没稳：顺势转出来 */
  if (S.hand > 0.2 && S.bal < 0.75 && S.sp < 11 && t - (mo.saveT ?? -9) > 4 && fall(S) < 26 * DEG && (S.sn ? S.sn.depth : 0) < 0.35 && Math.abs(S.phi) < 0.5 && clearAhead(sim, S, 1.2, 1.1) && smoothAhead(sim, S)) { mo.saveT = t; return put(['save_spin'], WHY.save, 0.15, 0.55); }
  return t - mo.lastOffer > 1.2 && bonk(sim, S, put);
}
/* 路正中有矮桩、矮石头：算准起跳点，让板头从顶上蹭过去 */
const BK = { t: 0 };
function bonk(sim, S, put) {
  const T = sim.T, [dx, dz, l] = PATH(S); if (!T.collidersNear || l < 4 || l > 15 || Math.abs(S.phi) > 0.35) return false; const d = l * 1.2; let hit = null, u0 = 0;
  for (const o of T.collidersNear(S.p.x + dx * d / 2, S.p.z + dz * d / 2, d / 2 + 2) || []) { const u = (o.x - S.p.x) * dx + (o.z - S.p.z) * dz, w = Math.abs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) - o.r; if (u < l * 0.5 || u > d || w > 0.2 || o.r > 1.1 || o.top - T.height(o.x, o.z) > 0.75) continue; if (hit) return false; hit = o; u0 = u; }
  if (!hit) return false; const B = profile(sim, S, 1.3), R = hit.r + 0.35; if (!B.n) return false;
  for (let tp = 0.32; tp < u0 / l; tp += 0.04) for (const k of [0.7, 1]) { const f = preview(sim, S, B, tp - PACE.crouch, tp, k, BK); if (f.i < 0 || f.t < 0.36) continue; const at = (u) => { const q = (u - B.s[f.i]) / f.vh; return q < 0.04 || q > f.t - 0.04 ? -1 : B.h[f.i] + f.vy * q - sim.P.g * q * q / 2 - hit.top + 0.2 * smooth(0.04, 0.2, q) * smooth(0.04, 0.28, f.t - q) /* 收腿把板提起来 */; }, a = Math.min(at(u0 - R), at(u0 + R)), c = at(u0); if (a < 0.08 || c < 0.08 || c > 0.6 || !(landing(sim, S, B, f, 0.8, hit) > 0)) continue; S.mo.bonk = { x: hit.x, z: hit.z }; return put(['bonk'], WHY.object, tp - PACE.crouch, PACE.perfect * 0.5, { x: hit.x, z: hit.z, air: true, T: f.t, k, need: 0 }); }
  return false;
}
/* 摔倒爬起来时按键：一下弹起来。站起来的路线不变，只是走得快 */
export function moveGetup(sim, S, i, dt) {
  if (!sim.moves) return; const mo = S.mo, u = S.up, down = i.act && i.act !== mo.act, k = S.modeT / u.D; mo.act = i.act;
  if (!u.asked && k > 0.02 && k < 0.4 && (0.6 - k) * u.D > PACE.hold + 0.02) { u.asked = 1; const q = EXTRAS.kipup; show(sim, S, [offer(S, 'E', q, { tier: 1, why: WHY.getup, t: 0.1, lead: 0.1, keep: Math.max(0.3, (0.55 - k) * u.D) })]); }
  if (mo.offers.length && (k > 0.6 || S.time > mo.offers[0].end)) drop(S, false);
  if (down && !S.mv && k < 0.6) { drop(S, false, true); begin(sim, S, EXTRAS.kipup, { why: WHY.getup, tier: 1, chain: 1, idle: true }); u.kip = 0; }
  if (S.mv && u.kip !== undefined && u.kip < 0.12) { const q = Math.exp(-dt / 0.12 * 0.62); u.kip += dt; S.modeT *= q; u.D *= q; } // 0.12 秒里把剩下的时间压到一半多一点，速度平顺地加上去
  if (S.mv) { S.mv.t += dt; S.mv.phase = Math.max(S.mv.phase, 0.9 * clamp(S.modeT / u.D, 0, 1)); S.mv.stage = 'go'; }
}

/* 这个机会是什么地方给的：墙、侧壁、豁口、阵风。只影响提示上写的缘由 */
function place(sim, S, L) { const w = sim.wx, [dx, dz] = PATH(S), side = Math.abs(S.n.x * -dz + S.n.z * dx) / S.n.y; if (S.n.y < 0.82 && S.v.y > 0) return WHY.wall; if (side > 0.3 && L.m > -0.02) return WHY.bank; if (L.top > 2.6 && L.ml > L.m - 0.1) return WHY.gap; if (w.gust * Math.hypot(w.windX, w.windZ) > 7 && L.t > 0.9) return WHY.gust; return 0; }
function beside(sim, S) { const T = sim.T, [dx, dz, l] = PATH(S), d = l * 0.9; if (!T.collidersNear) return 0; for (const o of T.collidersNear(S.p.x + dx * d / 2, S.p.z + dz * d / 2, d / 2 + 2) || []) { const u = (o.x - S.p.x) * dx + (o.z - S.p.z) * dz, w = Math.abs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) - o.r; if (u < 0 || u > d || w > 1.8) continue; if (o.kind === 'pole' || o.kind === 'post') return WHY.gate; if (o.kind === 'tree' && o.h !== undefined && o.h < sim.P.hit.sapling) return WHY.sapling; } return 0; }

/* 平地小跳做某个动作行不行：按现在的地形算滞空和落点 */
const STEEP = 0.6; // 起跳处迎面坡度（正切）陡过它就算墙，不算台口
const POPS = [1.14, 0.8, 0.45, 0.2] /* 做动作时人蹬得比平时狠一点 */, LP = { t: 0 }, LQ = { t: 0 };
const styleOwn = (sim, m) => m.style === sim.style;

/* ---------- 提示 ---------- */
function offer(S, slot, m, d) { return { slot, id: m.id, clip: m.clip, tier: d.tier, why: d.why, t: d.t, lead: d.lead, perfect: [-PACE.perfect, PACE.perfect], ready: true, at: S.time + d.t, end: S.time + d.t + d.keep, x: d.x ?? 0, z: d.z ?? 0, lip: !!d.lip, wall: !!d.wall, air: !!d.air, turn: d.turn || 0, dry: !!d.dry, from: S.time, need: d.need || 0, T: d.T || 0, k: d.k ?? 1, vh: d.vh || 0, vy: d.vy || 0 }; }
function show(sim, S, list) {
  const mo = S.mo; for (const o of list) sim.emit('offer', { slot: o.slot, id: o.id, tier: list[0].tier, why: o.why, t0: o.t, link: S.time - mo.chainT < PACE.chain || !!o.mid });
  mo.offers = list; if (list.length) mo.lastOffer = S.time; if (list[0]?.tier > 1) mo.held = 0;
}
const young = (S, o) => S.time - o.from < PACE.hold;
/* 多久没让玩家看清过一条提示。一闪就没的不算出过，不然后面该给的又要等 */
const unseen = (S) => S.time - Math.min(S.mo.lastOffer, S.mo.shown);
/* 收提示。露面不到 PACE.hold 的先留着（weak = 照原样已经做不成，按下去换做得成的），now = 玩家按了，马上收 */
function drop(S, ignored, now) {
  const mo = S.mo; if (!mo.offers.length) return; const x = DEF[mo.offers[0].id].extra; if (!now) { const keep = mo.offers.filter((o) => young(S, o)); if (keep.length) { for (const o of keep) o.weak = true; mo.offers = keep; return; } }
  mo.offers = []; mo.lastEnd = S.time; if (ignored && !x) mo.ignored++;
}
/* 连着两次都看到同一个机会才给提示，免得预测一晃就闪一下。返回两次都成立的那几条；没有就先记下，等下一次 */
function twice(sim, S, kind, list) {
  const mo = S.mo, p = mo.pend; let ok = p && p.kind === kind && S.time - p.t < 0.1 ? list.filter((o) => p[o.slot] === o.id) : []; mo.pend = { kind, t: S.time, list }; for (const o of list) mo.pend[o.slot] = o.id; if (!ok.length) return false; mo.pend = null; if (kind === 'wall') ok = p.list.filter((o) => ok.some((q) => q.slot === o.slot)).map((o) => ({ ...o, from: S.time })); /* 上墙的时机按第一眼估的走，越靠近沿口估得越偏 */ show(sim, S, ok); return true;
}

const blocked = (sim, S) => S.graceT > 0 || S.time - S.mo.calm < 1.2 || S.sp < 2.5 || S.finished || (S.brk > 0.3 && sim.style !== 'flat');
/* 翻的动作只能用“身子四面都让得开雪面”的那段时间 */
const tight = (m) => (m.air.flip || m.air.tilt ? 1.02 : 0.93); // 复核时的宽严：翻的不能差，转和抓差一点靠收紧补得回来
const airT = (m, L) => (m.air.flip || m.air.tilt ? Math.min(L.t, L.tf ?? L.t) : L.t);
/* 从这个台口起跳，哪些动作有把握：早蹬晚蹬 0.04 秒也得够 */
const lipFits = (sim, S, B, L, slack = 1) => (m) => { if (m.kind !== 'air' || m.air.wall || (m.air.switch && S.dir > 0) || (m.air.tree && !overTree(sim, S, B, L))) return false; const T = airT(m, L), W = Math.min(L.worst ?? T, T); return (T > 1 ? 0.97 : 1) * Math.min(T * 0.94, 0.4 * T + 0.6 * W) * slack > needTime(sim, m); };
/* 离地类：前方 0.4–1.3 s 里最能飞的点，比平地小跳明显飞得久才算“有台口” */
function lipOffers(sim, S) {
  sim._pf = null; if (blocked(sim, S)) return null; const P = sim.P, B = sim._pf = profile(sim, S); if (!B.n || Math.abs(S.phi) > 32 * DEG) return null; let L = null, k = 0;
  for (k of POPS) { // 先按蹬满算；台子太大、蹬满会飞过头落得太重，就少蹬一点，只借台子飞
    /* 先粗扫一遍：飞不久的、落不住的（大多数时候）到这里就停，不往下细算 */
    const min = Math.max(0.62, 1.16 * 2 * popSpeed(P, S.sp) / (P.g * Math.max(0.6, S.n.y))); L = bestPush(sim, S, B, k, 0.36, 1.5, LP, 0.3, 0.114); if (!(L.i > 0) || L.t < min * 0.92 || L.m > STEEP) return null; /* 从陡墙上飞出去要落回墙里，直着推算不准，交给墙面预测 */ if (L.tp < 1.15 && !(landing(sim, S, B, L, 0.98) > 0)) { L = null; continue; }
    L = bestPush(sim, S, B, k, Math.max(0.36, L.tp - 0.12), Math.min(1.5, L.tp + 0.12), LP); if (!(L.i > 0) || L.tp > 1.2 /* 更远的先等等：最好的点还没看全 */ || L.t < min) return null; if (landing(sim, S, B, L, sim.A.air < 0.5 ? 0.8 : 0.92) > 0) break; L = null;
  }
  if (!L || !quiet(S, sim, L.t > 0.94 ? 3 : 2)) return null;
  const T = L.t, okA = lipFits(sim, S, B, L), q = again(S, 'lip', 'Q', okA) || pick(sim, S, 'Q', okA), e = again(S, 'lip', 'E', okA) || pick(sim, S, 'E', okA), why = place(sim, S, L) || (T > 1.25 ? WHY.lip : L.m < -0.12 && L.ml < L.m - 0.12 ? WHY.steep : WHY.roll), tier = T > 0.94 || (q && q.size > 2) || (e && e.size > 2) ? 3 : 2; if (tier < 3) { const l = Math.hypot(B.dx, B.dz) || 1, dx = B.dx / l, dz = B.dz / l, d = L.vh * T; if (!after(sim, S, L.x + dx * d, L.z + dz * d, dx, dz, L.vh, PACE.after)) return null; } // 小跳落地后的路也要空着；大跳不管，落地自己能让
  const lead = L.tp - PACE.crouch, d = { tier, why, t: lead, lead, keep: PACE.perfect, x: L.x, z: L.z, lip: true, air: true, T, k, vh: L.vh, vy: L.vy }, list = []; if (q) list.push(offer(S, 'Q', q, { ...d, need: needTime(sim, q) })); if (e) list.push(offer(S, 'E', e, { ...d, need: needTime(sim, e) })); return list.length ? { list } : null;
}

/* 远处的大机会：每 1/15 s 往一个方向看一眼，左右 27° 轮一圈 0.6 s。找到 1–4 秒外能飞 1 秒以上、落点干净的台口，就报出位置，让玩家自己拐过去。
   只报位置，不算提示；到了跟前照样要过正式的预测才给按键 */
const FAN = [0, 6, -6, 12, -12, 19, -19, 27, -27].map((a) => a * DEG), NS = 72, SB = { s: new Float64Array(NS), h: new Float64Array(NS), v: new Float64Array(NS), t: new Float64Array(NS), n: 0 }, SF = {};
const SR = { T: 0, x: 0, y: 0, z: 0, t: 0 };
function gaze(sim, S, dx, dz, min) { // 沿一个方向粗走一遍，找最好的台口；前后挪一步也得飞得够久
  const T = sim.T, g = sim.P.g, l = Math.hypot(S.v.x, S.v.z), B = SB, ds = Math.max(0.6, l * 0.09); let x = S.p.x, z = S.p.z, E = (l * l + S.v.y * S.v.y) / 2 + g * T.height(x, z); SR.T = 0;
  B.s[0] = 0; B.h[0] = T.height(x, z); B.v[0] = Math.sqrt(2 * (E - g * B.h[0])); B.t[0] = 0; B.n = NS;
  for (let i = 1; i < NS; i++) { x += dx * ds; z += dz * ds; const h = T.height(x, z); E -= ds * (0.045 * g + 0.0042 * B.v[i - 1] ** 2); B.s[i] = i * ds; B.h[i] = h; B.v[i] = Math.sqrt(Math.max(1, 2 * (E - g * h))); B.t[i] = B.t[i - 1] + Math.hypot(ds, h - B.h[i - 1]) / B.v[i]; }
  const vp = popSpeed(sim.P, S.sp) * 0.96; let b = 0, bT = 0, bs = 0, p1 = 0, p2 = 0, s1 = 0; for (let i = 2; i < NS - 12 && B.t[i] < 4; i++) { const f = flight(B, i, vp, g, SF), ok = f.t < 2.1 && f.vn < 8.5 && f.ml < 0.1 && f.ml > -0.9 ? f.t : 0, w = Math.min(p2, p1, ok); /* 相邻三个点里最差的 */ if (B.t[i - 1] > 0.9 && w > bT) { bT = w; b = i - 1; bs = s1; } p2 = p1; p1 = ok; s1 = f.sl; }
  const need = Math.max(min, 1.25 * 2 * vp / (g * Math.max(0.6, S.n.y))); if (!b || bT < need) return false; const at = (u) => [S.p.x + dx * u, S.p.z + dz * u], [lx, lz] = at(bs), sf = T.surface(lx, lz, sim._surf2 ||= {}).type; if (sf === 'rock' || sf === 'wood' || sf === 'lake') return false;
  if (T.collidersNear) for (let u = 4; u < bs + l; u += 7) { const [cx, cz] = at(u); for (const o of T.collidersNear(cx, cz, 4.5) || []) if (Math.abs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) < o.r + 1.1) return false; }
  const [ax, az] = at(B.s[b]); SR.T = bT; SR.x = ax; SR.y = B.h[b]; SR.z = az; SR.t = B.t[b]; return true;
}
function scout(sim, S) {
  const mo = S.mo, t = S.time, l = Math.hypot(S.v.x, S.v.z), A = mo.ahead;
  if (A) { const ex = A.x - S.p.x, ez = A.z - S.p.z, u = (ex * S.v.x + ez * S.v.z) / l, d = Math.hypot(ex, ez); if (l < 3 || t > A.until || u < l * 0.5 || Math.abs(ex * S.v.z - ez * S.v.x) / l > 0.75 * u) { mo.ahead = null; return; } if (u < l) return; /* 靠近时一直复查 */ if (gaze(sim, S, ex / d, ez / d, 0.92) && Math.hypot(SR.x - A.x, SR.z - A.z) < 0.35 * d + 3) A.bad = 0; else if (++A.bad > 4) { mo.ahead = null; mo.aheadT = t - 4; } return; }
  if (l < 5 || S.finished || S.graceT > 0 || t - mo.aheadT < 5) return; mo.fan = (mo.fan + 1) % FAN.length; const a = FAN[mo.fan], c = Math.cos(a), q = Math.sin(a); if (!gaze(sim, S, (S.v.x * c - S.v.z * q) / l, (S.v.z * c + S.v.x * q) / l, 1)) return;
  mo.ahead = { x: SR.x, y: SR.y, z: SR.z, T: SR.T, until: t + SR.t + 1.5, bad: 0 }; mo.aheadT = t; sim.emit('ahead', { x: SR.x, y: SR.y, z: SR.z, t: SR.t, T: SR.T });
}

/* 就地做，哪些动作成 */
const spotFits = (sim, S, X) => (m) => (m.kind === 'ground' ? !(m.ground.act === 'hop' && sim.A.air < 0.5) /* 写实档弹起换刃容易滑脱，不主动提示，按了照做 */ && groundOk(sim, S, m, X) : m.air.half < 3 && !m.air.flip && !m.air.wall && !m.air.tree && (!m.air.switch || S.dir < 0) && hopAt(sim, S, m, null, 0, X.dry).ok);
/* 已经露面的就地动作，照原样还做得成吗：条件比刚给的时候松一点 */
function spotStill(sim, S, o, X) { const m = DEF[o.id], t = S.time; if (m.extra) return t <= o.end && extraOk(sim, S, m, X); return m.kind === 'ground' ? groundOk(sim, S, m, { ...X, loose: true, link: X.link || t - o.from < 0.7, turn: X.turn || o.turn }) : hopAt(sim, S, m, null, 0.08, X.dry).ok; }
/* 前面有树石：往哪边闪。按着方向就顺着玩家，没按才挑空的一边。返回 null = 不用闪，0 = 那边没有空，±1 = 往右 / 往左 */
function escape(sim, S, near = PACE.dodge, now = 0) { // now：提示上正写着的那边，还让得开就不改
  if (S.sp < 3) return null; const see = lookOut(sim, S), t = see(S.aP || 0).t; if (t > near) return null; const k = Math.abs(S.key) > 0.25 ? Math.sign(S.key) : 0;
  const cost = (d) => { let b = 9; for (const q of TURN) { const r = see(d * q * sim.P.g); if (r.t > 8) b = Math.min(b, r.c + 0.3 * q); } return b; }; /* 拐得越少、离得越开越好 */ if (k) return cost(k) < 9 ? k : 0; if (now && cost(now) < 9) return now; const r = cost(1), l = cost(-1); return Math.min(r, l) > 8 ? 0 : Math.abs(r - l) < 0.02 ? Math.sign(S.guard?.want || S.aP || 1) : r < l ? 1 : -1;
}
const TURN = [0.4, 0.65, 0.9]; // 闪开时的侧向加速度 g，取让得开的最小一档
const isDodge = (id) => id === 'dodge_l' || id === 'dodge_r';
/* 原来的动作做不成了，而且是因为前面有东西：提示当场换成“闪开”；两边都没空就直接收掉。提示上写的和按下去做的始终是同一件事 */
function turnAway(sim, S) {
  const mo = S.mo, d = escape(sim, S); if (d === null) return false; if (!d) { drop(S, false, true); mo.no = 'shut'; return true; } const m = EXTRAS[d > 0 ? 'dodge_r' : 'dodge_l'];
  mo.offers = mo.offers.map((o) => { const q = offer(S, o.slot, m, { tier: 1, why: o.why, t: 0.1, lead: o.lead, keep: PACE.hold, turn: d }); sim.emit('offer', { slot: q.slot, id: q.id, tier: 1, why: q.why, t0: q.t, link: true, swap: o.id }); return q; }); return true;
}
function dodgeKeep(sim, S) { const mo = S.mo, o = mo.offers[0], d = escape(sim, S, PACE.dodge, o.turn); if (S.time > o.end) return drop(S, false, true); if (d && d !== o.turn) turnAway(sim, S); else if (d) for (const q of mo.offers) q.end = Math.max(q.end, S.time + 0.2); else if (d === null && !young(S, o)) drop(S, false, true); }
/* 就地动作的提示：条件没了就换同一个键上做得成的，一个都没有才收 */
function spotKeep(sim, S) {
  const mo = S.mo, t = S.time; if (t > mo.offers[0].end) return drop(S, true); const X = around(sim, S, null), L = []; if (!mo.offers.some((o) => spotStill(sim, S, o, X)) && turnAway(sim, S)) return; for (const o of mo.offers) { if (spotStill(sim, S, o, X)) { o.weak = false; L.push(o); } else if (young(S, o)) { o.weak = true; L.push(o); } else if (!DEF[o.id].extra) { const m = pick(sim, S, o.slot, spotFits(sim, S, X), 0, true); if (m) L.push(swap(sim, S, o, m, { turn: X.turn, air: m.kind === 'air' })); } }
  mo.offers = L; if (!L.length) mo.lastEnd = t;
}
/* 同一个键上换成另一个动作：键位、节奏都接着走，时间不够留满就往后延一点 */
function swap(sim, S, o, m, d = {}) {
  const at = Math.max(o.at, S.time + PACE.hold - PACE.perfect), q = { ...offer(S, o.slot, m, { tier: Math.min(o.tier, m.size), why: o.why, t: at - S.time, lead: o.lead, keep: PACE.perfect, x: o.x, z: o.z, ...d }) };
  sim.emit('offer', { slot: q.slot, id: q.id, tier: q.tier, why: q.why, t0: q.t, link: true, swap: o.id }); return q;
}
/* 每 1/15 s：看前方，更新或给出提示 */
function think(sim, S, i) {
  if (sim.moves.scout) scout(sim, S);
  const mo = S.mo, P = sim.P, t = S.time, g = P.g; if (S.mv || mo.offers.some((o) => t - o.from > 0.45)) mo.shown = t; // 玩家真看清了的提示；一闪就没的不算
  if (mo.offers.length && isDodge(mo.offers[0].id)) return dodgeKeep(sim, S);
  if (mo.offers.length && mo.offers[0].lip) return refresh(sim, S);
  if (!mo.offers.length && extras(sim, S)) return;
  if (mo.offers.length && mo.offers[0].wall) return wallKeep(sim, S);
  if (mo.offers.some((o) => young(S, o))) return spotKeep(sim, S); // 刚露面的先留够时间
  const up = wallOffers(sim, S); if (up) { twice(sim, S, 'wall', up); return; }
  sim._pf = null; LP.i = -1; // 上一眼的剖面和台口不能留到这一眼：没重新看过就当没有
  const pd = mo.pend, lip = pipeTail(sim.T, S.p.x, S.p.z, -30, 62) /* 墙快没了，从这儿起跳会落在平地上 */ ? null : lipOffers(sim, S) || (pd && pd.kind === 'lip' && S.time - pd.t < 0.1 ? lipAgain(sim, S, pd.list) : null); if (lip) { twice(sim, S, 'lip', lip.list); return; } // 有台口就换成大的，不管小提示还在不在
  if (mo.offers.length) return spotKeep(sim, S);
  if (blocked(sim, S)) { mo.no = 'blocked'; return; } mo.no = 'none'; const B = sim._pf || profile(sim, S), chainOpen = t - mo.chainT < PACE.chain && mo.chain < 3; if (!B.n) return; const X = around(sim, S, B), vp = popSpeed(P, S.sp) * 0.96, L = LP, flat = 2 * vp / (g * Math.max(0.6, S.n.y));
  /* 前面马上有台口但还不到时候：先不出小提示，免得挡住大的 */
  if (mo.held < PACE.wait && unseen(S) < PACE.dry && ((L.i > 0 && L.tp > 1.2 && L.t > Math.max(0.8, flat * 1.35)) || farLip(sim, B, vp, Math.max(0.85, flat * 1.35)))) { mo.held += PACE.every / 240; mo.no = 'held'; return; }
  if (cliffAhead(B, unseen(S) > 3.5 ? 1.1 : 1.8)) { /* 一道坎接一道坎时，隔得开就还是给 */ mo.no = 'cliff'; return; }
  const pool = []; let tier = 1, why = 0; const near = pd && pd.kind === 'spot' && t - pd.t < 0.1 ? pd.list.filter((o) => !DEF[o.id].extra && spotStill(sim, S, o, X)) : []; // 上一眼看中的，这一眼按宽松尺度还行就算
  const open = quiet(S, sim, 1), okS = spotFits(sim, S, X), cand = (slot) => { const n = near.find((o) => o.slot === slot), m = n ? DEF[n.id] : pick(sim, S, slot, okS, 0, true); return chainOpen && !open && m && (m.style !== sim.style || m.size < 2) && m.id !== 'swap' ? null : m; }; // 连段窗口里只接有分量的，不拿压板凑数

  if (!open && !chainOpen) { mo.no = 'quiet'; return; } const q = cand('Q'), e = cand('E'); for (const m of [q, e]) if (m) { pool.push(m); tier = Math.max(tier, m.ground && m.ground.g >= 1.6 && S.sp > 10.5 ? 3 : m.size); }
  if (!pool.length) return; const m = pool[0], ice = S.surf === 'ice' || S.surf === 'lake';
  why = t - S.landT < 1 && S.lastAir ? WHY.land : (why = beside(sim, S)) ? why : m.kind === 'air' ? WHY.hop : m.ground.act === 'hop' ? WHY.link : ice ? WHY.ice : m.ground.act === 'arc' || m.ground.act === 'loop' ? (S.loose > 0.55 ? WHY.powder : mo.arcN > 2 ? WHY.rhythm : WHY.arc) : S.brk > 0.3 || S.dir < 0 ? WHY.brake : WHY.cruise;
  twice(sim, S, 'spot', pool.map((m) => offer(S, m.slot, m, { tier, why, t: chainOpen ? 0.45 : PACE.lead, lead: chainOpen ? 0.45 : PACE.lead, keep: PACE.life - PACE.lead, turn: X.turn, air: m.kind === 'air', dry: X.dry })));
}
/* 离上一次提示够久了吗：一直在按的玩家密一些，一直不理的放宽 */
function farLip(sim, B, vp, T) { for (let i = 1; i < B.n - 10 && B.t[i] < 3; i += 2) if (B.t[i] > 1.1 && B.g[i] < 0.3) { flight(B, i, vp, sim.P.g, FF); if (FF.t > T && FF.t < 2.3 && FF.vn < 9) return true; } return false; }
const FF = { t: 0 };
/* 不蹬也会飞下去的坎：这时别拿小动作分他的心 */
const cliffAhead = (B, sec) => { for (let i = 1; i < B.n && B.t[i] < sec; i++) if (B.g[i] > 0.7) return true; return false; };
function quiet(S, sim, tier) { const mo = S.mo, home = homeOf(sim, S), base = (home ? PACE.home : PACE.gap)[tier], idle = mo.ignored > 2 && tier < 3 ? PACE.idle : mo.ignored > 1 && tier < 3 ? base * 1.6 : base; return (S.time - mo.lastOffer >= Math.min(idle, PACE.dry) || unseen(S) > PACE.dry) && S.time - mo.lastEnd >= 0.3; }
/* 是不是这个流派的主场 */
export function homeOf(sim, S) { const s = fall(S) / DEG, id = sim.style; return id === 'carve' ? S.sp > 8 && S.loose < 0.3 && s < 32 : id === 'flat' ? S.sp < 10 && s < 16 && S.loose < 0.5 : id === 'park' ? S.sp > 5 && s < 34 : true; }

/* 身边的情况 */
export function around(sim, S, B) {
  const mo = S.mo, key = Math.abs(S.key) > 0.25 ? Math.sign(S.key) : Math.abs(S.aP) > 2.2 ? Math.sign(S.aP) : 0; // 正在往哪边拐
  if (!B) B = profile(sim, S, 0.9); let c = {}; const open = (sec) => (c[sec] ??= clearAhead(sim, S, sec, 1.1));
  return { dry: unseen(S) > PACE.dry || !!(mo.offers[0] && mo.offers[0].dry), slope: fall(S), turn: key, rough: rough(B, 1.1), clear: Math.abs(S.phi) < 60 * DEG && open(0.8) && !(S.guard && S.guard.ttc < 1.1), open, link: Math.abs(S.phi) > 16 * DEG || S.time - mo.arcT < 0.7 };
}
/* 半管、沟壁：正往墙上冲，按能量守恒算到沿口还剩多少速度、出去能飞多久。落地靠墙面自己接，所以只给转得完的 */
const WL = { t: 0, T: 0, x: 0, z: 0, y: 0 };
function wallAhead(sim, S) {
  WL.T = 0; WL.weak = false; if (S.n.y > 0.86 || S.v.y < 1.5) return WL; const T = sim.T, g = sim.P.g, [dx, dz, l] = PATH(S), ds = 0.09; let x = S.p.x, z = S.p.z, h0 = T.height(x, z), E = l * l + S.v.y * S.v.y, t = 0, mm = 0, run = 0;
  for (let k = 0; k < 70; k++) {
    const nx = x + dx * ds, nz = z + dz * ds, h = T.height(nx, nz), m = (h - h0) / ds, step = Math.hypot(ds, h - h0); if (mm > 0.95 && m < mm * 0.45) { const v = Math.sqrt(E), c = 1 / Math.sqrt(1 + mm * mm), vy = v * mm * c; WL.t = t; WL.T = 2 * vy / g; WL.x = x; WL.z = z; WL.y = h0; return WL; }
    if (m > mm) mm = m; E -= 2 * g * (h - h0) + 0.1 * g * step; if (E < 4) { WL.weak = true; return WL; } run += step; if (run > 9) return WL; t += step / Math.sqrt(E); x = nx; z = nz; h0 = h;
  } return WL;
}
const WALLK = 0.92, WALLN = 0.8; // 真飞起来比这样估的略短；最后半秒里人还会拐，留两成余量
function wallOffers(sim, S) {
  if (blocked(sim, S) || S.mo.offers.some((o) => o.lip)) return null; const W = wallAhead(sim, S), T = W.T * WALLK; if (T < 0.55 || pipeTail(sim.T, W.x, W.z, -30, 62) || W.t < 0.12 || W.t > 0.75 || !quiet(S, sim, 3)) return null;
  const ok = wallFits(sim, S, T), q = again(S, 'wall', 'Q', ok) || pick(sim, S, 'Q', ok), e = again(S, 'wall', 'E', ok) || pick(sim, S, 'E', ok), list = [], lead = Math.max(0.05, W.t - 0.2); for (const m of [q, e]) if (m) list.push(offer(S, m.slot, m, { tier: T > 0.9 ? 3 : 2, why: WHY.wall, t: lead, lead, keep: 0.14, wall: true, air: true, T, x: W.x, z: W.z, need: needTime(sim, m) })); return list.length ? list : null;
}
function wallKeep(sim, S) { const mo = S.mo, W = wallAhead(sim, S); if (S.time > mo.offers[0].end) return drop(S, true); if (!W.T && !W.weak && S.v.y > 2) return; /* 已经冲到墙根上面，沿口太近看不出来，照旧 */ if (!(W.T * WALLK * WALLN * 1.15 > Math.min(...mo.offers.map((o) => o.need)))) return drop(S, false); }
const wallFits = (sim, S, T) => (m) => m.kind === 'air' && !m.air.flip && (!m.air.tilt || m.air.wall) && !m.air.press && !m.air.open && !m.air.tree && (!m.air.switch || S.dir < 0) && (m.air.wall ? T > 0.55 && T < 1.05 : m.air.half < 4 && T * WALLN > needTime(sim, m));
/* 这一跳会不会从某棵树的树梢边上擦过去：离树顶不到 1.6 米、左右不到 1.1 米 */
function overTree(sim, S, B, L) {
  const T = sim.T; if (!T.collidersNear) return false; const x = B.px[L.i], z = B.pz[L.i], l = Math.hypot(B.dx, B.dz) || 1, dx = B.dx / l, dz = B.dz / l, d = L.vh * L.t;
  return (T.collidersNear(x + dx * d / 2, z + dz * d / 2, d / 2 + 1) || []).some((o) => { if (o.kind !== 'tree') return false; const u = (o.x - x) * dx + (o.z - z) * dz, w = Math.abs((o.x - x) * dz - (o.z - z) * dx), t = u / L.vh, y = B.h[L.i] + L.vy * t - sim.P.g * t * t / 2 - o.top; return w < 1.1 && t > 0.2 && t < L.t - 0.15 && y > (o.h < sim.P.hit.sapling ? -0.3 : 0.4) && y < 1.6 && o.top > T.height(o.x, o.z) + 0.7; });
}

/* 就地起跳：0.35 s 后蹬，能飞多久、落得住吗 */
const HO = { ok: false, t: 0 };
function hopAt(sim, S, m, B, slack = 0, dry = false) { // slack：已经露面的，滞空和落地都放宽这么多
  B = B || profile(sim, S, 0.9); HO.ok = false; if (!B.n || Math.abs(S.phi) > 40 * DEG) return HO; const p = B.pv ||= {}; if (B.pvT !== S.time) { preview(sim, S, B, 0, PACE.crouch * 1.05, 0.96, p); B.pvT = S.time; } HO.t = p.t; if (p.i < 0) return HO; HO.ok = p.t * ((m.air.half ? 0.91 : 0.95) + slack) > needTime(sim, m) && landing(sim, S, B, p, 0.8 + slack) > 0; if (HO.ok && m.size < 3 && !dry) { const l = Math.hypot(B.dx, B.dz) || 1, dx = B.dx / l, dz = B.dz / l, d = p.vh * p.t; HO.ok = after(sim, S, B.px[p.i] + dx * d, B.pz[p.i] + dz * d, dx, dz, p.vh, PACE.after, slack > 0); } return HO;
}

/* 台口提示：每次重看，台口位置跟着新的轨迹走。
   只差一点不动；明显做不成了，同一个键换成从这个台口做得成的；台口整个不行了，换成就地做得成的；都没有才收 */
function lipNow(sim, S, o) { const B = profile(sim, S), tp = o.at + PACE.crouch - S.time; if (!B.n || Math.abs(S.phi) > 45 * DEG) return null; const need = Math.min(...S.mo.offers.map((q) => q.need || 0), o.need || 9);
  /* 原来的蹬力会飞过头、落得太重，就轻一点蹬 */ for (const k of [o.k, ...POPS.filter((q) => q < o.k)]) { const L = bestPush(sim, S, B, k, Math.max(0.2, tp - 0.12), Math.max(0.2, tp + 0.12), LP, PACE.crouch, 0.04); if (L.i >= 0 && (k === o.k || Math.min(L.t, L.tf ?? L.t) > need) && landing(sim, S, B, L, sim.A.air < 0.5 ? 0.9 : 1) > 0) return { B, L, k }; } return null; }
/* 上一眼看中、这一眼差一点没过线的：按露面以后的宽松尺度再看，还行就算第二次成立 */
function lipAgain(sim, S, list) {
  if (blocked(sim, S) || list[0].at + PACE.perfect - S.time < PACE.late) return null; const N = lipNow(sim, S, list[0]); if (!N) return null; const L = N.L, ok = list.filter((o) => airT(DEF[o.id], L) > o.need * tight(DEF[o.id])); for (const o of ok) { o.from = S.time; o.k = N.k; o.T = L.t; o.x = L.x; o.z = L.z; } return ok.length ? { list: ok } : null;
}
function refresh(sim, S) {
  const mo = S.mo, t = S.time, o0 = mo.offers[0]; if (t > o0.end) return drop(S, true); const N = lipNow(sim, S, o0);
  if (!N && turnAway(sim, S)) return; if (!N) { let k = 0; for (const o of mo.offers) k = Math.max(k, o.bad = (o.bad || 0) + 1); if (k < 2) return; if (mo.offers.some((o) => young(S, o))) return drop(S, false); const X = around(sim, S, null), fit = spotFits(sim, S, X), L = []; for (const o of mo.offers) { const m = pick(sim, S, o.slot, fit, 0, true); if (m) L.push(swap(sim, S, o, m, { turn: X.turn, air: m.kind === 'air' })); } mo.offers = L; if (!L.length) mo.lastEnd = t; return; }
  const { B, L } = N, at = t + L.tp - PACE.crouch, l = { t: L.t, tf: L.tf, x: L.x, z: L.z, vh: L.vh, vy: L.vy }, out = []; for (const o of mo.offers) {
    const T = airT(DEF[o.id], L); o.at = Math.min(o.at + 0.05, Math.max(o.at - 0.05, at)); o.end = o.at + PACE.perfect; o.x = L.x; o.z = L.z; o.T = L.t; o.k = N.k; o.bad = T > o.need * PACE.slip ? 0 : (o.bad || 0) + 1; o.weak = o.bad > 1; if (!o.weak || young(S, o)) { out.push(o); continue; } /* 连着两次都明显不够才算 */
    const m = pick(sim, S, o.slot, lipFits(sim, S, B, L)); if (m) out.push(swap(sim, S, o, m, { lip: true, air: true, T: l.t, k: N.k, x: l.x, z: l.z, vh: l.vh, vy: l.vy, need: needTime(sim, m) })); }
  mo.offers = out; if (!out.length) mo.lastEnd = t;
}

/* ---------- 按键 ---------- */
const dirOf = (S, i, d) => (Math.abs(i.steer) > 0.3 ? Math.sign(i.steer) : d);
function press(sim, S, i, slot) {
  const mo = S.mo, t = S.time, o = mo.offers.find((q) => q.slot === slot), lean = Math.abs(i.lean) > 0.3 ? Math.sign(i.lean) : 0; if (S.mv && S.mv.stage !== 'out') return false; if (o && isDodge(o.id)) { mo.ignored = 0; drop(S, false, true); veer(sim, S, slot, o.turn); return true; } if (o) {
    let m = DEF[o.id]; if (lean && m.air && m.air.flip && m.air.flip * lean < 0) { const alt = pick(sim, S, slot, (q) => q.kind === 'air' && q.air.flip * lean > 0 && q.style === m.style && needTime(sim, q) < o.T * 0.95); if (alt) m = alt; }
    const err = t - o.at, chain = t - mo.chainT < PACE.chain + o.lead ? mo.chain + 1 : 1; const d = settle(sim, S, o, m); mo.ignored = 0; drop(S, false, true); if (!d) return best(sim, S, i, slot, chain, true); begin(sim, S, d.m, { why: o.why, tier: d.m === m ? o.tier : Math.min(o.tier, d.m.size), perfect: Math.abs(err) <= PACE.perfect, err, chain, turn: d.turn ?? o.turn, lip: d.lip || o.id === 'bonk' ? { x: o.x, z: o.z, tp: o.at + PACE.crouch } : null, dir: dirOf(S, i, 0), T: d.T ?? o.T, k: o.k, wall: d.wall, x: o.x, z: o.z }); return true;
  }
  return small(sim, S, i, slot);
}
/* 按下的这一刻，提示上的动作还做得成就做它；差得多了，换这个键上同一个地方做得成的。返回 null = 这个地方不行了 */
function settle(sim, S, o, m) {
  if (m.extra) return o.weak ? null : { m }; const t = S.time;
  if (o.lip) { if (t > o.end + 0.05) return null; if (!o.weak) return { m, lip: 1 }; /* 只有一次看着不行不算，离地那一刻还会再核一遍 */ const N = lipNow(sim, S, o); if (!N) return null; if (airT(m, N.L) > needTime(sim, m) * tight(m)) return { m, lip: 1 }; const T = N.L.t, q = pick(sim, S, o.slot, lipFits(sim, S, N.B, N.L)); return q && { m: q, lip: 1, T }; }
  if (o.wall) { const W = wallAhead(sim, S); if (!o.weak && !W.weak && (!W.T || W.T * WALLK > PACE.wall)) return { m, wall: 1 }; const q = pick(sim, S, o.slot, wallFits(sim, S, W.T * WALLK)); return q && { m: q, wall: 1, T: W.T * WALLK }; }
  const X = around(sim, S, null); return spotStill(sim, S, o, X) ? { m } : null;
}
/* 就地挑这个键上最大的、做得成的；一个都没有就做最小的 */
function best(sim, S, i, slot, chain, said) { const X = around(sim, S, null), m = S.sp > 1.5 && sim.moves ? pick(sim, S, slot, spotFits(sim, S, X), 0, true) : null; if (!m) return small(sim, S, i, slot, said); begin(sim, S, m, { why: 0, tier: m.size, perfect: false, err: 1, chain, turn: X.turn, dir: dirOf(S, i, 0), T: m.kind === 'air' ? HO.t : 0 }); return true; }
/* 没有提示时按 Q / E：就地做一个本流派的小动作；实在没地方就只压一下板 */
function small(sim, S, i, slot, said) {
  const mo = S.mo, id = sim.style, B = profile(sim, S, 0.9), X = around(sim, S, B), turn = Math.abs(i.steer) > 0.3 ? Math.sign(i.steer) : X.turn || 1; let list;
  if (S.sp < 1.5) list = slot === 'Q' ? ['press_nose'] : ['press_tail']; else if (id === 'carve') list = slot === 'Q' ? [sideOf(sim, S, turn) > 0 ? 'toe_drag' : 'heel_drag', 'indy'] : ['swap', 'sp180']; else if (id === 'flat') list = slot === 'Q' ? ['press_nose', 'indy'] : ['press_tail', 'sp180']; else list = slot === 'Q' ? ['indy', 'press_nose'] : ['sp180', 'press_tail'];
  for (const k of list) { const m = MOVE[k]; const ok = S.sp < 1.5 || (m.kind === 'air' ? hopAt(sim, S, m, m.id === list[0] ? B : null).ok : groundOk(sim, S, m, { ...X, turn, link: true })); if (ok) { begin(sim, S, m, { why: 0, tier: 1, perfect: false, err: 1, chain: t0(S), turn, dir: dirOf(S, i, 0), small: true, T: m.kind === 'air' && S.sp >= 1.5 ? HO.t : 0 /* 没算过就不带，免得带上别处算的 */ }); return true; } }
  const d = escape(sim, S, 1.95); if (d !== null) { veer(sim, S, slot, said ? 0 : d); return true; } /* 前面有东西，不压板；提示上写着别的动作时只减速，不突然拐弯 */
  begin(sim, S, MOVE[slot === 'Q' ? 'press_nose' : 'press_tail'], { why: 0, tier: 1, perfect: false, err: 1, chain: 1, turn, dir: 0, small: true, idle: true }); return true;
}
function veer(sim, S, slot, d) { begin(sim, S, EXTRAS[d > 0 ? 'dodge_r' : d ? 'dodge_l' : 'check'], { why: 0, tier: 1, perfect: false, err: 1, chain: S.mo.chain, turn: d, dir: d, small: true, idle: true }); }
const t0 = (S) => (S.time - S.mo.chainT < PACE.chain ? S.mo.chain + 1 : 1);

const CUT = { arc: [0.18, 0.82], loop: [0.08, 0.92], hop: [0.25, 0.78], press: [0.24, 0.78], spin: [0.2, 0.84], slide: [0.2, 0.8], layspin: [0.22, 0.82], kip: [0.2, 0.9], pose: [0.15, 0.85], dodge: [0.1, 0.9], check: [0.1, 0.9] };
function begin(sim, S, m, o) {
  S.mo.shown = S.time;
  const a = m.air, g = m.ground, still = S.sp < 1.5, turns = a ? a.count || (a.flip ? Math.abs(a.flip) : a.half / 2) : g.half ? g.half / 2 : 0;
  const wd = o.dir || (o.turn && !a ? o.turn : S.mo.hist.length % 2 ? -1 : 1), dir = g && (g.act === 'arc' || g.act === 'loop') ? (Math.sign(o.turn) || 1) : wd;
  S.mv = { id: m.id, clip: m.clip, style: sim.style, kind: m.kind, stage: 'wind', phase: 0, t: 0, dir, turns, dur: 0, perfect: !!o.perfect, chain: o.chain, T0: o.T || 0, k: o.k ?? 1, cut: a ? [0.24, 0.84] : CUT[g.act], err: o.err || 0, lip: o.lip, T: o.T || 0, need: a ? needTime(sim, m) : 0, size: m.size, tier: o.tier, why: o.why, small: !!o.small, idle: !!o.idle || still || !!m.extra, side: g && !a ? (g.act === 'layspin' ? g.side : sideOf(sim, S, dir)) : 0, ang: 0, th0: 0, pushAt: -1, score0: 0, sp0: S.sp, turn: 0, hand: null, late: 0 };
  if (m.id === 'bonk') S.mv.fix = true; if (o.wall) S.mv.wall = { x: o.x, y: sim.T.height(o.x, o.z), z: o.z };
  sim.emit('move', { id: m.id, clip: m.clip, style: sim.style, kind: m.kind, perfect: S.mv.perfect, chain: o.chain, small: S.mv.small, tier: o.tier, why: o.why });
}
/* 收尾：成功或失败 */
const BASE = { 1: 120, 2: 260, 3: 520 };
export function endMove(sim, S, ok, why) {
  const mv = S.mv; if (!mv) return; const mo = S.mo; S.mv = null; S.mg = null; if (!ok) { sim.emit('moveMiss', { id: mv.id, why, stage: mv.stage, small: mv.small }); if (why === 'nolift') { mo.chainT = S.time; return; } /* 没飞起来不怪玩家：不给分，连段也不断 */ mo.chain = 0; mo.calm = S.time; return; }
  if (mv.done) return; report(sim, S, mv);
}
function report(sim, S, mv) {
  const mo = S.mo, score = mv.idle ? 0 : Math.round((BASE[mv.size] * (1 + 0.35 * Math.max(0, mv.turns - 0.5)) + (S.lastAir && mv.kind === 'air' ? 90 * S.lastAir.time : 0)) * (mv.perfect ? 1.5 : 1) * (mv.small ? 0.5 : 1)); mv.done = true;
  if (!mv.idle) { mo.hist.push(mv.id); if (mo.hist.length > 8) mo.hist.shift(); mo.chain = mv.chain; mo.chainT = S.time; mo.lastEnd = S.time - 1; if (sim.moves) delete sim.moves.fresh[mv.id]; }
  sim.emit('moveDone', { id: mv.id, clip: mv.clip, style: mv.style, perfect: mv.perfect, chain: mv.chain, score, small: mv.small, tier: mv.tier, why: mv.why, turns: mv.turns });
}

/* ---------- 每个子步 ---------- */
/* 滑行时：改写输入、给出 S.mg（贴雪动作对受力的要求）。返回后 _ride 照常走 */
export function moveStep(sim, S, i, dt) {
  const mo = S.mo, mv = S.mv; S.mg = null;
  if (Math.abs(S.phi) > 0.25) { const s = Math.sign(S.phi) * S.dir; if (s !== mo.arcS) { mo.arcN = S.time - mo.arcT < 2.6 ? mo.arcN + 1 : 1; mo.arcS = s; } mo.arcT = S.time; } else if (S.time - mo.arcT > 2.6) mo.arcN = 0;
  if (!sim.moves && !mv) return; const down = i.act && i.act !== mo.act; mo.act = i.act;
  if (S.mode === 'ride' || S.mode === 'skate') { if (down) press(sim, S, i, SLOT[i.act]); else if (mo.queue) { if (S.time - mo.queue.t > 1 || S.mv && S.mv.stage !== 'out') mo.queue = null; else if (press(sim, S, i, mo.queue.slot)) mo.queue = null; } /* 快落地时按的，落稳就做 */ if ((S.tick % PACE.every === 0 || (mo.pend && mo.pend.kind === 'lip' && !mo.offers.length && S.tick % PACE.again === 0)) && (!S.mv || S.mv.stage === 'out')) think(sim, S, i); else if (S.mv && S.mv.stage !== 'out' && mo.offers.length) drop(S, false, true); }
  const m = S.mv; if (!m) return; m.t += dt; i.spin = i.flip = i.grab = 0;
  if (m.stage === 'out') { out(sim, S, m, i, dt); return; }
  if (DEF[m.id].air) windAir(sim, S, m, i, dt); else ground(sim, S, m, DEF[m.id].ground, i, dt);
}
function out(sim, S, m, i, dt) { m.ot = (m.ot || 0) + dt; m.phase = Math.max(m.phase, lerp(m.cut[1], 1, Math.min(1, m.ot / 0.4))); if (m.hold) { i.steer = m.hold; i.analog = true; S.mg = { g: 1.1, low: 0.4 * (1 - m.ot / 0.4) }; } else { const g = DEF[m.id].ground, k = 1 - m.ot / 0.4; if (g && (g.act === 'arc' || g.act === 'loop') && k > 0) S.mg = { g: 1.05, low: (g.low || 0.3) * k, edge: Math.max(0.1, (g.edge ?? 9) * k) }; } /* 从贴地里起来：弯度跟着身子慢慢收，不会忽然变急 */ if (m.ot > 0.4) S.mv = null; }

/* 空中动作的起手：对准起跳点、蹲下，到点了蹬。先压板再弹的，蹲的时候把板压到一头 */
function windAir(sim, S, m, i, dt) {
  const M = DEF[m.id].air, P = sim.P, sp = Math.max(S.sp, 1), min = m.lip ? 0 : PACE.crouch * (M.press ? 1.15 : 1);
  if (m.wall) { i.jump = false; m.phase = Math.max(m.phase, m.cut[0] * smooth(0, 0.3, m.t)); if (m.t > 1.1 || (S.v.y < 0.3 && m.t > 0.2)) endMove(sim, S, false, 'nolift'); return; } // 上墙：不蹬，墙自己送出去
  if (m.skim !== undefined && S.time - m.skim > 1 || S.sp < 2 && m.t > 0.4) return endMove(sim, S, false, 'nolift'); // 没飞起来：收掉
  i.steer = 0; i.analog = true; i.brake = 0; i.crouch = 0; i.jump = false; S.fired = false;
  if (m.pushAt >= 0) { m.phase = Math.min(m.cut[0], m.phase + dt * 0.5); if (S.time - m.pushAt > 0.7 && S.mode === 'ride' && S.pushT <= 0) endMove(sim, S, false, 'nolift'); press1(S, M, 0, dt); return; } // 正在蹬，等离地
  S.charge = Math.min(1, S.charge + dt / 0.34); i.crouch = S.held ? 1 : 1; S.held = true; let tau = m.t < min ? min - m.t : 0; if (M.press) press1(S, M, 1, dt);
  if (m.lip && !m.fix) { if (S.tick % 8 === 0 || m.tau === undefined) { const B = profile(sim, S), w = m.tau === undefined ? Math.max(0, m.lip.tp - S.time) : m.tau, last = (m.due ??= m.lip.tp + 0.12) - S.time /* 最好的点会随着重算往后挪，不设期限就一直蹲着不跳 */, L = bestPush(sim, S, B, m.k, clamp(w - 0.1, 0, Math.max(0, last)), Math.max(0, Math.min(Math.max(0.03, w + 0.1), last)), LP, null, 0.033); if (L.i > 0) { if (m.skim !== undefined) { /* 颠过一下，原先算好的落点作废：挑落得稳的力气再跳；一个都没有就照原来的跳，别让按了提示的人干等 */ const ok = (k) => { const Q = bestPush(sim, S, B, k, L.tp, L.tp, LQ, null, 0.033); return Q.i > 0 && landing(sim, S, B, Q, 0.72) > 0; }, k = L.t >= m.need && ok(m.k) ? m.k : POPS.find(ok); if (k !== undefined) m.k = k; } m.lip = { x: L.x, z: L.z, tp: S.time + L.tp }; m.tau = L.tp; m.T = L.t; m.vy = L.vy; m.vh = L.vh; } else m.tau = Math.max(0, w - 0.033); m.tau = Math.min(m.tau, Math.max(0, last)); } else m.tau -= dt; tau = m.tau; } else if (m.fix) { S.mg = { aim: 1 }; tau = m.lip.tp - S.time; }
  if (m.skim !== undefined) tau = Math.max(tau, 0.14 - (S.time - S.landT)); // 刚颠了一下：先站稳、蹲住，再蹬
  m.phase = Math.max(m.phase, lerp(m.phase, m.cut[0], clamp(dt / Math.max(dt, tau + PACE.press), 0, 1)), m.cut[0] * 0.45 * smooth(0, 0.11, m.t)); /* 一按就先沉下去、上身预转，台口再远也马上看得见 */
  if (tau <= 0 && S.free < 0.12) { S.pushT = 0.5; S.pushK = Math.min(m.k, (0.3 + 0.7 * S.charge) * Math.max(1, m.k)) * (m.perfect ? 1.05 : 1); S.leg0 = S.h; S.popV = P.push.speed * (1 + P.push.fast * smooth(4, 13, S.sp)); S.charge = 0; S.chargeT = 0; S.held = false; i.crouch = 0; m.pushAt = S.time; sim.emit('pop', { charge: S.pushK }); }
  else if (S.time - S.lastLoad > 0.4 && m.t > 2.5) endMove(sim, S, false, 'nolift');
}
/* 压板：S.pk 从 0（踩平）到 ±1（只剩板头或板尾着雪） */
function press1(S, M, on, dt) { pk(S, on ? M.press || 0 : 0, dt); }
export function pk(S, want, dt, w = 13) { S.pkV = S.pkV || 0; S.pk = S.pk || 0; const a = w * w * (want - S.pk) - 2 * w * S.pkV; S.pkV += a * dt; S.pk += S.pkV * dt; if (!want && Math.abs(S.pk) < 1e-4 && Math.abs(S.pkV) < 1e-3) S.pk = S.pkV = 0; }

/* 贴雪动作 */
function ground(sim, S, m, g, i, dt) {
  const D = m.dir, a = g.act; i.brake = 0; i.crouch = 0; i.jump = false; i.analog = true;
  if (a === 'arc' || a === 'loop') {
    const w = S.sp > 1 ? (S.aP || 0) * D / S.sp : 0; m.ang += Math.max(0, w) * dt; const goal = a === 'loop' ? 2 * Math.PI : 0; const [lo, hi] = g.dur || [2.2, 7];
    i.steer = D; if (m.stage === 'wind' && (Math.abs(S.phi) > 0.7 * Math.atan(g.g) || m.t > 0.55)) { m.stage = 'go'; m.gt = 0; }
    const e = a === 'loop' ? clamp((goal - m.ang) / 0.6, 0, 1) : m.gt === undefined ? 1 : smooth(hi, hi - 0.3, m.gt); S.mg = { g: g.g * lerp(0.75, 1, e), low: g.low ?? smooth(1, 1.5, g.g), loop: a === 'loop', slash: g.slash || 0, edge: g.edge ?? 9 };
    if (m.stage === 'go') { m.gt += dt; const left = a === 'loop' ? goal - m.ang : room(sim, S, g, D) - 0.12, end = a === 'loop' ? left < 0.08 : m.gt > hi || (left < 0 && m.gt > lo * 0.6); m.phase = Math.max(m.phase, a === 'loop' ? lerp(m.cut[0], m.cut[1], clamp(m.ang / goal, 0, 1)) : lerp(m.cut[0], m.cut[1], clamp(m.gt / hi, 0, 1))); if (end) finish(sim, S, m, a === 'loop' ? 1 : m.ang / 6.283); else if (a === 'loop' && (S.sp < 3 || m.gt > hi)) endMove(sim, S, false, 'speed'); } else m.phase = Math.max(m.phase, m.cut[0] * clamp(m.t / 0.5, 0, 1));
    return;
  }
  if (a === 'dodge') { // 拐到刚好让开就停，马上把方向还给玩家；中途往回按也立刻停
    const u = Math.sign(i.steer); m.stage = 'go'; m.phase = clamp(m.t / g.dur, 0, 1); S.mo.chainT = Math.max(S.mo.chainT, S.time - PACE.chain * 0.5 * (S.mo.chain > 0 ? 1 : 9)); if (Math.abs(i.steer) > 0.3 && u !== g.side) return finish(sim, S, m, 0);
    if (m.next === undefined || m.t >= m.next) { m.next = m.t + 0.05; const see = lookOut(sim, S), G = sim.P.g; if (m.t > 0.2 && see(0).t > 8) return finish(sim, S, m, 0); m.pow = TURN.find((k) => see(g.side * k * G).t > 8) || 1; } if (m.t > g.dur) return finish(sim, S, m, 0); i.steer = g.side * m.pow; return;
  }
  if (a === 'check') { m.stage = 'go'; m.phase = clamp(m.t / g.dur, 0, 1); i.analog = false; i.brake = 1; if (m.t > g.dur) finish(sim, S, m, 0); return; }
  if (a === 'kip') { S.mg = null; i.analog = false; m.phase = Math.min(1, Math.max(m.phase, 0.9) + dt / 0.6); if (m.phase >= 1) finish(sim, S, m, 0); return; } // 已经站起来了
  if (a === 'pose') { if (Math.abs(m.steer0 ??= i.steer) !== Math.abs(i.steer) || m.t > g.dur || S.sp > 1.5) return finish(sim, S, m, 0); i.brake = 0.6; m.stage = 'go'; m.phase = clamp(m.t / g.dur, 0, 1); return; }
  if (a === 'hop') { // 弹起换刃：借弯底攒的劲离地，身子从一侧倒到另一侧
    if (m.pushAt < 0) { i.steer = m.keep ??= Math.sign(S.phi) * S.dir || D; const big = Math.abs(S.phi) > 42 * DEG; if (big) i.steer = 0; S.mg = { g: big ? 0.6 : 1.05, low: 0.5 }; /* 倒得太深弹不起来：先收回来一点再弹 */ m.phase = m.cut[0] * Math.min(1, m.t / 0.3); if (m.t > 0.16 && (Math.abs(S.phi) < 44 * DEG || m.t > 0.7)) { const vn = Math.sqrt(2 * sim.P.g * S.n.y * g.h); m.pushAt = S.time; S.pushT = 0.4; S.pushK = 1; S.popV = vn; S.leg0 = S.h; S.charge = 0; sim.emit('pop', { charge: 0.5 }); } }
    else { i.steer = 0; m.phase = Math.min(m.cut[0] + 0.04, m.phase + dt * 0.1); if (S.time - m.pushAt > 0.7 && S.pushT <= 0) endMove(sim, S, false, 'nolift'); } return;
  }
  /* 压板、板上转、横板：时间走固定曲线，转动由上下身反拧给，雪面阻力照算 */
  const T = g.dur * (m.idle ? 0.8 : 1), k = m.t / T, c = m.cut; m.phase = clamp(k, 0, 1); m.stage = k < c[0] ? 'wind' : k < c[1] ? 'go' : m.stage; i.steer = 0; const u = clamp((k - c[0]) / (c[1] - c[0]), 0, 1);
  const end = g.roll ? (u < 0.5 ? 1 : -1) : g.end || 0, on = k > 0.02 && k < c[1] - 0.04; S.mg = { flat: 1, g: 0.3, low: a === 'layspin' ? 0.9 : 0.25, pk: on ? end : 0, yaw: null };
  if (g.half) { const goal = D * Math.PI * g.half, s = u * u * u * (u * (u * 6 - 15) + 10); if (m.yaw0 === undefined && k > c[0]) { m.yaw0 = 1; m.psi = 0; } if (m.yaw0) S.mg.yaw = { want: goal * s, rate: goal * 30 * u * u * (1 - u) * (1 - u) / (T * (c[1] - c[0])) }; }
  if (a === 'layspin') { const q = smooth(0.02, c[0] + 0.06, k) * smooth(0.97, c[1] - 0.08, k); S.mg.lay = { phi: g.side * reg(sim) * g.lay * DEG * q, k: q, edge: g.edge, drag: g.hand ? 0.05 : 0.12 }; S.mg.low = 0.25 + (g.hand ? 0.35 : 0.65) * q; S.hand = Math.max(S.hand, q > 0.6 ? 0.1 : 0); }
  if (a === 'slide') { const s = Math.sin(Math.PI * u) ** 1, goal = D * 84 * DEG; if (m.yaw0 === undefined && k > c[0]) { m.yaw0 = 1; m.psi = 0; } if (m.yaw0) S.mg.yaw = { want: goal * smooth(0, 0.35, u) * smooth(1, 0.65, u), rate: 0 }; }
  if (k >= 1) finish(sim, S, m, m.turns);
}
function finish(sim, S, m, turns) { m.turns = m.turns || Math.round(turns * 100) / 100; m.stage = 'out'; m.ot = 0; m.phase = Math.max(m.phase, m.cut[1]); report(sim, S, m); if (m.then) report(sim, S, { ...m, ...m.then, then: null, done: false, chain: m.chain + 1 }); /* 空中追加的抓板：落稳了才算 */ S.mg = null; }

/* 离地才发现飞不了预计那么久（刚好被小包颠了一下）：换成这点时间做得完的，不硬转 */
function fitDown(sim, S, m, T, Tup = T) { // Tup：不翻的动作能用的滞空
  const A = DEF[m.id].air, M = sim.moves; let b = null; for (const q of MOVES) { if (!q.air || q.air.wall || q.air.tree || q.air.switch || (M && !M.owned[q.id])) continue; const n = needTime(sim, q); if (n > (q.air.flip || q.air.tilt ? T : Tup) || (A.half || A.flip) && q.air.flip) continue; if (!b || n > needTime(sim, b)) b = q; }
  if (!b) b = MOVE.indy; const from = m.id; Object.assign(m, { id: b.id, clip: b.clip, size: b.size, turns: b.air.half / 2, need: needTime(sim, b), tier: 1 }); if (from !== b.id) sim.emit('move', { id: b.id, clip: b.clip, style: sim.style, kind: 'air', perfect: false, chain: m.chain, small: m.small, tier: 1, why: m.why, from });
}
/* 离地时：该开始转了吗。被小包颠起来、还没到起跳点的不算 */
const SHORT = 0.3; // 滞空不到这么久的，不算腾空 s
const real = (m) => m.kind === 'air' && !m.wall && m.need > 0.3;
/* 回到起手：台口在前面就重新找最好的蹬点，不在就马上再蹬一次；一秒内还飞不起来就收掉（windAir） */
function rewind(S, m) { m.skim ??= S.time; m.stage = 'wind'; m.fly = null; m.pushAt = -1; S.charge = Math.max(S.charge, 0.8); if (m.lip && !m.fix) { m.lip.tp = S.time + 0.05; m.due = Math.max(m.due ?? 0, S.time + 0.3); m.tau = undefined; } else m.tau = 0; }
export function moveTakeoff(sim, S, pushing) {
  const m = S.mv; if (!m || m.stage === 'out') { if (m) S.mv = null; return false; } const M = DEF[m.id]; if (M.ground && M.ground.act !== 'hop') { const P = landSpot(sim, S), a = M.ground.act; if (P.t < (a === 'press' ? 0.5 : 0.22)) return false; /* 贴着雪做到一半被颠起来：飞得久就顺势抓一下板，不白做 */ if (m.stage !== 'out' && P.t > needTime(sim, MOVE.indy) + 0.05 && landSafe(sim, S, P, P.t) > 0) { S.pred = P; S.mg = null; Object.assign(m, { kind: 'air', cut: [0.24, 0.84], phase: 0.24, ang: 0, side: 0, fix: false, lip: null, idle: false }); const q = MOVE.indy, from = m.id; Object.assign(m, { id: q.id, clip: q.clip, size: 1, turns: 0, need: needTime(sim, q), tier: 1 }); sim.emit('move', { id: q.id, clip: q.clip, style: sim.style, kind: 'air', perfect: false, chain: m.chain, small: m.small, tier: 1, why: m.why, from }); m.stage = 'go'; m.dur = P.t; startFly(sim, S, m, DEF[m.id]); return true; } endMove(sim, S, false, 'bump'); return false; }
  const ls = landSpot(sim, S); if (real(m) && (S.air.t > 0.1 ? S.air.t : 0) + ls.t < (m.fix ? 0.16 : SHORT)) { rewind(S, m); return false; } /* 只是在台面上颠了一下：不算起跳，落回来接着等台口 */
  if (!pushing && m.pushAt < 0 && (M.ground || ls.t < m.need)) return false; S.pred = ls; { const A = DEF[m.id].air, T = A && (A.flip || A.tilt) && !m.wall ? ls.tf : ls.t; if (m.kind === 'air' && !m.fix && T < m.need * (T < ls.t ? 0.97 : 0.9)) fitDown(sim, S, m, T, ls.t); } S.pk = S.pk || 0; m.stage = 'go'; m.phase = Math.max(m.phase, m.cut[0]); m.dur = S.pred.t; startFly(sim, S, m, DEF[m.id]); return true;
}
/* 落地：干净、勉强、扶地都算做成，摔了不算 */
export function moveLand(sim, S, kind) {
  const m = S.mv; if (!m || m.stage !== 'go' || !m.fly) return; const F = m.fly; m.fly = null; if (kind === 'crash') return endMove(sim, S, false, 'crash'); if (real(m) && !F.hop && !m.fix && S.lastAir && S.lastAir.time < SHORT) { rewind(S, m); return; } /* 台面还在往上抬，板离开一下又碰回来：不算做完，接着等台口 */ m.landKind = kind; if (F.hop) { m.hold = (-m.keep || 0) * (sim.A.air < 0.5 ? 0.6 : 1); /* 写实档没有辅助兜着，接新刃时舵打小一点 */ S.key = m.hold * 0.8; S.steer = m.hold; }
  finish(sim, S, m, m.turns);
}

/* 空中：接抓板或再转半圈 */
export function moveAir(sim, S, i, left) {
  if (sim.moves && S.mv && S.mv.stage === 'wind' && real(S.mv) && S.air.t > 0.1 && left > 0.15 && S.air.t + left > SHORT + 0.02) moveTakeoff(sim, S, true); // 离地时看着飞不久，其实飞起来了：顺势开始做
  if (!sim.moves) return; const mo = S.mo, down = i.act && i.act !== mo.act, m = S.mv, a = S.air; mo.act = i.act; if (mo.offers.length && !mo.offers[0].mid) drop(S, false); if (S.dead || (m && !m.fly)) return; /* 蹬的时候被颠离一瞬间：动作还没真正起飞，空中的按键先不接 */
  const spinning = Math.abs(a.spin) + Math.abs(a.flip) > 0.5 && !m; if (S.tick % PACE.every === 0) {
    if (mo.offers.length && left < (mo.offers[0].mid ? 0.3 : 0)) drop(S, false); else if (!mo.offers.length && left > PACE.hold + 0.3 && a.t > 0.06 && !spinning && !(m && (m.second || DEF[m.id].ground || m.small)) && !(a.t + left < 0.62) && landSafe(sim, S, S.pred, left) > 0) {
      const list = [], d = { tier: left > 0.9 ? 2 : 1, why: a.jumped ? WHY.hop : WHY.bump, t: Math.min(0.6, left - 0.4), lead: Math.min(0.6, left - 0.4), keep: 0.12, air: true };
      if (!m || (!DEF[m.id].air.grab && !DEF[m.id].air.open)) { const q = pick(sim, S, 'Q', (q) => q.kind === 'air' && !q.air.half && !q.air.flip && !q.air.tree && !q.air.wall && q.id !== (m && m.id) && left > 0.45 && q.air.min < left + 0.1); if (q) list.push({ ...offer(S, 'Q', q, d), mid: true }); }
      if (m && m.fly) { const up = upgrade(sim, S, m, left); if (up) list.push({ ...offer(S, 'E', up, d), mid: true }); } if (list.length && !(m && m.t < 0)) show(sim, S, list);
    }
  }
  if (down) { const sl = SLOT[i.act], o = mo.offers.find((q) => q.slot === sl); if (o && !o.mid) { /* 还没按就被颠起来了：空中能抓就抓一下，来不及就等落地再做 */
      const q = !m && !spinning && left > 0.45 ? pick(sim, S, sl, (q) => q.kind === 'air' && !q.air.half && !q.air.flip && !q.air.tree && !q.air.wall && !q.air.tilt && q.air.min < left + 0.1) || MOVE.indy : null; mo.ignored = 0; drop(S, false, true); if (q) grabNow(sim, S, q, { why: o.why, tier: 1 }, left); else mo.queue = { slot: sl, t: S.time }; }
    else if (o) { const q = MOVE[o.id]; mo.ignored = 0; const ch = m ? m.chain + 1 : t0(S); if (m && q.air.half) { drop(S, false, true); m.second = true; m.id = q.id; m.clip = q.clip; m.size = q.size; m.turns = q.air.half / 2; m.chain = ch; m.fly.half = q.air.half; m.fly.L *= 1; sim.emit('move', { id: q.id, clip: q.clip, style: sim.style, kind: 'air', perfect: false, chain: ch, small: false, tier: o.tier, why: o.why }); } else if (m) { drop(S, false, true); m.second = true; m.grab = { id: q.id, clip: q.clip, t: S.time }; m.fly.grab = q.air.grab; m.then = { id: q.id, clip: q.clip, size: 1, turns: 0 }; sim.emit('moveAdd', { id: q.id, clip: q.clip, style: sim.style, kind: 'air', perfect: false, chain: ch, small: false, tier: o.tier, why: o.why }); } else grabNow(sim, S, q, o, left); } else if (!m && !spinning && left > 0.32) grabNow(sim, S, MOVE.indy, { why: WHY.bump, tier: 1, small: true }, left); else if (!m) mo.queue = { slot: sl, t: S.time }; }
}
function grabNow(sim, S, q, o, left) { const ch = t0(S); begin(sim, S, q, { why: o.why, tier: o.tier, perfect: o.at !== undefined && Math.abs(S.time - o.at) <= PACE.perfect, chain: ch, small: !!o.small, T: left }); S.mo.offers = []; S.mo.lastEnd = S.time; const m = S.mv; m.stage = 'go'; m.phase = m.cut[0]; m.dur = left; m.mid = true; startFly(sim, S, m, q); }
/* 收紧以后转得够不够再多半圈：角动量不变，只能靠收身 */
function upgrade(sim, S, m, left) { const M = DEF[m.id].air, F = m.fly; if (!M.half || M.flip || M.tilt || F.sig > 0.75) return null; const q = pick(sim, S, 'E', (q) => q.kind === 'air' && q.air.half === M.half + 1 && !q.air.tilt && !q.air.flip); if (!q) return null; const need = Math.PI * (M.half * (1 - F.sig) + 1), I = sim.P.body.Ispin; return F.L / lerp(I[1], I[0], 0.85) * (left - 0.16) > need * 1.05 ? q : null; }

/* 打断：摔倒、传送、脱板 */
export function moveAbort(sim, S, why) { if (S.mv && S.mv.stage !== 'out') endMove(sim, S, false, why); S.mv = null; S.mg = null; S.mo.offers = []; S.mo.pend = S.mo.queue = null; S.mo.ahead = null; S.mo.calm = S.time; }

/* 公开状态 */
export function publishMove(sim, S, o) {
  o.pipe = S.time - (S.pipeT ?? -9) < 0.1; o.style = sim.style; const t = S.time, H = S.mo.ahead; o.ahead = H && t < H.until && S.mode === 'ride' ? { x: H.x, y: H.y, z: H.z, T: H.T, dist: Math.hypot(H.x - S.p.x, H.z - S.p.z), side: Math.atan2((H.x - S.p.x) * -S.v.z + (H.z - S.p.z) * S.v.x, (H.x - S.p.x) * S.v.x + (H.z - S.p.z) * S.v.z) } : null; o.offers = S.mo.offers.map((q) => ({ slot: q.slot, id: q.id, clip: q.clip, t: q.at - t, lead: Math.max(q.lead, 0.05), perfect: q.perfect, ready: true, tier: q.tier, why: q.why }));
  const m = S.mv; o.move = m ? { id: m.id, clip: m.clip, style: m.style, kind: m.kind, phase: m.phase, stage: m.stage, dir: m.dir, turns: m.turns, dur: m.dur, perfect: m.perfect, chain: m.chain, cut: m.cut, side: m.side, small: m.small, grab: m.grab ? { clip: m.grab.clip, t: t - m.grab.t } : null, hand: m.hand } : null;
}
export { STYLES, MOVES, MOVE };
