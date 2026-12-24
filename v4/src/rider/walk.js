/* 步行动作：脱板、拿板、走跑爬、坐着滑、放板、踩上板。纯 JS，和 motion.js 共用骨骼求解。
   所有落脚点、手的支点、雪面上的板都锁在世界里；身体姿态写进 motion.js 的弹簧通道。
   板在不在手里由 grab（手扣住板边没有）和 L（0 在雪面上，1 提在身侧）决定：扣住以后板永远跟着手走。
   局部系：人面朝 -z，x 向右，y 竖直向上。只算左脚在前的站法，另一种由 motion.js 镜像。 */
import { add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, mix, smooth, wrap, qmul, qconj, qrot, qaxis, slerp, qbasis, qface, perp } from './vec.js';

const UP = [0, 1, 0], HW = 0.126, HL = 0.76, SOLE = 0.0285;
const GRIP = [-HW - 0.012, 0.004, 0.05], HELP = [-HW - 0.010, 0.004, -0.27]; // 两只手都扣离人近的板边（脚跟侧，板坐标），右手一直扣着，左手只在离地时帮一把
const VT = 2.4, VM = 0.5; // 板在手里走的快慢上限（米/秒），再慢也不低于正常的一半
const FOOT = { off: { R: 2, L: 1 }, run: { L: [0.42, 0.80], R: [0.54, 0.92] }, on: { L: [0.60, 0.82], R: [0.78, 0.97] } }, TAKE = 0.78, PUT = 0.66, THROW = 0.37;
const slopeAt = (g, x, z, f, d = 0.45) => (g(x + f[0] * d, z + f[2] * d) - g(x - f[0] * d, z - f[2] * d)) / (2 * d);

export class WalkPose {
  constructor(m) { this.m = m; this.reset(); }
  reset() { this.on = false; this.L = 0; this.grab = 0; this.c = 0; this.ph = null; this.B = null; this.feet = { L: null, R: null }; this.hand = null; this.hW = 0; this.bend = this.bendV = 0; this.pit = 0; this.off = null; this.offT = 1; this.phase = 0; this.plantY = 0; this.sit = 0; this.air = 0; this.last = null; this.ex = 1; this.sway = 0; this.lv = 0; this.lean = [0, 0]; this.press = { L: 0, R: 0 }; this.boot = { L: null, R: null }; this.rm = undefined; this.hi = 0; this.g0 = 0; this.pv = [0, 0, 0]; this.clear = 0; this.hold = false; this.fix = null; this.now = this.raw = null; this.e0 = [0, 0, 0]; this.cor = [0, 0, 0]; this.o = [0, 0, 0]; }

  /* 进入步行。刚从滑行切过来时两脚还在板上；倒带、读档直接出现在步行里时，板已经提好、脚踩在地上 */
  _enter(S, fresh) {
    const h = S.hk, m = this.m; this.reset(); this.on = true; this.face = h.face; const f = this._f(h.face); this.L = this.grab = h.board ? 0 : 1;
    for (const s of 'LR') { const fixed = h.ph === 'off' && (h.foot & FOOT.off[s]); if (fixed) this.feet[s] = { kind: 'board', u: 1, yaw: h.face }; else this.feet[s] = this._plant(S, add(S.pos, mul(this._l(f), s === 'L' ? 0.115 : -0.115)), h.face); }
    if (h.board) this.B = { p: h.board.p.slice(), q: h.board.q.slice() }; this.plantY = 0; this.fresh = fresh;
  }
  _f(a) { return [Math.sin(a), 0, -Math.cos(a)]; }
  _l(f) { return cross(UP, f); }
  _g(p) { return this.m.ground(p[0] - this.m.S.pos[0], p[2] - this.m.S.pos[2]); } // 相对 pos 的雪面高度
  /* 脚印有多深：和雪面压痕（src/app/track.js 的 steps）用同一个式子，脚底正好踩在坑底 */
  _sink(p) { const T = this.m.env?.terrain; if (!T?.surface) return 0; const s = T.surface((this.m.goofy ? -1 : 1) * p[0], p[2], this.sf ||= {}); return s.type === 'rock' || s.type === 'wood' ? 0 : Math.min(0.2, 0.012 + (s.groomed ? 0.01 : 0.6 * (s.depth || 0))) * (1 - 0.9 * (s.ice || 0)); }
  _plant(S, p, yaw) { return { kind: 'plant', u: 1, w: 0, p: [p[0], 0, p[2]], yaw, lift: 0, pitch: 0, sink: this._sink(p), t: 0 }; }

