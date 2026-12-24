/* 往前看：沿当前去向取一条地形纵剖面，在上面算“从哪儿跳、飞多久、落在哪儿、落得住吗”。
   一次扫描约 145 次取高，之后全是标量运算；每 1/15 s 扫一次。剖面用完即弃，不进存档，结果写回 S（普通对象）。
   只看高度和坡度，不碰状态，所以有没有人按键，滑行本身都不受影响。 */
import { clamp, lerp, smooth } from './vec.js';
import { groundNormal } from './ride.js';
import { bends } from './guard.js';

const NA = 84, NB = 60, N = NA + NB; // 前段细（找起跳点），后段粗（找落点）
const buf = { s: new Float64Array(N), h: new Float64Array(N), v: new Float64Array(N), t: new Float64Array(N), g: new Float64Array(N), n: 0, x: 0, z: 0, dx: 0, dz: 1, px: new Float64Array(N), pz: new Float64Array(N) };

/* 蹬满时垂直雪面的离地速度 */
export const popSpeed = (P, sp, k = 1) => { const J = P.push; return J.speed * (1 + J.fast * smooth(4, 13, sp)) * k; };

export function profile(sim, S, look = 1.85, bend = 1) {
  const T = sim.T, g = sim.P.g, B = buf, l = Math.hypot(S.v.x, S.v.z); if (l < 0.8) { B.n = 0; return B; }
  let dx = S.v.x / l, dz = S.v.z / l, x = S.p.x, z = S.p.z, s = 0, t = 0; const ay = S.v.y / l, v0 = Math.hypot(l, S.v.y); B.x = x; B.z = z; B.dx = dx; B.dz = dz;
  let k = bend * clamp((S.aP || 0) / Math.max(l * l, 9), -0.12, 0.12); // 正在拐的弯：松手后约 0.35 s 里摆直
  B.s[0] = 0; B.h[0] = T.height(x, z); B.v[0] = v0; B.t[0] = 0; B.px[0] = x; B.pz[0] = z; B.g[0] = 0; let y = B.h[0], vy = S.v.y, m1 = S.v.y / l; const mu = 0.045 * g;
  let E = v0 * v0 / 2 + g * B.h[0]; const da = l * look / NA, db = Math.max(v0, 5) * 2.3 / NB;
  for (let i = 1; i < N; i++) {
    const d = i <= NA - 1 ? da : db; if (k && i < NA) { const a = k * d, c = Math.cos(a), q = Math.sin(a), nx = dx * c - dz * q; dz = dz * c + dx * q; dx = nx; k *= Math.exp(-d / (l * 0.3)); }
    x += dx * d; z += dz * d; s += d; const h = T.height(x, z), v1 = B.v[i - 1]; E -= d * (mu + 0.0042 * v1 * v1); let v = Math.sqrt(Math.max(1, 2 * (E - g * h))); { const m = (h - B.h[i - 1]) / d, dm = m - m1; if (dm > 0) { const l = v * v * (1 - Math.cos(Math.atan(dm))) * 0.6; E -= l; v = Math.sqrt(Math.max(1, v * v - 2 * l)); } m1 = m; } // 冲进凹处会顿掉一点速度
   
    const dh = h - B.h[i - 1], dt = Math.hypot(d, dh) / Math.max(0.8, (v + v1) / 2); { const y1 = y + vy * dt - g * dt * dt / 2; if (y1 > h) { y = y1; vy -= g * dt; } else { y = h; vy = dh / dt; } B.g[i] = y - h; } /* 不蹬的话，板会离开雪面多高 */ t += dt; B.s[i] = s; B.h[i] = h; B.v[i] = v; B.t[i] = t; B.px[i] = x; B.pz[i] = z;
  }
  B.d0x = S.v.x / l; B.d0z = S.v.z / l; B.pvT = -1; B.n = N; B.dx = dx; B.dz = dz; return B;
}

