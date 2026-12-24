/* 低速脱困。纯 JS、确定性，状态都在 S 里。
   滑行中几乎停住、又按着 W（或 A / D、空格）时，告诉 ride.js 往哪边拧板、从雪里提出来多少、腿往前蹬多少；
   掉进两壁都高的窄沟时，把来回荡的劲收掉，按 W 就顺着沟找出口。正常的蹬行、压板推进不在这里，走 S.skateF。 */
import { clamp, lerp, smooth, wrap } from './vec.js';
import { DEG } from './params.js';
import { bends } from './guard.js';

const RAY = [1.2, 2.4, 4, 6.5, 10, 16, 25], NDIR = 24;
/* 从 (x, z) 出发，往哪个方向最容易走出去：先看要翻多高的坎，再看能掉下去多少、近处有没有挡路的。
   prefer 是玩家想去的方向，bias 是听他的程度。返回世界朝向（0 = -z，向 +x 为正） */
export function exitYaw(T, x, z, prefer, bias, near) {
  const h0 = T.height(x, z); let best = 1e9, out = prefer;
  for (let k = 0; k < NDIR; k++) {
    const a = k / NDIR * 2 * Math.PI, sx = Math.sin(a), sz = -Math.cos(a); let top = 0, low = 0, c = 0, p = h0, pd = 0;
    for (const d of RAY) { const h = T.height(x + sx * d, z + sz * d); top = Math.max(top, h - h0); low = Math.max(low, h0 - h); const g = (h - p) / (d - pd); if (d < 7) c += 1.2 * Math.max(0, g) + 0.8 * Math.max(0, -g - 1.1); if (top > low + 1.2) break; p = h; pd = d; }
    c += 1.6 * top - 0.55 * Math.min(low, 7) - bias * Math.cos(a - prefer);
    for (const o of near || []) { const ox = o.x - x, oz = o.z - z, f = ox * sx + oz * sz, s = Math.abs(ox * sz - oz * sx); if (f > 0 && f < 6 + o.r && s < o.r + 0.5) c += 4 * (1 - f / (7 + o.r)); }
    if (c < best) { best = c; out = a; }
  }
  return out;
}

/* 脚下是不是窄沟。先顺坡找到沟底，再看沟底两侧 span 米处是不是都高。
   返回 null 或 { x, z 沟底, cx, cz 横着穿沟的方向, rim 矮的那侧比脚下高多少, k 0..1 }。公园半管、峡谷谷底都比这宽，不算 */
export function gutter(P, T, x, z) {
  if (T.patch && T.patch.inPipe(x, z)) return null; // 修出来的半管，两头都通
  const G = P.escape.gut; let bx = x, bz = z, h = T.height(x, z), pit = false; const h0 = h;
  for (let q = 0; q < 6; q++) { const e = 0.7, gx = T.height(bx + e, bz) - T.height(bx - e, bz), gz = T.height(bx, bz + e) - T.height(bx, bz - e), l = Math.hypot(gx, gz); if (l < 0.12 * 2 * e) { pit = true; break; } const s = Math.min(1.8, 2.4 * l / (2 * e) + 0.4), nx = bx - gx / l * s, nz = bz - gz / l * s, q1 = T.height(nx, nz); if (q1 > h - 0.03) { pit = true; break; } bx = nx; bz = nz; h = q1; }
  let k = 0, cx = 1, cz = 0, rim = 0;
  for (let a = 0; a < 8; a++) { const c = Math.cos(a * Math.PI / 8), s = Math.sin(a * Math.PI / 8); let m = 0; for (const d of [G.span, G.span * 0.7]) m = Math.max(m, Math.min(T.height(bx + d * c, bz + d * s), T.height(bx - d * c, bz - d * s)) - h - (d < G.span ? 0.4 : 0)); if (m > k) { k = m; cx = c; cz = s; } }
  const b = pit ? bowl(T, bx, bz) : 0; k = smooth(G.rise * 0.65, G.rise, k); if (k < 0.01 && b < 0.01) return null;
  { const far = (g) => { let m = -1e9; for (let d = 3; d <= 12; d += 3) m = Math.max(m, T.height(bx + cx * d * g, bz + cz * d * g)); return m; }; rim = Math.min(far(1), far(-1)) - h0; }
  return { x: bx, z: bz, cx, cz, rim, up: h0 - h, k, pit: b };
}
/* 脚下是不是凹下去的（坑、沟、碗底）：四周 r 米一圈平均比脚下高多少 */
const bowl = (T, x, z, r = 4) => { let m = 0; for (let a = 0; a < 8; a++) m += T.height(x + r * Math.cos(a * Math.PI / 4), z + r * Math.sin(a * Math.PI / 4)); return smooth(0.3, 0.8, m / 8 - T.height(x, z)); };
/* 找出口：以 (x, z) 为中心铺 2 m 的格子，走一条少翻坎、不爬太陡、绕开障碍的路，走到比这里低 3 m 或者离开 58 m 为止。
   返回 { yaw 眼下该往哪走, up 路上一共要翻多高, steep 最陡的上坡（正切）}，没有路返回 null */