  step(dt, S) {
    const h = S.hk; if (!this.on || !this.feet.L) this._enter(S, true);
    if (h.ph !== this.ph) { if (this.ph && this.L > 0.02) this._mark(); this.ph = h.ph; this.c = 0; } else this.c += dt; this.offT = Math.min(1, this.offT + dt / 0.2);
    this.face = h.face; const f = this.f = this._f(h.face), l = this.l = this._l(f), v = this.v = Math.max(0, h.speed), vel = [S.vel[0], 0, S.vel[2]];
    if (h.board) this.B = { p: h.board.p.slice(), q: h.board.q.slice() };
    /* 边走边收尾：还没提到身侧的板跟着人一起走、一起转 */
    if (h.ph === 'walk' && this.B && this.L < 1 && this.pp) { const k = 1 - (this.tight || 0), q = qaxis(UP, -wrap(h.face - this.pf) * k), r = qrot(q, sub(this.B.p, this.pp)); this.B = { p: add(mix(this.pp, S.pos, k), r), q: qmul(q, this.B.q) }; /* 边起边走：板跟着身体转；窄沟里板顺着沟，不跟 */ } this.pp = S.pos.slice(); this.pf = h.face;
    /* 板：先扣住再离地；放下以后才松手 */
    const both = this.feet.L.kind !== 'board' && this.feet.R.kind !== 'board';
    if (h.ph === 'on') {
      if (h.run) { this.L = Math.max(0, this.L - dt / THROW); if (this.L < 0.62) this.grab = Math.max(0, this.grab - dt / 0.08); }
      else { this.L = Math.max(0, this.L - dt / PUT * (this.pace ?? 1)); if (this.L <= 0) this.grab = Math.max(0, this.grab - dt / 0.28); }
    } else { if (both || this.c > 0.14 || h.ph === 'walk') this.grab = Math.min(1, this.grab + dt / 0.22); if (this.hold && both) this.L = Math.min(1, this.L + dt / TAKE * (this.pace ?? 1)); }
    /* 解开固定器时手去碰一下 */
    for (const [s, a, b] of [['R', 0.0, 0.16], ['L', 0.13, 0.31]]) { const on = h.ph === 'off' && this.feet[s].kind === 'board' && this.c >= a && this.c < b; this.press[s] = clamp(this.press[s] + (on ? dt / 0.20 : -dt / 0.20), 0, 1); }
    /* 弯腰、蹲下的程度 */
    const low = h.ph === 'on' ? (h.run ? 0.28 * smooth(0, 0.5, h.u) : this.L > 0 ? 1 - smooth(0.70, 1, this.L) : lerp(0.35, 1, this.grab)) : this.L < 1 && this.B ? 1 - smooth(0, 0.5, this.L) : 0; const gy = this.B ? add(this.B.p, qrot(this.B.q, GRIP))[1] - S.pos[1] - this.plantY : 0; this.deep = clamp((0.44 - gy) / 0.42, 0.25, 1.1); /* 板边越高蹲得越浅 */ { const wb = 12, e = low * this.deep - this.bend; this.bendV += (e * wb * wb - 2 * wb * this.bendV) * dt; this.bend += this.bendV * dt; } // 起身、弯腰都有惯性
    this.sit += clamp((h.gait === 'slide' ? 1 : 0) - this.sit, -dt * 3.2, dt * 3.6); this.air += clamp((h.air ? 1 : 0) - this.air, -dt * 9, dt * 6);
    const g = (x, z) => this.m.ground(x, z); this.slope = slopeAt(g, 0, 0, f); this.cross = slopeAt(g, 0, 0, l);
    this._feet(dt, S, h, f, l, v, vel); this._hand(dt, S, h, f, l);
    /* 加速、转弯时身体跟着倾 */
    const a = mul(sub(vel, this.pv), 1 / Math.max(dt, 1e-4)); this.pv = vel; const k = 1 - Math.exp(-dt * 7), dy = this.f0 ? wrap(h.face - this.f0) / Math.max(dt, 1e-4) : 0; this.f0 = h.face; this.lean = [this.lean[0] + (clamp(dot(a, f) * 0.022, -0.12, 0.14) - this.lean[0]) * k, this.lean[1] + (clamp(dy * v * 0.018, -0.13, 0.13) - this.lean[1]) * k]; this.sway += (clamp(dy * 0.035, -0.16, 0.16) - this.sway) * k; this.lv += (v - this.lv) * (1 - Math.exp(-dt * 8));
  }
  _mark() { if (this.last) { this.off = { p: this.raw ? this.raw.p : this.last.p, q: this.last.q }; this.offT = 0; } } // 半路改主意：从板现在的位置接着动