/* 从第 i 个点、以垂直雪面 vp 的速度离地，飞多久、落在剖面哪里。返回写进 out */
export function flight(B, i, vp, g, out) {
  const { s, h, v } = B; let j0 = i; while (j0 > 0 && s[i] - s[j0] < 0.6) j0--; const m = i > j0 ? (h[i] - h[j0]) / (s[i] - s[j0]) : (h[1] - h[0]) / (s[1] || 1), c = 1 / Math.sqrt(1 + m * m), vh = v[i] * c - vp * m * c, vy = v[i] * m * c + vp * c;
  out.m = m; out.vh = vh; out.vy = vy; out.i = i; if (vh < 0.6) { out.t = 0; return out; }
  let gap0 = 0, t0 = 0, top = 0, jt = -1, tt = 0; for (let j = i + 1; j < B.n; j++) { // 腿能收，板擦着起伏过去不算落地：低到比雪面还矮 0.25 m 才算，落地时刻取最后一次碰到雪面的时候
    const t = (s[j] - s[i]) / vh, y = h[i] + vy * t - g * t * t / 2, gap = y - h[j]; if (gap > top) top = gap;
    if (gap > 0) jt = -1; else if (jt < 0) { jt = j; tt = t0 + (t - t0) * (gap0 > 0 ? gap0 / (gap0 - gap) : 0); }
    if (gap < -0.25 || (gap <= 0 && j === B.n - 1)) { j = jt; let k = j, q = j; while (k < B.n - 1 && s[k] - s[j] < 0.7) k++; while (q > i && s[j] - s[q] < 0.7) q--; const ml = (h[k] - h[q]) / Math.max(0.05, s[k] - s[q]), vyl = vy - g * tt; out.t = tt; out.top = top; out.j = j; out.sl = s[i] + vh * tt; out.ml = ml; out.vn = Math.max(0, (ml * vh - vyl) / Math.sqrt(1 + ml * ml)); return out; }
    gap0 = Math.max(0, gap); t0 = t;
  }
  out.t = 2.4; out.top = top; out.j = B.n - 1; out.sl = s[B.n - 1]; out.ml = -1; out.vn = 99; return out; // 剖面之外才落地：不知道落在哪，当作不能跳
}

/* 腿能吸收多大的法向落地速度（和 land() 里同一个算法，按腿伸直时的行程） */
export function legCap(sim, ny, depth) { const { A, P } = sim, B = P.body, room = 0.4 + Math.min(0.8, depth) * P.land.snowAbsorb * A.tol; return Math.sqrt(2 * (A.leg - ny) * P.g * 0.86 * room); }

