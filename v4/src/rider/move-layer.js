/* 动作层：读 state.move，算出这一刻的姿势、抓板和撑雪的手、板的弯曲，盖在滑行姿势上。
   坐标系和 motion.js 相同（F：x 脚尖侧、y 雪面法线或板面、z 板尾）。只输出目标，平滑交给弹簧。 */
import { clamp, lerp, mix, norm, smooth, wrap, qrot, qface, qbetween, slerp, add, sub, dot } from './vec.js';
import { CLIPS, HOLDS, VARIANTS, ALL, clipOf, sample, stageTime } from './moves.js';

const Z = (v) => [v[0], v[1], -v[2]], dir = (a) => [Math.cos(a), 0, -Math.sin(a)], s3 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const lerpF = (a, b, k) => (Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * k) : a + (b - a) * k);
/* 前后镜像：倒滑，或支点换到另一头 */
const mirZ = (q) => { const r = { ...q, p: Z(q.p), pu: Z(q.pu), cu: Z(q.cu), yp: -q.yp, yc: -q.yc, L: q.R, R: q.L, k: [q.k[1], q.k[0]], hd: [-q.hd[0], q.hd[1]], m: [q.m[0], q.m[2], q.m[1]] }; return r; };
const mixQ = (a, b, k) => { if (k <= 0) return a; if (k >= 1) return b; const o = {}; for (const f of ALL) o[f] = lerpF(a[f], b[f], k); return o; };
/* 同一个动作每次略有不同：手、躯干、时机的小变化，由序号决定，回放可重复 */
const VAR = [
  { L: [0, 0, 0], R: [0, 0, 0], cu: [0, 0, 0], yc: 0, t: 0 },
  { L: [0.05, 0.10, -0.06], R: [0.04, -0.07, 0.08], cu: [-0.08, 0, 0.07], yc: 0.10, t: 0.03 },
  { L: [-0.04, -0.08, 0.08], R: [0.05, 0.12, -0.05], cu: [0.10, 0, -0.07], yc: -0.10, t: -0.03 },
];