  /* ---------- 脚 ---------- */
  _feet(dt, S, h, f, l, v, vel) {
    const F = this.feet, up = clamp(this.slope, -1.2, 2), deep = clamp(F.L.sink || 0, 0, 0.2), ph0 = this.phase, dph = Number.isFinite(h.phase) ? wrap((h.phase - ph0) * 2 * Math.PI) / (2 * Math.PI) : 0; this.phase = Number.isFinite(h.phase) ? h.phase : (ph0 + dt * v / 1.3) % 1; this.dph = dph;
    const sf = this.sf_ = h.ph === 'on' && this.sf_ ? this.sf_ : lerp(0.38, 0.58, smooth(1.5, 3, v)), stride = v > 0.05 && dph > 1e-6 ? v * dt / dph : 0.6, tc = v > 0.05 ? stride / v : 1, go = v > 0.22 ? norm(vel) : f;
    for (const s of 'LR') {
      const o = F[s], k = s === 'L' ? 1 : -1, other = F[s === 'L' ? 'R' : 'L']; o.t = (o.t || 0) + dt;
      /* 上板：前脚先踩进去，再收后脚 */
      if (h.ph === 'on') { const [a, b] = FOOT[h.run ? 'run' : 'on'][s]; if (o.kind !== 'board' && !o.in && h.u >= a) this._swing(o, 'board', b - a); if (o.in) { o.u = clamp((h.u - a) / (b - a), 0, 1); if (o.u >= 1) { o.kind = 'board'; o.in = false; } continue; } }
      else if (o.in) { this._swing(o, 'ground', 0); o.in = false; }
      if (o.kind === 'board') { if (h.foot & FOOT.off[s] || h.ph === 'on') continue; this._swing(o, 'ground', 0.21); }
      if (h.air || (h.ph === 'on' && h.run && o.kind !== 'board' && !o.in && (o.kind !== 'plant' || Math.hypot(S.pos[0] - o.p[0], S.pos[2] - o.p[2]) > 0.42))) { if (o.kind !== 'free') { o.a = this._ankleW(s); o.kind = 'free'; o.k = 0; } o.k = Math.min(1, o.k + dt / 0.22); continue; }
      if (o.kind === 'free') { const q = this._ankleW(s); this.feet[s] = { ...this._plant(S, q.sole, h.face + k * 0.12), a: { ...q, g: q.sole[1] - S.pos[1] }, u: 0, T: 0.09, kind: 'swing', to: 'ground', tg: [q.sole[0], 0, q.sole[2]], fix: true, h: 0 }; continue; }
      if (h.gait === 'slide') { if (o.kind !== 'slide') { o.a = this._ankleW(s); o.kind = 'slide'; o.k = 0; } o.k = Math.min(1, o.k + dt / 0.3); o.yaw = h.face + k * 0.16; o.p = add(S.pos, add(mul(f, 0.60 + 0.05 * k), mul(l, k * 0.15))); o.sink = 0.03; o.pitch = 0.5; continue; }
      if (o.kind === 'slide') { this._swing(o, 'ground', 0.26); }
      /* 下一个落脚点 */
      const yaw = h.face + k * (0.12 + 0.18 * smooth(0.5, 1, Math.abs(this.cross))), still = v < 0.22, wide = 0.105 + 0.03 * smooth(1, 0, v) + 0.03 * smooth(0.3, 0.9, Math.abs(up)); let tg;
      if (h.ph === 'off' && this.B) { const r = sub(S.pos, this.B.p), far = clamp(-(r[0] * f[0] + r[2] * f[2]) / Math.max(0.05, smooth(0.15, 0.75, h.u)), 0.2, 0.52); tg = add(add(this.B.p, mul(f, -far)), mul(l, k * 0.125)); } // 退到板后面站好
      else if (still) tg = add(S.pos, mul(l, k * 0.115)); else { const Tst = (1 - sf) * tc, left = o.kind === 'swing' ? Math.max(0, (1 - o.u)) * sf * tc : sf * tc; tg = add(add(S.pos, mul(vel, left)), add(mul(go, v * Tst * 0.5 - 0.02 + 0.05 * smooth(0.3, 1, up)), mul(l, k * wide))); }
      if (o.kind === 'swing') {
        if (h.ph === 'on') o.gait = false; const q = (this.phase - (s === 'L' ? 0 : 0.5) + 1) % 1, was = o.u; if (o.gait && !still && (q < sf || was > 0.4)) o.u = Math.max(o.u, Math.min(q < sf ? q / sf : 1, o.u + 2.2 * dt / (sf * tc))); /* 起脚晚了就快一点追上，不跳过去 */ else o.u = Math.min(1, o.u + dt / (o.T || 0.3));
        if (h.ph === 'on' && was > 0.05) o.fix = true; if (!o.fix) { o.tg = tg; o.yaw1 = yaw; if (o.u > 0.8 && was > 0.05) o.fix = true; }
        { const fw = this._f(o.yaw1 ?? o.yaw), g = this._g([o.tg[0] + fw[0] * 0.09, 0, o.tg[2] + fw[2] * 0.09]) + S.pos[1]; if (was <= 0 || o.gw === undefined || o.to !== 'ground') o.gw = g; o.gw += clamp(g - o.gw, -3 * dt, 3 * dt); o.dy = o.gw - g; } /* 落脚点刚好在坎边上换来换去时，高低慢慢过渡 */
        if (o.u >= 1) { const n = this._plant(S, o.tg, o.yaw1 ?? o.yaw); n.s0 = 0; F[s] = n; }
        continue;
      }
      /* 踩着的脚：到了该抬的相位、离身体太远或者朝向差太多才抬 */
      if (h.ph === 'on' && !h.run) continue; const q = (this.phase - (s === 'L' ? 0 : 0.5) + 1) % 1, e = Math.hypot(tg[0] - o.p[0], tg[2] - o.p[2]), dy = Math.abs(wrap(yaw - o.yaw)), ok = other.kind !== 'swing';
      if (!still) { if (q < sf * 0.6 && o.t > 0.10 && (ok || v > 1.6)) { this._swing(o, 'ground', 0.36); o.gait = true; o.u = Math.min(0.08, q / sf); } else if (Math.hypot(S.pos[0] - o.p[0], S.pos[2] - o.p[2]) > 0.62 && ok) { this._swing(o, 'ground', 0.26); } }
      else if (ok && o.t > 0.06 && (e > 0.07 || dy > 0.42)) this._swing(o, 'ground', 0.30);
    }
    const lv = (o) => (o.kind === 'plant' ? this._g(o.p) - o.sink * 0.9 : o.kind === 'swing' && o.to === 'ground' && o.tg ? lerp(o.a.g, this._g(o.tg), smooth(0.2, 1, o.u)) : o.kind === 'board' || o.to === 'board' ? this.B.p[1] - S.pos[1] : null), a = lv(F.L), b = lv(F.R);
    const lo = a === null ? b ?? 0 : b === null ? a : Math.min(a, b), hi = a === null ? lo : b === null ? lo : Math.max(a, b), y = clamp(lo + Math.min(0.10, 0.3 * (hi - lo)), -0.75, 0.75); this.plantY = lerp(this.plantY, h.air ? 0 : y, 1 - Math.exp(-dt * 11));
  }
  _swing(o, to, T) { const s = o === this.feet.L ? 'L' : 'R'; o.a = this._ankleW(s); o.a.g = o.a.sole[1] - this.m.S.pos[1]; o.kind = 'swing'; o.to = to; o.T = T; o.u = 0; o.fix = false; o.gw = undefined; o.dy = 0; o.gait = false; o.h = 0; o.in = to === 'board'; if (!o.tg) o.tg = o.a.sole.slice(); o.t = 0; }
  _ankleW(s) { const r = this.ankle(s, true), P = this.m.S.pos, fo = this.m.footO[s], H = this.m.H[this.m.I['foot' + s]]; return { p: add(r.p, P), r: r.p, rel: this.m.S.hk.run || this.m.S.hk.air, q: r.q, sole: add(add(r.p, P), qrot(r.q, sub(fo, H))) }; }
  /* 起脚的位置（相对 pos）：地面上起的脚锁在世界里，腾空、跳上板时跟着身体走 */
  _from(o) { return o.a.rel ? o.a.r : sub(o.a.p, this.m.S.pos); }
  /* 踩在雪面上：脚掌贴着坡；很陡时踢出脚窝，前掌吃进雪里，脚跟悬着 */
  _ground(s, p, yaw, sink, pitch, lift) {
    const m = this.m, S = m.S, fo = m.footO[s], qf = s === 'L' ? m.qFoot : m.qFootR, f = [Math.sin(yaw), 0, -Math.cos(yaw)], x = p[0] - S.pos[0], z = p[2] - S.pos[2], n = m._nAt(x, z), sl = -(n[0] * f[0] + n[2] * f[2]) / Math.max(0.2, n[1]), keep = sl > 0 ? lerp(1, 0.42, smooth(0.6, 1.2, sl)) : lerp(1, 0.75, smooth(0.6, 1.2, -sl)), up = norm([n[0] * keep, n[1], n[2] * keep]);
    let q = qface(up, f); q = qmul(qmul(q, qaxis([1, 0, 0], -(pitch || 0))), qconj(qf)); const b = 0.09, y = m.ground(x + f[0] * b, z + f[2] * b) - b * sl * keep; return { q, p: add([x, y + SOLE - sink + (lift || 0), z], qrot(q, sub(m.H[m.I['foot' + s]], fo))) };
  }
  _board(s) { const m = this.m, B = this.B, a = m.anchor[s]; return { q: qmul(B.q, a.q), p: add(sub(B.p, m.S.pos), add(qrot(B.q, a.o), qrot(qmul(B.q, a.q), sub(m.H[m.I['foot' + s]], m.footO[s])))) }; }
  /* 脚踝目标，相对 pos */
  ankle(s) {
    const o = this.feet[s], S = this.m.S, k = s === 'L' ? 1 : -1;
    if (o.kind === 'board') return this._board(s);
    if (o.kind === 'plant') return this._ground(s, o.p, o.yaw, o.sink * smooth(-0.02, 0.09, o.t), 0, 0);
    if (o.kind === 'free') { const H = this.m.S.hk, tuck = Math.sin(Math.PI * clamp(H.air ? H.airT / 0.55 : H.u / 0.9, 0, 1)), p = add(add(S.pos, mul(this.f, k > 0 ? 0.20 : -0.10)), mul(this.l, k * 0.12)), g = this._g(p), y = Math.max(g, -0.02) + 0.05 + 0.17 * tuck, qf = s === 'L' ? this.m.qFoot : this.m.qFootR, q = qmul(qmul(qface(UP, this._f(this.face + k * 0.12)), qaxis([1, 0, 0], 0.30 * tuck)), qconj(qf)), t = { q, p: add([p[0] - S.pos[0], y + SOLE, p[2] - S.pos[2]], qrot(q, sub(this.m.H[this.m.I['foot' + s]], this.m.footO[s]))) }, w = smooth(0, 1, o.k); return { p: mix(this._from(o), t.p, w), q: slerp(o.a.q, t.q, w) }; }
    if (o.kind === 'slide') { const t = this._ground(s, o.p, o.yaw, o.sink, 0.35, 0.02), w = smooth(0, 1, o.k); return { p: mix(this._from(o), t.p, w), q: slerp(o.a.q, t.q, w) }; }
    const u = o.u, e = smooth(0, 1, u), a = this._from(o), v = this.v, run = smooth(1.6, 3, v);
    if (o.to === 'board') { const t = this._board(s); return { p: mad(mix(a, t.p, e), UP, 0.13 * Math.sin(Math.PI * Math.pow(u, 0.8))), q: slerp(o.a.q, t.q, smooth(0.1, 0.85, u)) }; }
    /* 摆腿：蹬离时脚跟先起，落地时脚跟先着；路上有坎就抬得更高 */
    const w = o.gait ? clamp(v, 0, 1) * (1 - 0.7 * smooth(0.35, 0.9, this.slope)) : 0, pit = w * (-(0.75 + 0.35 * run) * Math.sin(Math.PI * clamp(u * 1.5 + 0.12, 0, 1)) * smooth(0.75, 0.3, u) + (0.30 - 0.14 * run) * smooth(0.55, 0.85, u) * smooth(1.0, 0.9, u)), t = this._ground(s, o.tg, o.yaw1 ?? o.yaw, 0, 0, 0), sink = this._sink(o.tg); t.p[1] += (o.dy || 0) * smooth(1, 0.8, u);
    let need = 0; const y0 = o.a.sole[1] - S.pos[1], y1 = this._g(o.tg); for (const c of [0.25, 0.4, 0.55, 0.7, 0.85]) { const x = lerp(o.a.sole[0], o.tg[0], c), z = lerp(o.a.sole[2], o.tg[2], c), gy = this._g([x, 0, z]) + 0.03; need = Math.max(need, (gy - lerp(y0, y1, c)) / Math.sin(Math.PI * Math.pow(c, 0.85))); }
    o.h = Math.max(o.h, Math.min(0.62, Math.max(need, 0) + 0.06 + 0.9 * sink + 0.09 * run * w)); const p = mad(mix(a, t.p, e), UP, o.h * Math.sin(Math.PI * Math.pow(u, 0.85))), q = slerp(o.a.q, t.q, smooth(0, 0.8, u)), fwd = this._f(o.yaw1 ?? o.yaw), ax = cross(UP, fwd); return { p: mad(p, fwd, -0.10 * run * w * Math.sin(Math.PI * u) * smooth(0.8, 0.2, u)), q: qmul(qaxis(ax, -pit), q) };
  }