const RN = 61, RC = 30, RG = 2, _H = new Float64Array(RN * RN), _B = new Float64Array(RN * RN), _P = new Int16Array(RN * RN), DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1];
export function route(T, x, z, cols, keep = null, steepMax = 0.55) {
  for (let j = 0, k = 0; j < RN; j++) for (let i = 0; i < RN; i++, k++) { _H[k] = T.height(x + (i - RC) * RG, z + (j - RC) * RG); _B[k] = 1e9; _P[k] = -1; }
  let best = 1e9;
  const c0 = RC * RN + RC, h0 = _H[c0], open = [c0], at = (o, k) => Math.hypot(o.x - x - ((k % RN) - RC) * RG, o.z - z - (((k / RN) | 0) - RC) * RG) < o.r + 0.8; _B[c0] = 0; let end = -1;
  const key = [0], push = (k, v) => { let n = open.length; open.push(k); key.push(v); while (n > 0) { const p = (n - 1) >> 1; if (key[p] <= v) break; open[n] = open[p]; key[n] = key[p]; n = p; } open[n] = k; key[n] = v; }; // 小根堆
  const pop = () => { const k = open[0], l = open.pop(), v = key.pop(), N = open.length; if (N) { let n = 0; for (;;) { let c = 2 * n + 1; if (c >= N) break; if (c + 1 < N && key[c + 1] < key[c]) c++; if (key[c] >= v) break; open[n] = open[c]; key[n] = key[c]; n = c; } open[n] = l; key[n] = v; } return k; };
  const seen = new Uint8Array(RN * RN);
  while (open.length) {
    const k = pop(), i = k % RN, j = (k / RN) | 0; if (seen[k]) continue; seen[k] = 1;
    if (_B[k] >= best) break;
    if (_H[k] < h0 - 3 || Math.hypot(i - RC, j - RC) * RG >= 58) { const c = _B[k] + (keep ? Math.min(14, 0.4 * Math.hypot(x + (i - RC) * RG - keep.x, z + (j - RC) * RG - keep.z)) : 0); if (c < best) { best = c; end = k; } continue; } // keep：上回认准的出口，差不多的话别换
    for (let n = 0; n < 8; n++) { const I = i + DI[n], J = j + DJ[n]; if (I < 0 || J < 0 || I >= RN || J >= RN) continue; const m = J * RN + I, d = RG * (n < 4 ? 1 : 1.4142), dh = _H[m] - _H[k], g = dh / d; let c = 0.09 * d + (dh > 0 ? 1.5 * dh * (1 + 6 * Math.max(0, g - steepMax)) : 0) + 1.2 * Math.max(0, -g - 1.2); if (cols && cols.length && cols.some((o) => at(o, m))) c += 5; if (_B[k] + c < _B[m] - 1e-9) { _B[m] = _B[k] + c; _P[m] = k; push(m, _B[m]); } }
  }
  if (end < 0) return null; let up = 0, steep = 0; const pts = [];
  for (let k = end; k >= 0; k = _P[k]) { pts.push(x + ((k % RN) - RC) * RG, z + (((k / RN) | 0) - RC) * RG); const p = _P[k]; if (p >= 0) { const d = RG * Math.hypot((k % RN) - (p % RN), ((k / RN) | 0) - ((p / RN) | 0)), dh = _H[k] - _H[p]; if (dh > 0) { up += dh; steep = Math.max(steep, dh / d); } } }
  return { pts, up, steep, x: pts[0], z: pts[1] }; // pts 从出口往回排，最后一个是脚下
}
/* 沿着认准的路走：给出前方三四米处的方向；偏离太远返回 null，要重新找 */
function follow(w, x, z) {
  const P = w.pts; let b = 0, bd = 1e9; for (let i = 0; i < P.length; i += 2) { const d = Math.hypot(P[i] - x, P[i + 1] - z); if (d < bd - 1e-9) { bd = d; b = i; } }
  if (bd > 4 || (b === 0 && bd < 2)) return null; let i = b; while (i > 0 && Math.hypot(P[i] - x, P[i + 1] - z) < 3.4) i -= 2; return Math.atan2(P[i] - x, -(P[i + 1] - z));
}