/* 已经在空中（或正要离地）时算落点：重心走抛物线，腿伸直时板够得着雪就是落地；中途擦过起伏时腿会收起来，不算。返回 {t, x, y, z, n} */
export function landSpot(sim, S, c = S.c) {
  let tf = -1, skim = true; const T = sim.T, g = sim.P.g, v = S.v, hi = 0.97; let lo = Math.min(0.66, c.y - T.height(c.x, c.z) - 0.12), t = 0, tc = -1, g0 = 1, t0 = 0;
  for (let i = 0; i < 70; i++) { t += 0.045; const x = c.x + v.x * t, z = c.z + v.z * t, y = c.y + v.y * t - g * t * t / 2 - T.height(x, z), gap = y - hi; if (t > FLIP.from) { if (gap < FLIP.gap && tf < 0) tf = t; if (gap < 0) skim = false; else if (skim && gap > FLIP.up) tf = -1; } if (gap > 0) tc = -1; else if (tc < 0) tc = t0 + (t - t0) * (g0 > 0 ? g0 / (g0 - gap) : 0); if (y < lo) break; if (y > 0.72) lo = 0.66; g0 = Math.max(0, gap); t0 = t; }
  if (tc < 0) tc = t; t = tc; const x = c.x + v.x * t, z = c.z + v.z * t, l = Math.hypot(v.x, v.z) || 1, gd = groundNormal(T, x, z, v.x / l, v.z / l, 0.8); return { t, tf: tf < 0 || tf > t - FLIP.to ? t : tf, x, y: gd.h, z, n: gd.n };
}
/* 已经在飞：照现在的轨迹落下去，站得住吗。返回 0–1 的余量，0 = 不行 */
export function landSafe(sim, S, q, left, slack = 0.86) {
  const T = sim.T, sf = T.surface(q.x, q.z, sim._surf2 ||= {}); if (sf.type === 'rock' || sf.type === 'wood') return 0; const n = q.n, v = S.v, l = Math.hypot(v.x, v.z) || 1, dx = v.x / l, dz = v.z / l;
  if (n.y < 0.62 || Math.abs((n.x * -dz + n.z * dx) / n.y) > 0.75) return 0; const vn = -(v.x * n.x + (v.y - sim.P.g * left) * n.y + v.z * n.z), load = Math.max(0, vn) / legCap(sim, n.y, sf.depth || 0); if (load > slack) return 0;
  { const h0 = T.height(q.x, q.z), e = 0.8 * l * 0.3 + 1, a = (T.height(q.x + dx * e, q.z + dz * e) - h0) / e, b = -(n.x * dx + n.z * dz) / n.y; if (a - b > 0.55) return 0; } // 落地前面就是陡坎
  if (T.collidersNear) { const e = l * left + Math.min(16, 1.1 * l); for (const o of T.collidersNear(S.p.x + dx * e / 2, S.p.z + dz * e / 2, e / 2 + 2) || []) { const u = (o.x - S.p.x) * dx + (o.z - S.p.z) * dz, w = Math.abs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) - o.r; if (u < -0.5 || u > e || w > 0.75 || bends(sim.P, o)) continue; const t = Math.min(left, u / l); if (u > l * left || S.p.y + v.y * t - sim.P.g * t * t / 2 < o.top + 0.4) return 0; } }
  return clamp(1 - load, 0.05, 1);
}
/* 翻着跟头时，身子四面都要让开雪面：重心离雪面不到这么高（减去腿伸直的 0.97 米），就当翻到这儿就得落地了 */
export const FLIP = { gap: 0.1, up: 0.3, from: 0.35, to: 0.1 }; // up：只是从平台边沿上掠过、随后又升到这么高的，不算
/* 蹬伸预演：在剖面上把“现在 → 下蹲 → 蹬伸 → 离地”走一遍，用的是和 ride.js 同一套腿部受力（只留沿路和竖直两个方向），
   所以离地晚多少、坡面掉下去少蹬到多少、提前被颠起来，都算在里面。tc = 几秒后开始蹲，tp = 几秒后开始蹬，k = 蹬几成。
   离地之后重心走抛物线，落地判定和 landSpot 相同。全是标量运算，不取高 */