  /* ---------- 左手撑雪：爬陡坡时轮流往上扒，坐着滑时在身后拖着 ---------- */
  _hand(dt, S, h, f, l) {
    const climb = h.gait === 'climb' || (h.ph === 'walk' && !h.air && this.slope > 0.95), slide = h.gait === 'slide', want = (climb || slide) && this.L > 0.9 ? 1 : 0; this.hW = clamp(this.hW + (want ? dt / 0.25 : -dt / 0.2), 0, 1); if (this.hW <= 0) { this.hand = null; return; }
    const sl = Math.max(0.6, this.slope), d = slide ? -0.20 : clamp(1.18 / sl, 0.30, 0.62), t = add(S.pos, add(mul(f, d), mul(l, slide ? 0.42 : 0.24))), H = this.hand; if (!H) { this.hand = { p: t, a: t, u: 1 }; return; } if (slide) { H.p = t; H.u = 1; return; }
    if (H.u >= 1) { if (want && Math.hypot(H.p[0] - t[0], H.p[2] - t[2]) > 0.20) { H.a = H.p; H.u = 0; } } else { H.u = Math.min(1, H.u + dt / 0.24); H.p = mix(H.a, add(t, mul(f, 0.12)), smooth(0, 1, H.u)); }
  }

  /* ---------- 身体 ---------- */
  pose(L0) { // L0 = 局部系里 com 相对 pos 的位置；返回各通道的目标
    const h = this.m.S.hk, v = this.lv, t = this.m.t, f = this.f, F = this.feet, jog = smooth(1.7, 2.8, v), wk = smooth(0.1, 0.9, v), up = this.slope, b = this.bend, sit = smooth(0, 1, this.sit), air = this.air, cl = smooth(0.75, 1.15, up) * (h.ph === 'walk' ? 1 : 0), rel = (s) => { const p = this.ankle(s).p; return dot(p, f); }, d = clamp((rel('L') - rel('R')) / 0.75, -1, 1), mid = this.phase - this.sf_ / 2, c2 = Math.cos(4 * Math.PI * mid);
    const bob = wk * (lerp(0.016, -0.030, jog) * c2), side = wk * (1 - 0.8 * this.m.fpv) * lerp(0.028, 0.012, jog) * Math.sin(2 * Math.PI * (this.phase + 0.5 - this.sf_ / 2 + 0.25)) * -1, br = Math.sin(t * (1.5 + 0.5 * v)), land = h.land || 0;
    let y = this.plantY + 0.94 + 0.03 * smooth(0.5, 0, v) * (1 - b) - 0.035 * wk - 0.055 * jog - 0.05 * smooth(0.2, 0.8, Math.abs(up)) + bob - 0.37 * b - 0.17 * land, z = 0.21 * b + 0.05 - 0.03 * jog - 0.05 * cl + 0.17 * smooth(0.9, 1.9, up), lean = 0.05 + 0.040 * v + this.lean[0] + 0.25 * smooth(0.1, 0.7, up) - 0.05 * smooth(0.2, 0.8, -up) + 0.10 * cl + 0.96 * b + 0.32 * land, x = side;
    if (sit > 0) { const js = sit * clamp(v / 5, 0, 1), j1 = Math.sin(t * 9.1) + 0.6 * Math.sin(t * 14.7 + 1), j2 = Math.sin(t * 7.3 + 2); const g = this.m.ground(-f[0] * 0.14, -f[2] * 0.14); y = lerp(y, g + 0.19, sit) + 0.012 * js * j1; z = lerp(z, 0.14, sit); lean = lerp(lean, -0.16, sit) + 0.03 * js * j2; }
    if (air > 0) { const rise = clamp((h.vy || 0) / 2.7, -1, 1); /* 往上伸展，往下收腹屈膝等着落地 */ y = lerp(y, 0.90 + 0.05 * rise, air); lean = lerp(lean, 0.22 - 0.12 * rise, air); }
    const tip = (a, s) => norm([s, 1, -Math.tan(clamp(a, -0.6, 1.35))]), roll = -this.lean[1] + 0.02 * side / 0.028, yP = Math.PI / 2 - 0.17 * d * wk, yC = Math.PI / 2 + (0.18 + 0.08 * jog) * d * wk, sw = -d * wk; // sw > 0：左手在前
    const o = { pel: [x, y, z], pUp: tip(lean * (0.55 + 0.1 * b), roll * 0.6), cUp: tip(lean, roll), yP, yC };
    o.hF = mix([-0.25, -0.485 + 0.012 * br, -0.05 - 0.17 * sw], [-0.235, -0.30 + 0.05 * sw, -0.17 - 0.20 * sw], jog); if (air > 0) o.hF = mix(o.hF, [-0.48, -0.20 + 0.16 * clamp(-(h.vy || 0) / 2.7, -1, 1), -0.20], air); if (h.ph !== 'walk') o.hF = mix(o.hF, [-0.34, -0.36, -0.22], smooth(0, 0.4, b) * 0.8);
    if (this.m.fpv > 0.001 && h.ph === 'walk') o.hF = mix(o.hF, [-0.20, -0.17 + 0.03 * sw, -0.42 - 0.08 * sw], this.m.fpv * (1 - this.m.fpD) * wk * (0.25 + 0.45 * jog));
    o.hR = mix([0.30, -0.46, -0.06], [0.32, -0.32, -0.26], Math.max(b, h.ph === 'on' ? 0.7 : 0)); o.pF = norm([-0.45, -0.55, 0.65]); o.pR = norm([0.62, -0.35, 0.62]); o.curlF = 0.42 + 0.1 * jog; o.curlR = 0.55; o.kneeF = 0.10 + 0.22 * b + 0.25 * sit + 0.15 * cl; o.kneeR = 0.10 + 0.22 * b + 0.25 * sit + 0.15 * cl; o.head = -0.20 * b * (1 - this.m.fpv) - 0.05 * cl; return o;
  }