/* 想往 yaw 走，身边有树有石头：换成离它最近、走得通一米多的方向；四面都通就原样返回 */
function sidestep(sim, p, yaw) {
  const N = sim._near; if (!N) return yaw; const R = sim.P.hit.rider, L = N.list.filter((o) => p.y < o.top - 0.05 && !bends(sim.P, o) && Math.hypot(o.x - p.x, o.z - p.z) < o.r + R + 1.3); if (!L.length) return yaw;
  let best = yaw, bs = -1e9; for (let k = 0; k <= 24; k++) { const a = yaw + (k & 1 ? 1 : -1) * ((k + 1) >> 1) * 15 * DEG, ux = Math.sin(a), uz = -Math.cos(a); let free = 1.3; for (const o of L) { const fx = p.x - o.x, fz = p.z - o.z, b = fx * ux + fz * uz, rr = o.r + R + 0.03, c = fx * fx + fz * fz - rr * rr; if (b >= 0) continue; if (c <= 0) { free = Math.min(free, b > -0.12 ? 0.6 : 0); continue; } const d = b * b - c; if (d > 0) free = Math.min(free, -b - Math.sqrt(d)); } const s = Math.min(free, 1.2) * 2 - Math.abs(wrap(a - yaw)) * 0.5; if (s > bs + 1e-9) { bs = s; best = a; } }
  return best;
}