const DT = 1 / 100; let hp = 0;
const hAt = (B, s) => { const a = B.s; if (s <= 0) return B.h[0] + s * (B.h[2] - B.h[0]) / a[2]; if (hp > B.n - 2) hp = B.n - 2; while (hp > 0 && a[hp] > s) hp--; while (hp < B.n - 2 && a[hp + 1] < s) hp++; return B.h[hp] + (B.h[hp + 1] - B.h[hp]) * Math.min(1, (s - a[hp]) / (a[hp + 1] - a[hp])); };
export function preview(sim, S, B, tc, tp, k, out) {
  const P = sim.P, b = P.body, J = P.push, g = P.g, A = sim.A, dx = B.d0x, dz = B.d0z; hp = 0; out.t = 0; out.i = -1; out.tp = tp;
  let c = (S.c.x - S.p.x) * dx + (S.c.z - S.p.z) * dz, y = S.c.y, u = S.v.x * dx + S.v.z * dz, w = S.v.y, h = S.h, leg = S.leg0, hT = S.hT ?? h, hV = S.hV || 0, m0 = -(S.n.x * dx + S.n.z * dz) / S.n.y, l0 = Math.sqrt(1 + m0 * m0), nx = -m0 / l0, ny = 1 / l0, free = S.free, on = false, end = false, hv = S.hv || 0, pen = S.pen || 0, p = c - nx * h; const p1 = pen / Math.max(0.3, S.aN / (g * ny)) ** 0.8, pm = S.sn ? S.sn.depth : 0; /* 松雪：蹬得越重陷得越深，吃掉一截腿的行程 */ const charged = S.charge;
  const vd0 = J.speed * (1 + J.fast * smooth(4, 13, S.sp)), ks0 = (2 * Math.PI * b.legFreq) ** 2, stand = S.mv ? b.legCrouch : b.legStand;
  const LM = b.legMax * Math.cos(S.zeta || 0); // 松雪里人往后仰，腿能蹬的行程短一截
  const mu0 = clamp((S.dragA || 0.45) / (g * ny), 0.03, 0.14); // 用这一刻真实的雪面阻力
  let t = 0; for (; t < tp + 0.55; t += DT) {
    const h0 = hAt(B, p), sb = (h0 - hAt(B, p - 0.55)) / 0.55, sf = (hAt(B, p + 0.55) - h0) / 0.55, m = (sb + sf) / 2 + Math.max(0, sb - sf - 0.16) / 2, l = 1 / Math.sqrt(1 + m * m), push = t >= tp, q = 1 - Math.exp(-DT / (free > 0 || push ? 0.2 : 0.028));
    nx += (-m * l - nx) * q; ny += (l - ny) * q; { const e = 1 / Math.hypot(nx, ny); nx *= e; ny *= e; }
    const gn = g * ny, vn = u * nx + w * ny; h = (c - p) * nx + (y - h0 - 0.7 * Math.max(0, (sf - sb) * 0.275 - 0.01)) * ny + pen; const crouch = t >= tc ? 1 : 0, tgt = crouch ? b.legCrouch : stand; leg += clamp(tgt - leg, -2.2 * DT, 1.7 * DT);
    const hV0 = hV; hV = clamp(hV0 + clamp(90 * (leg - hT) - 17 * hV0, -0.42 * gn, 5.5) * DT, -2.2, 0.9); hT += hV * DT; let a;
    if (push) {
      const kk = Math.min(k, Math.max(1, k) * (0.3 + 0.7 * Math.min(1, charged + (tp - tc) / 0.34))), vd = vd0 * kk, room = LM - h; if (vn >= vd || room < 0.015 * LM || t > tp + 0.5) { w -= g * DT / 2; end = true /* push.pop 在 rideStep 里会被同一步后面的速度合成盖掉，实际不起作用，这里照实不算 */; break; }
      a = gn + Math.max(J.accel * (0.5 + 0.5 * kk), vd * vd / (2 * Math.max(0.05, room))) + Math.max(0, -vn) * J.arrest;
    } else { const cs = 2 * b.legDamp * Math.sqrt(ks0), Dm = cs + ks0 * DT; a = (gn + (hV - hV0) / DT + ks0 * (hT - h) + cs * hV - Dm * vn + Dm * DT * gn) / (1 + Dm * DT); const e = Math.max(b.soft * g, gn + 1.15 * Math.min(0, vn) ** 2 / (2 * Math.max(0.04, h - b.legMin))); if (a > e) a = lerp(a, e + b.give * (a - e), A.soak * smooth(b.legMin, b.legMin + 0.05, h)); }
    a = clamp(a, 0, A.leg * g); if (h > LM + 0.03) a = 0; if (p1 > 0.005) pen += (Math.min(p1 * (a / gn) ** 0.8, pm) - pen) * (1 - Math.exp(-DT / 0.025)); free = a <= 0.02 * g ? free + DT : 0;
    const v = Math.hypot(u, w) || 1, f = (mu0 * a + 0.0042 * v * v) / v; u += (nx * a - u * f) * DT; w += (ny * a - g - w * f) * DT; c += u * DT; y += w * DT;
    { const e = clamp(hv + b.legExtAcc * DT, 0, b.legExt) * DT, hs = h - pen, cap = Math.min(Math.max(LM + 0.04, hs), hs + e), o = h; let q = hs; for (let r = 0; r < 2; r++) { q += (y - ny * q - hAt(B, c - nx * q)) * ny; q = clamp(q, -2, cap); } h = q + pen; hv = Math.max(0, (h - o) / DT); p = c - nx * h; }
    if (h < b.legMin) { const vv = u * nx + w * ny; if (vv < 0) { u -= nx * vv; w -= ny * vv; } const e = b.legMin - h; c += nx * e; y += ny * e; h = b.legMin; }
    if ((free > 0.05 && h > LM * 0.97) || free > 0.16) { end = push; break; } // 没蹬完就离地了
  }
  if (!end || u < 1) return out; // 还没到蹬的时候就先飞起来了
  let i = hp; while (i > 0 && B.s[i] > p) i--; while (i < B.n - 2 && B.s[i + 1] < p) i++; if (u < 0.6) return out;
  let tf = -1, skim = true, jt = -1, tt = 0, g0 = 1, t0 = 0, top = 0, lo = Math.min(-0.31, y - hAt(B, c) - 1.09); for (let j = i + 1; j < B.n; j++) {
    const s = (B.s[j] - c) / u; if (s <= 0) continue; const e = y + w * s - g * s * s / 2 - B.h[j] - 0.97; if (e > top) top = e; if (s > FLIP.from) { if (e < FLIP.gap && tf < 0) tf = s; if (e < 0) skim = false; else if (skim && e > FLIP.up) tf = -1; } if (e > 0) jt = -1; else if (jt < 0) { jt = j; tt = t0 + (s - t0) * (g0 > 0 ? g0 / (g0 - e) : 0); }
    if (e > -0.25) lo = -Math.min(0.31, 0.1 + 0.6 * s); /* 腿收起来要时间，刚离地时让不开多少 */ if (e < lo) { let a = jt, z = jt; while (a < B.n - 1 && B.s[a] - B.s[jt] < 0.7) a++; while (z > i && B.s[jt] - B.s[z] < 0.7) z--; const ml = (B.h[a] - B.h[z]) / Math.max(0.05, B.s[a] - B.s[z]); out.i = i; out.t = tt; out.tf = tf < 0 || tf > tt - FLIP.to ? tt : tf; out.top = top; out.j = jt; out.sl = c + u * tt; out.ml = ml; out.m = -nx / ny; out.vh = u; out.vy = w; out.vn = Math.max(0, (ml * u - w + g * tt) / Math.sqrt(1 + ml * ml)); out.tau = t; out.x = B.px[i]; out.z = B.pz[i]; return out; } g0 = Math.max(0, e); t0 = s;
  }
  return out; // 剖面之外才落地：不知道落在哪，当作不能跳
}
const TR = Array.from({ length: 48 }, () => ({ t: 0 }));
/* 在 [t0, t1] 秒里挑开始蹬的时刻：飞得久，而且早一点晚一点蹬也差不多久。crouch = 蹬之前蹲多久（传 null = 已经在蹲） */
export function bestPush(sim, S, B, k, t0, t1, out, crouch = 0.3, step = 0.045) {
  const n = Math.min(TR.length, 1 + Math.max(0, Math.round((t1 - t0) / step))); let bi = -1, bv = 0; out.i = -1; out.t = 0;
  for (let i = 0; i < n; i++) { const tp = t0 + i * step; preview(sim, S, B, crouch === null ? 0 : Math.max(0, tp - crouch), tp, k, TR[i]); }
  for (let i = 0; i < n; i++) { const T = TR[i]; if (!(T.t > 0)) continue; const a = i ? TR[i - 1].t : T.t, b = i < n - 1 ? TR[i + 1].t : T.t, v = 0.45 * T.t + 0.55 * Math.min(T.t, a, b) - 0.03 * T.tp; if (v > bv) { bv = v; bi = i; } }
  if (bi < 0) return out; Object.assign(out, TR[bi]); out.edge = bi === n - 1; out.worst = Math.min(TR[Math.max(0, bi - 1)].t, TR[Math.min(n - 1, bi + 1)].t, out.t); return out;
}