  /* ---------- 板 ---------- */
  _make(s, p, back, fing) { const L = this.m.L[s], f = norm(perp(fing, back)), q = qmul(qbasis(norm(cross(back, f)), back, f), L.qH); return { q, p: sub(p, qrot(q, L.palm)) }; }
  /* 提在身侧：手扣着上沿，板垂在胯外侧，板底朝腿、固定器朝外，板头朝前。前后要是会戳到雪，就把板头抬起来或压下去，再不够就提高 */
  _tuck(pel) {
    const m = this.m, f = this.f, r = mul(this.l, -1), ph = this.phase * 2 * Math.PI, wk = smooth(0.1, 0.9, this.lv), sit = this.sit, yaw = 0.05 + this.sway + (0.03 + 0.02 * smooth(1.7, 3, this.lv)) * (1 - 0.7 * this.m.fpv) * wk * Math.sin(ph - 0.5), fy = norm(add(mul(f, Math.cos(yaw)), mul(r, Math.sin(yaw)))), rr = norm(cross(fy, UP)), steep = smooth(0.5, 1.1, Math.abs(this.slope)), g0 = add(pel, add(mul(r, 0.262 + 0.04 * steep + 0.07 * sit + 0.035 * smooth(0.04, 0.14, this.feet.L?.sink || 0)), add(mul(UP, lerp(-0.045 + 0.10 * steep, 0.24, sit) + (this.hi || 0)), mul(f, 0.03 + 0.02 * wk * Math.sin(ph) + 0.10 * steep - 0.32 * smooth(0.9, 1.8, this.slope)))));
    const at = (a) => { const F = norm(add(mul(fy, Math.cos(a)), mul(UP, Math.sin(a)))), U = cross(rr, F), q = qbasis(mul(U, -1), rr, mul(F, -1)); return { q, p: sub(g0, qrot(q, GRIP)) }; }, gap = (o) => { let g = 9; for (const e of [-HL, -0.5, 0, 0.5, HL]) for (const w of [-HW, HW]) { const p = add(o.p, qrot(o.q, [w, 0, e])); g = Math.min(g, p[1] - m.ground(p[0], p[2])); } return g; };
    if (this.pitN !== m.dtN) { this.pitN = m.dtN; const n0 = clamp(Math.atan(slopeAt((x, z) => m.ground(x, z), pel[0], pel[2], f, 0.6)) * 0.8 + 0.06, -0.8, 0.95); let best = n0, bg = gap(at(n0)); if (bg < 0.08) for (let i = 1; i <= 24; i++) { const a = n0 + (i & 1 ? 1 : -1) * ((i + 1) >> 1) * 0.1; if (Math.abs(a) > 1.55) continue; const g = gap(at(a)); if (g >= 0.08) { best = a; bg = g; break; } if (g > bg + 0.02) { bg = g; best = a; } } const k = 1 - Math.exp(-m.dtF * 9); this.pit += clamp((best - this.pit) * k, -m.dtF * 4, m.dtF * 4); if (this.fresh) { this.pit = best; this.fresh = false; } this.hi = (this.hi || 0) + (clamp(0.05 - gap(at(this.pit)), 0, 0.4) - (this.hi || 0)) * k; }
    const a1 = this.pit + wk * (0.02 + 0.025 * smooth(1.7, 3, this.lv)) * Math.cos(2 * ph + 0.7), o = at(a1); /* 转到身侧的过程：先抬头再转身，窄沟里板竖着转，不扫到沟壁 */ o.turn = (p0, e, n) => { const st = smooth(0.75, 1.1, Math.abs(a1)), av = lerp(p0, a1, smooth(0, 0.55, e)); let w1 = Math.atan2(dot(n, rr), dot(n, fy)); if (this.w1 !== undefined) w1 = this.w1 + wrap(w1 - this.w1); else if (w1 > 2.1) w1 -= 2 * Math.PI; this.w1 = w1; /* 转的方向选定就不换 */ const w = w1 * (1 - smooth(lerp(0.12, 0.45, st), 1, e)), y = add(mul(fy, Math.cos(w)), mul(rr, Math.sin(w))), as = lerp(Math.atan(0.95 * clamp(slopeAt((x, z) => m.ground(x, z), pel[0] + f[0] * 0.2, pel[2] + f[2] * 0.2, y), -1.3, 1.3)), a1, smooth(0.5, 1, e)) * smooth(0, 0.15, e) + p0 * (1 - smooth(0, 0.15, e)), a = lerp(as, av, st), F = norm(add(mul(y, Math.cos(a)), mul(UP, Math.sin(a)))), R = norm(cross(y, UP)); return qbasis(mul(cross(R, F), -1), R, mul(F, -1)); }; return o;
  }
  /* 板从雪面到身侧走的路。返回相对 pos 的姿态 */
  path(pel) {
    const S = this.m.S, C = this._tuck(pel), B = this.B && { p: sub(this.B.p, S.pos), q: this.B.q }, L = this.L; let r = C; if (L >= 1 || L <= 0) this.w1 = undefined;
    if (B && L < 1) { // 手带着走：近侧板边先提起来，板自然垂在手下面，再从身前转到身侧。坡朝上时板前面顶着雪，先提高再翻
      const e = smooth(0, 1, L), u = 1 - e, l = norm(perp(qrot(B.q, [0, 0, -1]), UP), this.l), f = cross(l, UP), a = 1.35, room = this._room(pel, f), cr = clamp(slopeAt((x, z) => this.m.ground(x, z), pel[0] + f[0] * room, pel[2] + f[2] * room, l), -1.3, 1.3), Z = norm(add(mul(l, -1), mul(UP, -0.95 * cr))), X = norm(perp(add(mul(f, Math.cos(a)), mul(UP, -Math.sin(a))), Z)), Mq = qbasis(X, cross(Z, X), Z), up = smooth(0.1, 0.45, qrot(B.q, [1, 0, 0])[1]), e2 = clamp((e - 0.34 - 0.16 * up) / (0.66 - 0.16 * up), 0, 1), g0 = add(B.p, qrot(B.q, GRIP)), g3 = add(C.p, qrot(C.q, GRIP)), m1 = add(pel, add(mul(f, room), mul(l, -0.12))), g2 = [m1[0], Math.max(pel[1] - 0.02, this.m.ground(m1[0], m1[2]) + 0.34 + 0.12 * smooth(0.4, 1, Math.abs(this.slope) + Math.abs(cr))), m1[2]], g1 = add(g0, add(mul(UP, 0.18 + 0.30 * up), mul(f, 0.24)));
      const g = add(add(mul(g0, u * u * u), mul(g1, 3 * u * u * e)), add(mul(g2, 3 * u * e * e), mul(g3, e * e * e))), q = slerp(slerp(B.q, Mq, smooth(0.20 * up, 0.42 + 0.18 * up, e)), C.turn(Math.atan(0.95 * cr), e2, l), smooth(0, 0.4, e2)); r = { q, p: sub(g, qrot(q, GRIP)) }; if (S.hk.run) { const s = 1 - L, x = lerp(s * s, s, 0.35), y = 0.12 * s + 0.88 * s * s, d = sub(B.p, C.p); r = { p: add(C.p, [d[0] * x, d[1] * y, d[2] * x]), q: slerp(C.q, B.q, smooth(0.05, 0.95, s)) }; } /* 跑着上板：手先往前送一段再松开，松手以后越落越快，中途不停 */ }
    if (this.offT < 1 && this.off) { const w = 1 - smooth(0, 1, this.offT); this.off.d ||= { p: sub(this.off.p, r.p), q: qmul(this.off.q, qconj(r.q)) }; r = { p: mad(r.p, this.off.d.p, w), q: qmul(slerp([0, 0, 0, 1], this.off.d.q, w), r.q) }; }
    return r;
  }
  /* 身前能把板提起来的空当有多远：窄沟里往前半米就是坑壁 */
  _room(pel, f) { let d = 0.56; for (const x of [0.56, 0.44, 0.33, 0.24, 0.16]) { d = x; if (this.m.ground(pel[0] + f[0] * (x + 0.05), pel[2] + f[2] * (x + 0.05)) < pel[1] - 0.12) break; } this.rm = this.rm === undefined ? d : this.rm + clamp(d - this.rm, -this.m.dtF * 2, this.m.dtF * 2); return this.rm; }
  /* 路上的板不能碰到身体、不能插进雪里，也不能离开手够得着的范围：三样一起迭代，得到一个平滑的偏移 */
  _fit(r, Qc, pel) {
    const m = this.m, L = this.L, H = m.H, I = m.I, k = smooth(0, m.S.hk.ph === 'on' ? 0.6 : 0.23, L), hg = (d) => Math.min(m.ground(pel[0] + d[0] * 0.75, pel[2] + d[2] * 0.75), m.ground(pel[0] - d[0] * 0.75, pel[2] - d[2] * 0.75)), tight = this.tight = L < 1 && m.S.hk.ph === 'walk' ? this.tight || 0 : smooth(0.1, 0.35, Math.max(hg(this.l), hg(this.f))); /* 捡板途中身子会转，窄不窄按走开以前量的算 */ if (L <= 0) { this.fix = [0, 0, 0]; return r; }
    let d = [0, 0, 0]; const W = m.wp, sh = add(add(pel, qrot(Qc, sub(H[I.chest], H[I.hips]))), qrot(Qc, sub(H[I.upperarmR], H[I.chest]))), mx = (m.L.R.a1 + m.L.R.a2) * 0.93, qi = qconj(r.q), CAP = [['hips', 'chest', 0.17], ['chest', 'neck1', 0.13], ['head', 'head', 0.14], ['thighL', 'shinL', 0.09], ['thighR', 'shinR', 0.09], ['shinL', 'footL', 0.07], ['shinR', 'footR', 0.07], ['upperarmR', 'forearmR', 0.045]];
    const tilt = qrot(r.q, UP)[1] < 0.6; // 板立起来以后，身体总在板底这一侧
    for (let it = 0; it < 6; it++) {
      { const g = add(add(r.p, d), qrot(r.q, GRIP)), e = sub(g, sh), l = len(e); if (l > mx) d = mad(d, e, (mx - l) / l); }
      for (const [a, b, rad] of CAP) for (let i = 0; i <= 4; i++) { const p = qrot(qi, sub(mix(W[I[a]], W[I[b]], i / 4), add(r.p, d))), c = [clamp(p[0], -HW, HW), clamp(p[1], -0.008, 0.008), clamp(p[2], -HL, HL)], e = sub(p, c), l = len(e); if (l < rad) { const in_ = Math.abs(p[0]) < HW && Math.abs(p[2]) < HL; if (in_ && tilt) { d = mad(d, qrot(r.q, UP), (rad + p[1]) * 0.8); continue; } const n = l > 1e-4 ? mul(e, 1 / l) : [0, p[1] < 0 ? -1 : 1, 0]; d = mad(d, qrot(r.q, n), -(rad - l) * 0.8); } }
      { let g = 9; for (const e of [-HL, -0.5, 0, 0.5, HL]) for (const w of [-HW, HW]) { const p = add(add(r.p, d), qrot(r.q, [w, 0, e])); g = Math.min(g, p[1] - m.ground(p[0], p[2])); } if (g < 0.02) d = mad(d, UP, Math.min(0.5, 0.02 - g)); }
    }
    const F = this.fix ||= [0, 0, 0]; if (this.fitN !== m.dtN) { this.fitN = m.dtN; const e = sub(d, F); /* 放板时慢慢让开；两边都是壁的沟里要跟得紧 */ this.fix = mad(F, e, Math.min(1 - Math.exp(-m.dtF * 60), (m.S.hk.ph === 'on' ? 1.5 + 30 * tight : 8 + 30 * tight) * m.dtF / Math.max(len(e), 1e-6))); } return { q: r.q, p: mad(r.p, this.fix, k) };
  }
  goals(fr, Qc, pel) {
    const o = { L: null, R: null }, m = this.m, B = this.now = this._fit(this.raw = this.path(pel), Qc, pel), sm = (x) => x * x * (3 - 2 * x), at = (l) => add(B.p, qrot(B.q, l)), dir = (l) => qrot(B.q, l), f = this.f, l = this.l;
    for (const s of 'LR') if (this.press[s] > 0) { if (this.feet[s].kind === 'board' || !this.boot[s]) this.boot[s] = { p: add(fr[s].p, m.S.pos), q: fr[s].q }; const p = { p: sub(this.boot[s].p, m.S.pos), q: this.boot[s].q }, k = s === 'L' ? -1 : 1, g = this._make(s, add(p.p, qrot(p.q, [k * 0.06, 0.03, 0.06])), norm(qrot(p.q, [k * 0.5, 0.75, 0.3])), qrot(p.q, [-k * 0.4, -0.6, 0.2])); o[s] = { w: sm(this.press[s]), reach: true, rw: smooth(0.1, 0.7, this.bend), ...g, curl: 0.5, pole: norm(add(mul(l, -k * 0.8), mul(f, -0.4))) }; }
    const put = (s, n) => { const e = o[s]; if (!e) { o[s] = n; return; } const t = n.w, W = e.w + (1 - e.w) * t, a = t / Math.max(W, 1e-6); o[s] = { ...n, w: W, p: mix(e.p, n.p, a), q: slerp(e.q, n.q, a), curl: lerp(e.curl, n.curl, a), pole: norm(mix(e.pole, n.pole, a)), reach: e.reach || n.reach, rw: ((e.reach ? e.rw ?? 1 : 0) * e.w * (1 - t) + (n.reach ? n.rw ?? 1 : 0) * t) / Math.max(W, 1e-6), soft: n.soft }; };
    if (this.grab > 0) { const g = this._make('R', add(at(GRIP), this.cor), norm(dir([-0.45, 0.9, 0])), dir([1, -0.45 * (1 - smooth(0, 0.4, this.L)), 0])), w = sm(this.grab); put('R', { w, reach: this.L < 0.7, rw: 1 - smooth(0.4, 0.7, this.L), ...g, curl: 0.62, pole: norm(add(mul(l, -0.75), add(mul(f, -0.65), mul(UP, -0.1)))) }); }
    { const w = this.B && !m.S.hk.run ? sm(this.grab) * (1 - smooth(0.42, 0.68, this.L)) : 0; if (w > 0.001) { const g = this._make('L', at(HELP), norm(dir([-0.45, 0.9, 0])), dir([1, 0.1, 0])); put('L', { w, soft: 1, reach: false, ...g, curl: 0.55, pole: norm(add(mul(l, 0.85), mul(f, -0.4))) }); } }
    if (this.hW > 0 && this.hand) { const H = this.hand, p = sub(H.p, m.S.pos), y = this._g(H.p), n = m._nAt(p[0], p[2]), s = this.sit > 0.5, g = this._make('L', [p[0], y + 0.03 + 0.12 * Math.sin(Math.PI * H.u) * (H.u < 1 ? 1 : 0), p[2]], n, norm(perp(s ? add(mul(f, -0.4), l) : add(mul(f, 1), mul(UP, 0.6)), n))); put('L', { w: sm(this.hW), soft: 1, reach: !s, rw: 0.6, ...g, curl: 0.18, pole: norm(add(mul(l, 0.8), mul(UP, -0.6))) }); }
    return o;
  }
  /* 手臂解完以后：扣住的时候板跟着真实的掌心走 */
  carry() {
    const m = this.m, r = this.now; let p = r.p; const h = m.I.handR, palm = add(m.wp[h], qrot(m.wq[h], m.L.R.palm)), d = sub(palm, add(p, qrot(r.q, GRIP)));
    this.cor = this.grab > 0.3 ? mad(this.cor, d, -(1 - Math.exp(-m.dtF * 22))) : mul(this.cor, Math.exp(-m.dtF * 20)); { const l = len(this.cor); if (l > 0.16) this.cor = mul(this.cor, 0.16 / l); } // 手腕转不到位时掌心会偏，按量到的偏差补回来
    if (!this.hold && this.grab >= 1 && (len(d) < 0.011 || this.L > 0.5 || (this.late = (this.late || 0) + m.dtF) > 0.3)) { this.hold = true; this.late = 0; this.e0 = this.L > 0.5 ? [0, 0, 0] : d; }
    const down = m.S.hk.ph === 'on'; if (this.grab < 1 || (down && this.L < 0.3 && len(d) > 0.018)) this.hold = false; // 放到最后几厘米，手跟不上就松开，让板自己落平
    this.o = this.hold ? (down ? mul(d, smooth(0, 0.25, this.L)) : mad(d, this.e0, -(1 - smooth(0, 0.15, this.L)))) : this.L > 0 ? mul(this.o, Math.exp(-m.dtF * 14)) : [0, 0, 0]; p = add(p, this.o);
    { /* 板要是快了就把这一段放慢，多出来的路匀着走 */ const v = this.last && m.dtF > 0 ? len(sub(p, this.last.p)) / m.dtF : 0, k = this.pace ?? 1, t = this.L > 0 && this.L < 1 && v > 0.1 ? clamp(k * VT / v, lerp(VM, 1, this.tight || 0), 1) : 1; this.pace = k + (t - k) * (1 - Math.exp(-m.dtF * (t < k ? 40 : 10))); }
    this.last = { p, q: r.q }; m.board.p = p; m.board.q = r.q; m.board.carried = smooth(0, 1, this.L);
  }
  /* 离开步行（上缆车）：板从手里过渡到缆车上的挂法 */
  leave(mode) { this.on = false; this.ex = mode === 'lift' && this.L > 0.5 && this.last ? 0 : 1; this.xp = this.last; }
  after(dt) { if (this.ex >= 1) return; this.ex = Math.min(1, this.ex + dt / 0.7); const w = smooth(0, 1, this.ex), b = this.m.board; b.p = mix(this.xp.p, b.p, w); b.q = slerp(this.xp.q, b.q, w); }
}