/* 每步调一次。给出 S.esc = null | { k 作用程度, w 接管转向的程度, yaw 想要的行进朝向, rate 拧板角速度, lift 雪阻减多少, err 还差多少角 }、S.escF（沿行进方向的附加推力，牛）、S.gut（在不在窄沟里） */
export function escapeStep(sim, S, i, dt) {
  const E = sim.P.escape, T = sim.T, W = Math.max(i.push, sim.A.push ? i.crouch : 0), st = Math.abs(i.steer) > 0.3 ? i.steer : 0, hop = S.pushT > 0 || S.popT > 0, E0 = S.esc, help = sim.A.push;
  S.hintT = Math.max(0, (S.hintT || 0) - dt); if (!(S.gut && S.gut.k > 0.01) || W < 0.1) S.gutT = Math.max(0, (S.gutT || 0) - 3 * dt);
  /* ---- 窄沟 ---- */
  if (S.tick % 16 === 0) { S.gut = help && S.sp < 13 ? gutter(sim.P, T, S.p.x, S.p.z) : null; if (S.gut) S.gut.k *= smooth(1.25, 0.85, S.sp * S.sp / 2 / (sim.P.g * Math.max(0.3, S.gut.rim))); /* 速度够冲出去的不管 */ }
  const g = S.gut && S.gut.k > 0.01 ? S.gut : null, pit = S.gut ? S.gut.pit : 0, hv = Math.hypot(S.v.x, S.v.z), sp3 = Math.hypot(hv, S.v.y), G = E.gut, gs = sim.P.g * Math.hypot(S.n.x, S.n.z);
  const slowBy = (a) => { const q = sp3 > 1e-6 ? Math.min(1, a * dt / sp3) : 0; S.v.x *= 1 - q; S.v.y *= 1 - q; S.v.z *= 1 - q; };
  if (i.brake > 0.2) { const ice = S.sn ? smooth(1e9, 8e9, S.sn.H) : 0, k = Math.max(g ? g.k : 0, pit, help * smooth(5.5, 3.5, sp3) * (1 - 0.8 * ice) * smooth(0.35, 0.6, S.n.y)); if (k > 0) slowBy(i.brake * k * (G.stop + 0.98 * gs)); } // 刹车：沟里两壁夹着，刃和手都能撑住；别处慢下来以后，立着刃能在坡上站住，不会一直蹭着往下溜
  else {
    if (g) { const vc = S.v.x * g.cx + S.v.z * g.cz, q = Math.abs(vc) > 1e-6 ? Math.min(1, g.k * (G.calm + G.hold * (0.3 + 0.7 * smooth(1.6, 0.5, g.up)) / Math.abs(vc)) * dt) : 0, ry = hv > 0.1 ? S.v.y / hv : 0; S.v.x -= vc * q * g.cx; S.v.z -= vc * q * g.cz; S.v.y = ry * Math.hypot(S.v.x, S.v.z); }
    if (pit && W < 0.1 && !st) { const lie = Math.max(smooth(0.62, 0.8, S.n.y), smooth(0.95, 0.6, S.gut.up)) * smooth(1.8, 0.7, S.gut.up); slowBy(pit * lie * smooth(5, 2.5, sp3) * (1.8 + gs)); } // 坑底、窄沟底：板横担在两壁之间，慢下来就停住，不会一直晃；贴在陡壁上时照样滑下来，不会挂住
  }
  /* ---- 转向和推力 ---- */
  S.lowT = S.sp < E.on ? (S.lowT || 0) + dt : 0; // 陡壁上荡到最高点会有一瞬间很慢，那不是陷住
  if (W > 0.1 && help) { // 按着往前却总在一小片地方打转：算困住了，一直领到离开为止
    const a = S.trap || (S.trap = { x: S.p.x, z: S.p.z, t: 0, on: false, out: null }); a.t += dt;
    if (Math.hypot(S.p.x - a.x, S.p.z - a.z) > (a.on ? 22 : 9)) { if (a.on) { a.on = false; a.out = null; } a.x = S.p.x; a.z = S.p.z; a.t = 0; } else if (a.t > 4.5) a.on = true;
  } else S.trap = null;
  const trap = !!(S.trap && S.trap.on);
  S.escF = 0; const vOff = trap ? E.gut.vmax : g && W > 0.1 ? lerp(E.off, E.gut.vmax, g.k) : g && st ? lerp(E.off, 4.5, g.k) : E.off, on = i.brake < 0.2 && (W > 0.1 || st || hop || i.jump || g) && S.sp < (E0 || g || trap ? vOff : E.on) && (E0 || g || trap || S.lowT > 0.4 * smooth(12 * DEG, 25 * DEG, Math.acos(clamp(S.n.y, -1, 1))));
  if (!on) { if (E0) { E0.k -= dt / 0.25; E0.w = Math.min(E0.w, E0.k); if (E0.k <= 0) S.esc = null; } S.slowT = Math.max(0, (S.slowT || 0) - 2 * dt); return; }
  if (!E0) S.esc = { k: 0, w: 0, yaw: 0, rate: 0, lift: 0, err: 0, scan: 0, held: 0, up: 0, steep: 0, go: null };
  /* 该不该提示改成步行：按着往前却挪不动一秒半，或者困在沟里、出口太高太陡 */
  const e = S.esc; e.k = Math.min(1, e.k + dt / 0.12); S.slowT = S.sp < E.on && (W > 0.1 || i.jump) ? (S.slowT || 0) + dt : Math.max(0, (S.slowT || 0) - dt); if (S.slowT > 1.5 || (trap && (e.up > 3 || e.steep > 0.5 || S.trap.t > 7)) || (g && W > 0.1 && (S.gutT = (S.gutT || 0) + dt) > 8)) S.hintT = 2; e.held = st ? e.held + dt : 0;
  let hd = Math.atan2(S.t.x * S.dir, -S.t.z * S.dir); const go = W > 0.1 || hop || i.jump, own = st && (g || e.held < 1.2); // own：方向归玩家
  if (go) { // 玩家按着方向就听他的；没按、或者按了很久还挪不动，才按地形来
    if ((e.scan -= dt) <= 0) {
      e.scan = 0.25;
      const cols = sim._near && sim._near.list.filter((o) => !bends(sim.P, o)); let r = null; // 沟里，或者挪不动有一会儿了：铺格子找路；平常只看几个方向，省事
      if (g || trap || S.slowT > 2) {
        let w = S.way, y = w && S.time - w.t < 25 && !(S.slowT > 3.5 && S.time - w.t > 3.5) ? follow(w, S.p.x, S.p.z) : null;
        if (y === null) { r = route(T, S.p.x, S.p.z, cols, w && S.slowT < 3.5 ? w : null); w = S.way = r ? { ...r, t: S.time } : null; y = r ? follow(r, S.p.x, S.p.z) : null; }
        if (y !== null) { r = w; e.yaw = y; e.up = w.up; e.steep = w.steep; } else { r = null; e.up = 99; }
      }
      if (!r) e.yaw = exitYaw(T, S.p.x, S.p.z, st ? hd + st * 70 * DEG : hd, lerp(st ? E.heed : 0.4, st ? 0.08 : 0.4, smooth(0.8, 2.6, S.slowT)), cols);
    }
    if (!own && S.sp < 2.5 && S.tick % 12 === 0) e.go = sidestep(sim, S.p, e.yaw);
    if (S.sp >= 2.5) e.go = null; const to = e.go ?? e.yaw;
    if (!own && S.sp < 1.2 && Math.abs(wrap(to - hd)) > 100 * DEG && S.time - (S.flipT || -9) > 1) { S.dir = -S.dir; S.flipT = S.time; hd = wrap(hd + Math.PI); } // 差不多正好反着：不掉头，直接用板尾那头走
    e.err = own ? 0 : wrap(to - hd); e.rate = own ? st * E.turn : clamp(5 * e.err, -E.turn, E.turn);
  } else { e.err = 0; e.rate = st * E.turn; const s = Math.hypot(S.n.x, S.n.z); if (s < 0.04) { e.cap = Math.min(e.cap ?? 9, sp3 + 0.02); if (sp3 > e.cap) slowBy((sp3 - e.cap) / dt); } else e.cap = 9; /* 平地上原地拧板不该把人拧跑 */ if (st && !g && s > 0.09) { const a = wrap(Math.atan2(S.n.x, -S.n.z) - hd); if (a * st < 0) e.rate *= smooth(100 * DEG, 78 * DEG, Math.abs(a)); } } // 只按方向：能转到比横着再多一点，不会自己拧上山。沟里什么都不按时 rate = 0，板头不自己乱转
  e.w = e.k * (g ? smooth(vOff + 1, vOff * 0.7, S.sp) * (trap ? 1 : g.k) : trap ? smooth(vOff + 1, vOff * 0.7, S.sp) : smooth(2.8, 1.5, S.sp)); e.w = Math.max(e.w, e.k * smooth(2.8, 1.5, S.sp));
  const deep = smooth(0.03, 0.22, S.sn ? S.sn.depth : 0), f = go ? smooth(75 * DEG, 25 * DEG, Math.abs(e.err)) : 0;
  e.lift = Math.max(Math.abs(e.err) > 20 * DEG || st ? 0.85 : 0, 0.75 * deep * f) * (S.sp > E.on ? smooth(vOff + 0.6, E.on, S.sp) : 1);
  if (go && W > 0.1) { // 一窜一窜地往前拱：陷得深、面前是上坡时才给，走起来就收
    const up = Math.max(0, S.t.y * S.dir), need = E.push * (0.35 + 0.65 * deep) + sim.P.body.mass * sim.P.g * Math.min(up, E.climb) * 1.1, ph = (S.slowT / 0.62) % 1;
    S.escF = need * W * f * e.k * (0.55 + 0.9 * Math.sin(Math.PI * ph)) * (g || trap ? smooth(3.4, 2, S.sp) : smooth(E.off + 0.4, E.on * 0.6, S.sp));
  }
  if (trap && !own && hv > 0.3) { // 困住时：不往出口去的那部分速度收掉，别在碗里来回荡
    const ux = Math.sin(e.yaw), uz = -Math.cos(e.yaw), a = S.v.x * ux + S.v.z * uz, q = Math.min(1, 1.6 * dt), k = S.v.y / hv; S.v.x -= (S.v.x - Math.max(0, a) * ux) * q; S.v.z -= (S.v.z - Math.max(0, a) * uz) * q; S.v.y = k * Math.hypot(S.v.x, S.v.z);
  }
  if (S.pushT > 0) S.escF += E.hop * f; // 空格：斜着往前蹬
}