/* 落点能不能用：不是岩石、没有树石挡着、横坡不太斜、腿扛得住。返回 0–1 的余量，0 = 不行 */
export function landing(sim, S, B, f, slack = 0.8, skip = null) {
  const T = sim.T, l = f.sl, hv = Math.hypot(B.dx, B.dz) || 1, dx = B.dx / hv, dz = B.dz / hv, i = f.i, x0 = B.px[i], z0 = B.pz[i], d = l - B.s[i], x = x0 + dx * d, z = z0 + dz * d; if (f.j >= B.n - 2) return 0;
  const sf = T.surface(x, z, sim._surf2 ||= {}); if (sf.type === 'rock' || sf.type === 'wood') return 0; const depth = sf.depth || 0;
  const hl = T.height(x + dz * 1.2, z - dx * 1.2), hr = T.height(x - dz * 1.2, z + dx * 1.2), hf = T.height(x + dx * 1.2, z + dz * 1.2), hb = T.height(x - dx * 1.2, z - dz * 1.2), q = (hr - hl) / 2.4, m = (hf - hb) / 2.4, ny = 1 / Math.sqrt(1 + q * q + m * m);
  if (Math.abs(q) > 0.75 || ny < 0.62 || Math.abs(m - f.ml) > 0.45) return 0; const vn = Math.max(f.vn, (m * f.vh - (f.vy - sim.P.g * f.t)) * ny), load = vn / legCap(sim, ny, depth); if (load > slack) return 0;
  /* 落地后还要滑出去 8 米：别正对着树、墙 */
  const h0 = T.height(x, z), h1 = T.height(x + dx * 7, z + dz * 7); if ((h1 - h0) / 7 > 0.55) return 0;
  if (T.collidersNear) { const e = d + Math.min(16, 1.1 * f.vh), cx = x0 + dx * e / 2, cz = z0 + dz * e / 2; for (const o of T.collidersNear(cx, cz, e / 2 + 2) || []) { const u = (o.x - x0) * dx + (o.z - z0) * dz, w = Math.abs((o.x - x0) * dz - (o.z - z0) * dx) - o.r; if (u < -0.5 || u > e || w > 0.75 || o === skip || bends(sim.P, o)) continue; const t = Math.min(f.t, u / f.vh), y = B.h[i] + f.vy * t - sim.P.g * t * t / 2; if (u > d || y < o.top + 0.4) return 0; } }
  return clamp(1 - load, 0.05, 1);
}
/* 前面 t 秒内的路况：最近的障碍、最大的坡度突变、横坡。给贴雪动作用 */
export function clearAhead(sim, S, sec, half = 1.6) {
  const T = sim.T, l = Math.hypot(S.v.x, S.v.z); if (l < 0.5) return true; const dx = S.v.x / l, dz = S.v.z / l, d = Math.max(4, l * sec); if (!T.collidersNear) return true;
  for (const o of T.collidersNear(S.p.x + dx * d / 2, S.p.z + dz * d / 2, d / 2 + half + 1) || []) { const u = (o.x - S.p.x) * dx + (o.z - S.p.z) * dz, w = Math.abs((o.x - S.p.x) * dz - (o.z - S.p.z) * dx) - o.r; if (u > 0 && u < d && w < half && !bends(sim.P, o)) return false; } return true;
}
/* 从 (x, z) 出发朝 (dx, dz) 走 d 米，每米往右拐 K 弧度，左右各 half 米内碰得到树石吗 */
export function pathClear(sim, x, z, dx, dz, d, K, half) {
  const T = sim.T; if (!T.collidersNear) return true; const R = Math.abs(K) > 1e-3 ? 1 / K : 0, a = R ? Math.min(Math.abs(d / R), 1.5) : 0, L = R ? a * Math.abs(R) : d, e = R ? Math.sign(R) * (1 - Math.cos(a / 2)) * Math.abs(R) : 0, u0 = R ? Math.sin(a / 2) * Math.abs(R) : d / 2; // 圆弧的中点
  for (const o of T.collidersNear(x + dx * u0 - dz * e, z + dz * u0 + dx * e, L / 2 + half + 1) || []) {
    const ox = o.x - x, oz = o.z - z, u = ox * dx + oz * dz, y = -ox * dz + oz * dx; let s = u, w = Math.abs(y); if (R) { const v = (R - y) * Math.sign(R); w = Math.abs(Math.hypot(u, v) - Math.abs(R)); s = Math.atan2(u, v) * Math.abs(R); }
    if (s > 0 && s < L && w - o.r < half && !bends(sim.P, o)) return false; } return true;
}
/* 剖面在 t 秒内有多颠：相邻坡度的最大变化 */
export function rough(B, sec) { let r = 0, m0 = null; for (let i = 4; i < B.n && B.t[i] < sec; i += 4) { const m = (B.h[i] - B.h[i - 4]) / Math.max(0.05, B.s[i] - B.s[i - 4]); if (m0 !== null) r = Math.max(r, Math.abs(m - m0)); m0 = m; } return r; }