export class MoveLayer {
  constructor() { this.reset(); }
  reset() { this.go = 1; this.w = 0; this.k = 0; this.on = false; this.clip = null; this.name = null; this.s = 0; this.sw = 1; this.sd = 1; this.pe = 0; this.pose = null; this.x = 1; this.from = null; this.n = 0; this.h = {}; this.lead = 0; this.perf = 0; this.t = 0; this.phase = 0; this.seq = null; this.hand = null; this.heel = false; }
  get laid() { return this.w > 0 && !!this.clip?.laid; }
  /* m 动作主体；S 状态；c { th 立刃, L 质心在 F 里, wup 世界上方在 F 里, bkN 板尾方向和雪面法线的点积, wA 在空中的比例 } */
  step(m, dt, S, c) {
    const mv0 = S.move, name0 = mv0 ? clipOf(mv0) : null, mv = ['ride', 'air', 'ready', 'finish', 'skate'].includes(S.mode) || (S.mode === 'getup' && name0 === 'kipup') ? mv0 : null, name = mv ? name0 : null; this.t += dt;
    if (name) {
      const st = stageTime(mv, CLIPS[name]), again = name === this.name && this.on && (mv.n === undefined ? st >= this.st - 0.4 : mv.n === this.seq);
      if (!again) { // 新动作：从当前输出出发过渡过去
        this.from = this.pose && this.w > 0.02 ? this.pose : null; this.x = this.from ? 0 : 1; this.name = name; this.clip = CLIPS[name]; this.s = Math.min(st, 0.35); this.seq = mv.n; this.n++; const c_ = this.cnt ||= {}, k_ = c_[name] = (c_[name] ?? -1) + 1, vi = Number.isInteger(mv.var) ? ((mv.var % 3) + 3) % 3 : k_ % 3; this.vr = VAR[VARIANTS[name] ? 0 : vi]; this.vx = VARIANTS[name]?.[vi] || null; this.go = CLIPS[name].air && mv.dur > 0.1 ? mv.dur : 1; if (!this.on || this.w < 0.05) this.sw = m.sw; this.sw0 = S.sw ? -1 : 1; this.lead = Math.sign(-(mv.dir || 0)) * (mv.turns === 0 ? 0 : 1); this.pe0 = 0; this.half = Math.abs(Math.round((mv.turns || 0) * 2)) % 2 === 1; this.on = true; this.flipN = 0; this.swT = this.sw0;
      }
      this.st = st; this.s = clamp(st, this.s, this.s + dt * (this.clip.air && this.s > 0.78 && this.s < 1.1 ? 3.2 : 11)); /* 蹬腿要用掉几帧，不会一帧弹直 */ this.perf += ((mv.perfect ? 1 : 0) - this.perf) * (1 - Math.exp(-dt * 10)); if (mv.hand && Number.isFinite(mv.hand.x + mv.hand.y + mv.hand.z)) this.hand = mv.hand; else if (!mv.hand) this.hand = null;
      if (this.lead) { const y = Math.sign(-(mv.dir || 0)); if (y) this.lead = y; }
    } else if (this.on) { this.on = false; this.s = Math.max(this.s, Math.min(3, this.s)); }
    if (this.on && S.mode === 'crash') this.on = false;
    /* 权重：进入 0.12 s，退出 0.28 s */
    const ath = Math.abs(c.th); this.k = clamp(this.k + (this.on ? dt / 0.12 : -dt / 0.28 * (this.clip?.laid && !S.air ? 1 - 0.75 * smooth(0.15, 0.6, ath) : 1)), 0, 1); if (!this.on && S.mode === 'crash') this.k = Math.max(0, this.k - dt * 6); if (this.k <= 0) { this.w = 0; this.pose = null; this.name = null; this._hands(dt, S, c, false); return null; }
    const C = this.clip; let s = this.s;
    /* 贴地动作的起身跟着板放平走：板还立着，人就还压着，不会先站起来 */
    if (C.laid) { this.pk = this.on && s < 2 ? Math.max(s < 0.6 ? 0.6 : this.pk || 0, ath) : this.pk || 0.6; if (s > 2) s = Math.min(s, 2 + 0.95 * smooth(1, 0.25, ath / this.pk)); }
    /* 正滑 / 倒滑：空中的转体在快落地时才换到落地后的方向；雪上转在过半时换 */
    if (this.half && (C.air ? s > 1.62 : s > 1.5)) this.swT = -this.sw0; else if (!this.half) this.swT = this.on && s < 1.9 ? this.sw0 : S.sw ? -1 : 1; if (!this.on) this.swT = S.sw ? -1 : 1; this.sw += clamp(this.swT - this.sw, -dt * 4.2, dt * 4.2);
    if (Math.abs(c.th) > 0.12) this.sdT = Math.sign(c.th); this.sdT ??= C.side || 1; if (this.w < 0.05) this.sd = this.sdT; this.sd += clamp(this.sdT - this.sd, -dt * 6, dt * 6); const sd = Math.sin(this.sd * Math.PI / 2);
    let q = sample(C, C.air || s < 1 || s > 2 ? s : clamp(s + this.vr.t * Math.sin((s - 1) * Math.PI), 1, 2));
    const act = smooth(0.9, 1.2, s) * smooth(2.1, 1.85, s); // 动作最核心的那一段
    /* 每次的小变化和踩准时机的舒展 */
    { const v = this.vr, P = this.perf, a = act; q.L = add(q.L, [v.L[0] * a + 0.06 * P * a, v.L[1] * a + 0.09 * P * a, v.L[2] * a]); q.R = add(q.R, [v.R[0] * a + 0.06 * P * a, v.R[1] * a + 0.09 * P * a, v.R[2] * a]); q.cu = add(q.cu, [v.cu[0] * a - 0.10 * P * a, 0, v.cu[2] * a]); q.yc += v.yc * a; if (C.air) q.p = add(q.p, [0, 0.025 * P * a, 0]); const x = this.vx; if (x) for (const f in x) q[f] = Array.isArray(x[f]) ? q[f].map((v0, i) => v0 + x[f][i] * a) : q[f] + x[f] * a; }
    /* 压板、贴地时一直在找平衡：两手一高一低地补，躯干和胯跟着小幅晃，不会定住 */
    if (!C.air && !C.snow) { const a = act * (C.laid ? 0.4 : 1), t = this.t + this.n * 1.7, u = Math.sin(t * 5.1) * 0.6 + Math.sin(t * 8.3 + 1) * 0.4, v = Math.sin(t * 3.7 + 2); q.L = add(q.L, [0.02 * v * a, 0.10 * u * a, 0.05 * v * a]); q.R = add(q.R, [-0.02 * v * a, (-0.09 * u + 0.03 * v) * a, 0.04 * u * a]); q.cu = add(q.cu, [0.07 * v * a, 0, 0.05 * u * a]); q.p = add(q.p, [0.014 * v * a, 0.018 * u * a, 0]); q.yc += 0.08 * u * a; if (C.sway) { const k = a * C.sway, g = Math.sin(t * 3.1), h = Math.sin(t * 6.2 + 0.8); q.p = add(q.p, [0.012 * h * k, -0.022 * (1 + h) * k, 0.028 * g * k]); q.cu = add(q.cu, [0.05 * h * k, 0, -0.07 * g * k]); q.yc += 0.10 * g * k; q.L = add(q.L, [0, 0.05 * g * k, 0]); q.R = add(q.R, [0, -0.05 * g * k, 0]); } /* 重心在两脚间来回晃，膝盖跟着起伏 */ }
    /* 倒滑 / 支点在另一头 → 前后镜像 */
    let zf; if (C.pivot) { const live = Math.abs(c.bkN) > 0.05 ? (c.bkN > 0 ? -1 : 1) : 0, au = C.pivot === 'live' ? -1 : C.pivot; if (live && !(C.air && s > 1)) this.peT = live; else if (!this.peT || s < 0.4) this.peT = au * (this.sw0 || 1); if (this.w < 0.05) this.pe = this.peT; this.pe += clamp(this.peT - this.pe, -dt * 5, dt * 5); zf = this.pe * au; if (C.air) zf = lerp(zf, Math.sin(this.sw * Math.PI / 2), smooth(1.0, 1.4, s)); } else zf = Math.sin(this.sw * Math.PI / 2); this.zf = zf; const mk = (1 - zf) / 2; q = mixQ(q, mk > 0 ? mirZ(q) : q, mk);
    /* 左右：贴地动作按实际压的是哪条刃 */
    if (C.side) { const f = sd * C.side; if (f < 1) { q.p = [q.p[0] * f, q.p[1], q.p[2]]; q.pu = [q.pu[0] * f, q.pu[1], q.pu[2]]; q.cu = [q.cu[0] * f, q.cu[1], q.cu[2]]; } } else if (q.sidey > 0) { const f = lerp(1, sd, q.sidey), h = (1 - f) / 2; q.p = [q.p[0] * f - 0.05 * h, q.p[1], q.p[2]]; q.pu = [q.pu[0] * f + 0.25 * h, q.pu[1], q.pu[2]]; q.cu = [q.cu[0] * lerp(1, -0.35, h), q.cu[1], q.cu[2]]; }
    /* 在雪上时跟着质心的侧倾走；com=1 的动作胯始终在质心正下方附近 */
    const gr = (1 - c.wA) * (C.laid ? 0 : 1), cx = Math.max(gr, q.com), lx = clamp(c.L[0], -0.9, 0.9); if (cx > 0) { q.p = [q.p[0] + lx * 0.92 * cx, q.p[1], q.p[2] + (C.pivot || q.uw ? 0 : c.L[2] * 0.8 * cx)]; const t = clamp(lx / Math.max(0.4, c.L[1]), -1.6, 1.6) * 0.55 * cx; q.pu = add(q.pu, [t, 0, 0]); q.cu = add(q.cu, [t * 0.8, 0, 0]); }
    /* 贴地动作：胯往弯里倒多少始终跟着板的立刃角。板还没立起来就不先躺，板还立着就不先站起 */
    if (((C.laid && !C.down) || C.edgy) && !S.air) {
      const h = this.on ? 1 : 0.9, th = c.th * h, sg = th < 0 ? -1 : 1, e = smooth(0.05, 0.45, Math.abs(th)), a0 = Math.atan2(q.p[0], Math.max(q.p[1], 0.05)) * sg, hi = lerp(0.20, Math.abs(th) - 0.02, e), lo = lerp(-0.20, Math.abs(th) - 0.19, e), a1 = clamp(a0, C.edgy ? -9 : lo, hi - (C.edgy ? 0.12 : 0)), d = (a1 - a0) * sg * (1 - c.wA);
      if (Math.abs(d) > 1e-4) { const r = (v, k) => { const co = Math.cos(d * k), si = Math.sin(d * k); return [v[0] * co + v[1] * si, v[1] * co - v[0] * si, v[2]]; }; q.p = r(q.p, 1); q.pu = r(norm(q.pu), 0.85); q.cu = r(norm(q.cu), 0.75); }
    }
    /* 单手倒立：人挂在板和撑点之间，胯、胸排在这条线上，肩正好在手的上方 */
    if (C.hand && this.hand) { const v = c.loc([this.hand.x - S.pos[0], this.hand.y - S.pos[1], this.hand.z - S.pos[2]]), r = Math.hypot(v[0], v[1], v[2]); if (s < 1) this.heel = false; else if (s > 1.18 && s < 1.45 && v[0] < 0) this.heel = true; const a = smooth(1.0, 1.20, s) * smooth(1.78, 1.56, s) * smooth(2.0, 1.6, r) * smooth(0.30, 0.62, v[1] / Math.max(r, 0.1)); if (a > 0) { const d = norm([v[0], Math.max(v[1], 0.9 * Math.hypot(v[0], v[2])), v[2]]) /* 撑点还在身侧时胯不往板面上贴 */, hd = clamp(r - 0.90, 0.40, 0.60); q.p = q.p.map((x, i) => lerp(x, d[i] * hd, a)); q.pu = norm(q.pu).map((x, i) => lerp(x, d[i], a * 0.8)); q.cu = norm(q.cu).map((x, i) => lerp(x, d[i], a * 0.95)); } }
    let pu = norm(q.pu), cu = norm(q.cu); const uw = q.uw * 0.85; if (uw > 0) { const r = slerp([0, 0, 0, 1], qbetween([0, 1, 0], c.wup), uw); pu = qrot(r, pu); cu = qrot(r, cu); }
    const ld = this.lead, yp = q.yp + q.ypd * ld, yc = q.yc + q.yd * ld, qc = qface(cu, dir(yc));
    let o = { p: q.p, pu, cu, yp, yc, hF: qrot(qc, [q.L[0], q.L[1], q.L[2]]), hR: qrot(qc, [-q.R[0], q.R[1], q.R[2]]), k: q.k, hd: [q.hd[0] + q.hl * ld * 0.95, q.hd[1]], m: q.m, c: q.c, w: q.w };
    if (this.x < 1 && this.from) { this.x = Math.min(1, this.x + dt / 0.20); const e = s3(this.x), a = this.from, r = {}; for (const f in o) r[f] = lerpF(a[f], o[f], e); r.pu = norm(r.pu); r.cu = norm(r.cu); o = r; }
    this.pose = o; this.w = s3(this.k) * clamp(o.w, 0, 1); this.act = act; this._hands(dt, S, c, true); return this;
  }
  /* 抓板、撑雪：每只手一条独立的渐入渐出，切换动作时旧的先松开 */
  _hands(dt, S, c, live) {
    const H = this.h, C = this.clip, s = this.s, want = {}; if (live && this.on && C) {
      const ok = !C.air || S.air || C.hand; for (const g of C.grab || []) if (ok && !(C.hand && this.heel) /* 往脚跟侧倒立时身体挡在前手和板边之间，只撑不抓 */ && s > (this.go < 0.65 ? 1.06 : g.a) && s < g.b + 0.04 * this.perf && (S.landIn > (this.go < 0.65 ? 0.13 : 0.20) || !S.air)) { const h = HOLDS[g.id], m = this.swH ??= this.sw0; want['g' + g.id] = { hold: h, mir: m < 0, s: (h.s === 'F') === m > 0 ? 'L' : 'R' }; }
      /* 空中接的第二个抓板：身形不换，只把手放上去；这只手已经抓着时用另一只 */
      { const g2 = S.move?.grab, h2 = g2 && S.air && S.landIn > 0.2 ? HOLDS[CLIPS[clipOf(g2)]?.grab?.[0]?.id] : null; if (h2 && s > 1.02 && s < 1.86) { const m = this.sw0, s2 = (h2.s === 'F') === m > 0 ? 'L' : 'R'; if (!Object.values(want).some((e) => e.s === s2)) want['h' + CLIPS[clipOf(g2)].grab[0].id] = { hold: h2, mir: m < 0, s: s2 }; } }
      for (const [hand, ox, oz, a, b] of C.snow || []) if (s > a && s < b && !S.air && (!C.laid || C.down || Math.abs(c.th) > 0.50)) want['s' + hand] = { snow: [ox, oz], sd: this.sdT, z: this.sw >= 0 ? 1 : -1, s: (hand === 'F') === this.sw >= 0 ? 'L' : 'R' };
      if (C.hand && s > C.hand.a && s < C.hand.b) want.hand = { plant: C.hand, z: this.zf >= 0 ? 1 : -1, s: (C.hand.s === 'F') === this.zf >= 0 ? 'L' : 'R' };
    } if (!Object.keys(want).some((k) => k[0] === 'g')) this.swH = undefined;
    for (const k in want) { if (!H[k]) H[k] = { t: 0 }; if (H[k].t <= 0 || H[k].s === want[k].s) Object.assign(H[k], want[k]); }
    for (const k in H) { const e = H[k], up = want[k] && want[k].s === e.s; if (up) { let busy = 0; for (const j in H) if (j !== k && H[j].s === e.s && H[j].t > busy) busy = H[j].t; if (busy > 0.45 && !want[Object.keys(H).find((j) => H[j].t === busy)]) continue; } e.t = clamp(e.t + (up ? dt / (this.go < 0.65 ? 0.13 : 0.20) : -dt / (this.go < 0.65 ? 0.16 : 0.24)), 0, 1); e.up = up; if (up) e.age = e.t >= 1 ? (e.age || 0) + dt : e.age && e.t > 0.5 ? e.age : 0; if (e.t <= 0 && !up) delete H[k]; }
  }
  /* 给求解器：[{ s, w, ... }] */
  hands() { return Object.values(this.h).filter((e) => e.t > 0).map((e) => ({ ...e, w: s3(e.t) })); }
}
