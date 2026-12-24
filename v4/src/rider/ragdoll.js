/* 摔倒：14 个质点的布娃娃（Verlet + 距离约束）。脚踝锁在板上，全身质心跟着物理给的 state.com，
   躯干用有限的力跟着物理的刚体转动，所以会滞后、甩动；四肢靠惯性甩开，只有本能动作（伸手撑、护头、停下来撑坐）带力。
   每个部位碰到雪面都会记一次撞击（位置、冲量、部位），见 src/rider/README.md「身体着雪」。
   局部约定：up 髋→肩，lf 人的左手边（前脚一侧），fw 面朝（脚尖一侧）。 */
import { add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, mix, smooth, qrot, qconj, qface, qbasis, perp, slerp } from './vec.js';
const FREE = ['hipL', 'hipR', 'sp', 'shL', 'shR', 'head', 'elL', 'elR', 'haL', 'haR', 'knL', 'knR'], PT = [...FREE, 'anL', 'anR'];
const R = { hipL: 0.125, hipR: 0.125, sp: 0.11, shL: 0.115, shR: 0.115, head: 0.135, elL: 0.055, elR: 0.055, haL: 0.045, haR: 0.045, knL: 0.075, knR: 0.075, anL: 0.05, anR: 0.05 };
const M = { hipL: 9, hipR: 9, sp: 10, shL: 9.5, shR: 9.5, head: 6, elL: 2.4, elR: 2.4, haL: 1.5, haR: 1.5, knL: 6, knR: 6, anL: 3, anR: 3 }, MT = Object.values(M).reduce((a, b) => a + b, 0), IM = Object.fromEntries(PT.map((k) => [k, k.startsWith('an') ? 0 : 6 / M[k]]));
/* 撞雪时有多少身体的重量跟着压上去，kg；同时用来分部位 */
const LOAD = { hipL: 20, hipR: 20, sp: 16, shL: 16, shR: 16, head: 7, elL: 4, elR: 4, haL: 3.5, haR: 3.5, knL: 9, knR: 9 };
export const PARTS = { hipL: 'hip', hipR: 'hip', sp: 'back', shL: 'shoulder', shR: 'shoulder', head: 'head', elL: 'elbow', elR: 'elbow', haL: 'hand', haR: 'hand', knL: 'knee', knR: 'knee' };
const VMAX = 11 /* 肢体相对质心的速度上限 m/s */, H = 1 / 120, LR = [['L', 1], ['R', -1]];

export class Ragdoll {
  constructor(m) {
    const { I, H: P } = m, b = (n) => P[I[n]]; this.on = false; this.hits = []; this.touch = {};
    this.b = { hipL: b('thighL'), hipR: b('thighR'), sp: [0, 1.185, 0.0], shL: b('upperarmL'), shR: b('upperarmR'), head: [0, 1.70, 0.05], elL: b('forearmL'), elR: b('forearmR'), haL: b('handL'), haR: b('handR'), knL: b('shinL'), knR: b('shinR'), anL: b('footL'), anR: b('footR') };
    const B = this.b, L = (i, j) => len(sub(B[i], B[j])), c = (i, j, lo = 1, hi = 1, k = 1) => [i, j, L(i, j) * lo, L(i, j) * hi, k]; this.C = [c('hipL', 'hipR'), c('shL', 'shR', 0.96, 1.03), ['knL', 'knR', 0.24, 0.72, 0.4], ['elL', 'elR', 0.30, 2, 0.3], ['haL', 'haR', 0.14, 2, 0.4]];
    for (const [s, o] of [['L', 'R'], ['R', 'L']]) this.C.push(c('hip' + s, 'sp'), c('sh' + s, 'sp', 0.98, 1.02), c('hip' + s, 'sh' + s, 0.78, 1.04), c('hip' + s, 'sh' + o, 0.80, 1.03), c('sh' + s, 'el' + s), c('el' + s, 'ha' + s), c('hip' + s, 'kn' + s), c('kn' + s, 'an' + s), c('hip' + s, 'an' + s, 0.42, 0.985), c('sh' + s, 'ha' + s, 0.42, 0.985), c('head', 'sh' + s, 0.90, 1.06), c('head', 'sp', 0.80, 1.06), c('kn' + s, 'sh' + s, 0.42, 1.5, 0.6));
    this.trunk = L('hipL', 'shL'); this.arm = L('shL', 'elL') + L('elL', 'haL'); this.hw = L('hipL', 'hipR') / 2; this.sw = L('shL', 'shR') / 2; this.leg = L('hipL', 'knL') + L('knL', 'anL');
  }

  /* 摔法：front 前刃卡、往脸的方向拍；back 后刃卡、往后仰；over 顺着板头翻；tree 撞障碍；land 落地腿软；slow 低速坐倒 */
  static kind(S, sp, n) { const k = S.crash?.kind; if (k === 'tree' || k === 'rock' && S.crash?.why !== 'scrape') return sp > 2.5 ? 'tree' : 'slow'; if (sp < 5) return 'slow'; if (k === 'land') return 'land'; const v = norm(perp(S.vel, n)), a = dot(v, norm(perp(qrot(S.q, [1, 0, 0]), n))), b = Number.isFinite(S.heading) ? dot(v, norm(perp([Math.cos(S.heading), 0, Math.sin(S.heading)], n))) : a, f = Math.abs(a) > Math.abs(b) ? a : b; /* 看得见的板可能还没转到位，两个朝向取明确的那个 */ return f > 0.45 ? 'front' : f < -0.45 ? 'back' : 'over'; }

  start(m, S) {
    this.on = true; this.t = 0; this.acc = 0; this.dl = this.up_ = 0; this.p = {}; this.q = {}; this.touch = {}; this.air = {}; this.hitT = 9; this.soft = 0; this.drag = 0; const w = m.wp, I = m.I, src = { hipL: 'thighL', hipR: 'thighR', shL: 'upperarmL', shR: 'upperarmR', elL: 'forearmL', elR: 'forearmR', haL: 'handL', haR: 'handR', knL: 'shinL', knR: 'shinR', anL: 'footL', anR: 'footR' }, base = m.lastPos || S.pos, pre = m.vel || S.vel;
    const sp = this.sp0 = Math.max(num(S.crash?.speed), len(S.vel), len(pre)); this.kind = Ragdoll.kind(S, sp, m.nrm); this.dv = sub(S.vel, pre); this.seed = (S.crash?.side || 1) * (1 + (sp * 7.3) % 1);
    /* 被障碍挡住的是躯干，头和手脚还带着原来的速度往前去，所以会绕着障碍折过去 */
    const keep = this.kind === 'tree' ? { head: 0.55, haL: 0.75, haR: 0.75, elL: 0.45, elR: 0.45, shL: 0.18, shR: 0.18 } : {};
    for (const n of PT) { const l = n === 'head' ? add(w[I.head], qrot(m.wq[I.head], sub(this.b.head, m.H[I.head]))) : n === 'sp' ? add(w[I.spine3], qrot(m.wq[I.spine3], sub(this.b.sp, m.H[I.spine3]))) : w[I[src[n]]]; this.p[n] = add(base, l); let v = add(S.vel, cross(S.om, sub(this.p[n], S.com))); if (keep[n]) v = mad(v, this.dv, -keep[n]); this.q[n] = mad(this.p[n], v, -H); this.air[n] = 1; }
    this.l = { pos: base, com: m.lcom && len(sub(m.lcom, S.com)) < 2 ? sub(S.com, mul(S.vel, 1 / 60)) : S.com, q: S.q }; this.side = Math.sign(dot(S.om, norm(perp(S.vel, m.nrm)))) || 1; this.trees = null;
  }

  step(dt, S, m) {
    this.acc += dt; const n = Math.min(12, Math.floor(this.acc / H)); this.acc -= n * H; if (n <= 0) return; if (this.t < 0.1 && ['front', 'back', 'over'].includes(this.kind)) this.kind = Ragdoll.kind(S, this.sp0, m.nrm); const l = this.l, T = m.env?.terrain, mir = m.goofy ? -1 : 1;
    if (T?.collidersNear) this.trees = (T.collidersNear(S.com[0] * mir, S.com[2], 2.2) || []).filter((o) => o.r > 0.05); else this.trees = null;
    for (let i = 0; i < n; i++) { const u = (i + 1) / n; this._sub(m, S, mix(l.pos, S.pos, u), mix(l.com, S.com, u), slerp(l.q, S.q, u), mir); } this.l = { pos: S.pos, com: S.com, q: S.q };
  }

  _sub(m, S, pos, com, Q, mir) {
    const p = this.p, q = this.q, K = this.kind, N = m.nrm; this.t += H; const t = this.t, sp = S.speed, om = len(S.om);
    /* —— 惯性、重力 —— */
    const an0 = { anL: p.anL, anR: p.anR }; for (const k of FREE) { let v = mul(sub(p[k], q[k]), 0.9975); { const c = mul(S.vel, H), r = sub(v, c), l = len(r), mx = VMAX * H; if (l > mx) v = mad(c, r, mx / l); } q[k] = p[k]; p[k] = add(add(p[k], v), [0, -9.81 * H * H, 0]); }
    for (const [s] of LR) { const k = 'an' + s, a = m.anchor[s]; q[k] = an0[k]; p[k] = add(pos, add(qrot(Q, a.o), qrot(m._mulq(Q, a.q), sub(m.H[m.I['foot' + s]], m.footO[s])))); }
    /* —— 参考系 —— */
    const hm = mul(add(p.hipL, p.hipR), 0.5), sm = mul(add(p.shL, p.shR), 0.5), up = norm(sub(sm, hm)), lf = norm(perp(sub(p.shL, p.shR), up)), fw = cross(lf, up), ax = norm(sub(com, pos), qrot(Q, [0, 1, 0])), toe = norm(perp(qrot(Q, [1, 0, 0]), ax)), lead = cross(ax, toe), vd = norm(perp(S.vel, N), toe);
    const gy = {}; for (const k of FREE) gy[k] = m.ground(p[k][0] - S.pos[0], p[k][2] - S.pos[2]) + S.pos[1]; const hgt = (k) => (p[k][1] - gy[k]) * N[1], hs = (hgt('shL') + hgt('shR')) / 2, vy = dot(mul(sub(sm, this.sm0 || sm), 1 / H), N); this.sm0 = sm; this.vy = lerp(this.vy ?? vy, vy, 0.15);
    const body = Math.min(hgt('shL'), hgt('shR'), hgt('sp'), hgt('head') - 0.03, hgt('hipL'), hgt('hipR')); if (body < 0.17) this.hitT = Math.min(this.hitT + H, this.hitT > 5 ? 0 : 9); else if (this.hitT < 5) this.hitT += H;
    const landed = this.hitT < 5 ? this.hitT : -1, first = smooth(0, 0.08, t), limp = landed >= 0 ? smooth(0, 0.05, landed) * smooth(0.75, 0.25, landed) : 0, calm = smooth(4.2, 1.2, sp) * smooth(0.45, 0.9, t), slow = K === 'slow' ? 1 : 0, rest = Math.max(calm, slow * smooth(0.1, 0.4, t)), roll = smooth(2.5, 6.5, om) * (1 - rest), slide = smooth(0.15, 0.5, landed) * smooth(1.5, 4, sp) * (1 - 0.6 * roll) * (1 - rest);
    this.phase = { landed, limp, rest, roll, slide };

    /* —— 躯干：跟着刚体转，但力有限；每种摔法折腰的方向不同 —— */
    let flex = 0.25, side = 0, wT = 0.035;
    if (K === 'front') { flex = lerp(0.35, -0.12, smooth(0.05, 0.22, t)); if (landed >= 0) flex = lerp(-0.12, 0.45, smooth(0.05, 0.35, landed)); }
    else if (K === 'back') { flex = lerp(0.75, 0.15, smooth(0.10, 0.28, t)); if (landed >= 0) flex = lerp(0.10, 0.65, smooth(0.08, 0.40, landed)); }
    else if (K === 'over') { side = 0.45 * smooth(0, 0.2, t) * (landed < 0 ? 1 : smooth(0.4, 0.1, landed)); flex = 0.15 + 0.35 * roll; }
    else if (K === 'land') { flex = lerp(0.6, 1.05, smooth(0, 0.2, t)) * (landed < 0 ? 1 : lerp(1, 0.45, smooth(0.2, 0.7, landed))); }
    else if (K === 'tree') { flex = 0.35; wT *= smooth(0.10, 0.45, t); }
    wT *= first * (1 - 0.65 * limp) * (1 - 0.8 * rest); const vs = Math.sign(dot(vd, lead)) || 1; let tr = norm(add(add(mul(ax, Math.cos(flex) * Math.cos(side)), mul(toe, Math.sin(flex))), mul(lead, vs * Math.sin(side))));
    const pushTrunk = (dir, w) => { const e = sub(mul(dir, this.trunk), sub(mul(add(p.shL, p.shR), 0.5), mul(add(p.hipL, p.hipR), 0.5))); for (const s of 'LR') { p['sh' + s] = mad(p['sh' + s], e, w * 0.55); p['hip' + s] = mad(p['hip' + s], e, -w * 0.45); } }, turn = (a, b, d, w, r) => { const c = mul(add(p[a], p[b]), 0.5); p[a] = mad(p[a], sub(mad(c, d, r), p[a]), w); p[b] = mad(p[b], sub(mad(c, d, -r), p[b]), w); };
    if (wT > 0) { pushTrunk(tr, wT); const l2 = norm(perp(lead, up)); turn('shL', 'shR', l2, wT * 0.7, this.sw); turn('hipL', 'hipR', norm(perp(lead, up)), wT, this.hw); }
    /* 停下来：在板的上坡一侧撑着半坐起来 */
    if (rest > 0) {
      const off = perp(sub(com, pos), N), aw = len(off) > 0.12 ? norm(off) : norm(perp(mul(toe, -1), N)), front = dot(aw, toe) > 0.3, sit = smooth(2.2, 0.5, sp), u1 = norm(add(mul(aw, lerp(0.8, front ? 0.62 : 0.34, sit)), mul(N, lerp(0.55, front ? 0.75 : 0.95, sit)))), k = 0.030 * rest; pushTrunk(u1, k); const z = norm(perp(lead, u1)); turn('shL', 'shR', z, k * 0.7, this.sw); turn('hipL', 'hipR', norm(perp(lead, aw)), k, this.hw);
      for (const s of FREE) q[s] = mad(q[s], sub(p[s], q[s]), 0.03 * rest);
    }

    /* —— 头：惯性甩动，脖子只有一点力；往前摔时抬头，往后摔时来不及收下巴 —— */
    { const hp = K === 'front' && landed < 0 ? -0.06 : K === 'back' ? (landed < 0 ? -0.03 : 0.05) : 0.05 + 0.08 * roll, t_ = add(sm, add(mul(up, 0.265), mul(fw, hp + 0.02 * rest))); p.head = mad(p.head, sub(t_, p.head), K === 'tree' && t < 0.25 ? 0.03 : lerp(0.055, 0.10, Math.max(rest, slide))); }

    /* —— 手臂 —— */
    const falling = smooth(-0.3, -1.6, this.vy) * smooth(0.10, 0.25, hs) * smooth(1.25, 0.8, hs);
    for (const [s, k] of LR) {
      const sh = p['sh' + s], Lm = this.arm, ph = t * (7.5 + 1.3 * k) + this.seed * k, isLead = k * vs > 0; let d, r, w; // 目标方向（躯干坐标系）、伸直程度、力度
      if (K === 'front') { d = [0.72, 0.42, k * 0.42]; r = 0.93; w = 0.040; }                       // 往前扑：两手伸出去
      else if (K === 'back') { d = [-0.45, 0.25, k * 0.95]; r = 0.95; w = 0.034; }                  // 往后仰：两臂向外向后甩开
      else if (K === 'over') { d = isLead ? [0.35, 0.75, k * 0.75] : [0.15, 0.35, k * 1.0]; r = 0.95; w = 0.034; }
      else if (K === 'tree') { d = [0.55, 0.05, k * 0.8]; r = 0.8; w = 0.012 * smooth(0.15, 0.4, t); }
      else if (K === 'land') { const c = landed < 0 ? 1 : 0; d = [0.55 + 0.35 * c * Math.sin(ph * 1.5), 0.15 + 0.6 * c * Math.cos(ph * 1.5), k * 0.75]; r = 0.90; w = 0.036; } // 腿软下去那一下两手乱划找平衡
      else { d = [-0.45, -0.75, k * 0.5]; r = 0.92; w = 0.03; }
      if (roll > 0) { d = mix(d, [0.25 + 0.25 * Math.sin(ph), 0.45 + 0.35 * Math.cos(ph * 0.8), k * (0.85 + 0.15 * Math.sin(ph * 1.3))], roll * smooth(0.25, 0.5, t)); }          // 翻滚：手脚被甩开，不抱成一团
      let dir = norm(add(add(mul(fw, d[0]), mul(up, d[1])), mul(lf, d[2]))), wg = w * first * (1 - 0.75 * limp); let tg = mad(sh, dir, Lm * r);
      if (slide > 0) { const e = norm(add(add(mul(vd, -0.75), mul(lf, k * 0.65)), mul(up, isLead ? 0.45 : 0.1))); let x = mad(sh, e, Lm * 0.90); x = mad(x, N, (0.05 - (x[1] - m.ground(x[0] - S.pos[0], x[2] - S.pos[2]) - S.pos[1]) * N[1]) * 0.8); tg = mix(tg, x, slide * 0.85); wg = lerp(wg, 0.016, slide); }  // 贴着雪滑：手臂拖在后面、摊开
      if (falling > 0 && K !== 'back') { const e = norm(add(add(mul(vd, 0.55), mul(fw, 0.5)), mul(lf, k * 0.5))); let x = mad(sh, e, 0.36); x = mad(x, N, (0.03 - (x[1] - m.ground(x[0] - S.pos[0], x[2] - S.pos[2]) - S.pos[1]) * N[1])); const f = falling * (1 - rest) * (roll > 0.8 ? 0.5 : 1); tg = mix(tg, x, f); wg = Math.max(wg, 0.045 * f * first); }  // 快着地：本能伸手撑
      if (rest > 0) { const o = dot(perp(sub(com, pos), N), toe) > 0.08 ? add(mul(add(p.shL, p.shR), 0.5), add(mul(lf, k * 0.24), mul(toe, 0.16))) : add(mul(add(p.hipL, p.hipR), 0.5), add(mul(lf, k * (0.36 + 0.03 * k)), mul(fw, slow ? -0.26 : -0.14 + 0.10 * k))), g = m.ground(o[0] - S.pos[0], o[2] - S.pos[2]) + S.pos[1]; tg = mix(tg, [o[0], g + 0.045, o[2]], rest); wg = lerp(wg, 0.045, rest); }
      const h = 'ha' + s, e = 'el' + s; p[h] = mad(p[h], sub(tg, p[h]), wg); const ed = add(mul(add(sh, p[h]), 0.5), add(mul(fw, -0.07), add(mul(lf, k * 0.09), mul(up, -0.06)))); p[e] = mad(p[e], sub(ed, p[e]), 0.02 + 0.02 * rest);
      /* 膝：朝脚尖方向弯，两膝分开一点；翻滚时一前一后错开 */
      const kn = 'kn' + s, hp = 'hip' + s, an = 'an' + s, fk = norm(perp(add(mul(toe, 0.9), mul(fw, 0.4)), norm(sub(p[an], p[hp]))), toe), sep = 0.05 + 0.05 * roll * Math.sin(ph * 0.7), kt = add(mul(add(p[hp], p[an]), 0.5), add(mul(fk, 0.21), mul(lead, k * sep))); p[kn] = mad(p[kn], sub(kt, p[kn]), 0.04 * (1 - 0.4 * limp));
    }

    /* —— 约束 —— */
    const legN = len(sub(com, pos)), dl = clamp(0.80 - legN, 0, 0.20) * smooth(0, 0.12, t) * (1 - rest) * (1 - 0.35 * slow); // 物理里腿缩得很短；看得见的人把腿蹬开一点，重心往离板的方向多让出至多 20 cm
    this.dl = lerp(this.dl ?? 0, dl, 0.08); { const off = perp(sub(com, pos), N), kn = rest * smooth(0.0, 0.25, dot(off, toe)), h = m.ground(com[0] - S.pos[0], com[2] - S.pos[2]) + S.pos[1]; this.up_ = lerp(this.up_ ?? 0, Math.max(0, (0.46 - (com[1] - h) * N[1])) * kn, 0.10); } // 面朝坡：跪着撑住，不是脸埋进雪里
    const cm = () => { let c = [0, 0, 0]; for (const k of PT) c = mad(c, p[k], M[k] / MT); return c; }, goal2 = mad(mad(com, ax, this.dl), N, this.up_);
    for (let it = 0; it < 8; it++) {
      if (it === 7) for (const k of FREE) { const c = mul(S.vel, H), r = sub(sub(p[k], q[k]), c), l = len(r), mx = VMAX * H; if (l > mx) p[k] = add(q[k], mad(c, r, mx / l)); } // 约束一小步里最多挪这么远，剩下的下一步再补：否则两胯会瞬间对调
      if (it < 6) { const e = mul(sub(goal2, cm()), it ? 0.25 : 0.45); for (const k of FREE) p[k] = add(p[k], e); }
      this._limits(toe, lead, Q, pos);
      for (const [a, b, lo, hi, k] of this.C) { const d = sub(p[b], p[a]), l = len(d) || 1e-6, g = l < lo ? lo : l > hi ? hi : l; if (g === l) continue; const wa = IM[a], wb = IM[b], ws = wa + wb, e = (l - g) / l * k / ws; p[a] = mad(p[a], d, e * wa); p[b] = mad(p[b], d, -e * wb); }
      if (this.trees) for (const o of this.trees) for (const k of FREE) { if (p[k][1] > (o.top ?? 99) + 0.1) continue; const x = p[k][0] - o.x * mir, z = p[k][2] - o.z, d = Math.hypot(x, z), r = o.r + R[k] * 0.85; if (d < r && d > 1e-4) { const f = (r - d) / d; p[k] = [p[k][0] + x * f, p[k][1], p[k][2] + z * f]; if (it === 7) q[k] = mix(q[k], sub(p[k], mul(perp(sub(p[k], q[k]), [x / d, 0, z / d]), 0.9)), 0.8); } }
      const last = it === 7; for (const k of FREE) { const pen = R[k] * 0.92 - (p[k][1] - gy[k]) * N[1]; if (pen <= 0) { if (last) { this.air[k] += H; if (pen < -0.03) delete this.touch[k]; } continue; }
        const v0 = last ? mul(sub(p[k], q[k]), 1 / H) : null; p[k] = mad(p[k], N, pen); if (!last) continue;
        const vin = Math.max(0, -dot(v0, N), this.vin?.[k] || 0), vt = perp(v0, N), f = Math.exp(-H * (3.2 + 14 * Math.min(0.1, pen))), rel = sub(vt, perp(S.vel, N)); q[k] = sub(p[k], mul(add(add(perp(S.vel, N), mul(rel, f)), mul(N, Math.min(0.9, vin * 0.22))), H));
        const P = [p[k][0] * mir, p[k][1] - R[k] * 0.92 * N[1], p[k][2]], c = this.touch[k] ||= { part: PARTS[k], side: k.endsWith('L') ? (mir > 0 ? 'L' : 'R') : k.endsWith('R') ? (mir > 0 ? 'R' : 'L') : '', r: R[k] }; Object.assign(c, { x: P[0], y: P[1], z: P[2], vx: vt[0] * mir, vy: vt[1], vz: vt[2] });
        if (this.air[k] > 0.07 && vin > 0.8) this.hits.push({ ...c, impulse: LOAD[k] * vin, speed: vin, t }); this.air[k] = 0; }
    }
    const vin = this.vin = {}; for (const k of FREE) vin[k] = -dot(mul(sub(p[k], q[k]), 1 / H), N);
  }

  /* 关节活动范围：膝不反折，腰不拧过头、不向后对折，脖子不超限，手不背到身后去，头肩不穿进板里 */
  _limits(toe, lead, Q, pos) {
    const p = this.p, hm = mul(add(p.hipL, p.hipR), 0.5), sm = mul(add(p.shL, p.shR), 0.5), up = norm(sub(sm, hm)), lh = norm(perp(sub(p.hipL, p.hipR), up)), ls = norm(perp(sub(p.shL, p.shR), up)), fw = cross(lh, up), tw = (a, b, ref, w, r) => { if (w <= 0) return; const c = mul(add(p[a], p[b]), 0.5); p[a] = mad(p[a], sub(mad(c, ref, r), p[a]), w); p[b] = mad(p[b], sub(mad(c, ref, -r), p[b]), w); };
    tw('shL', 'shR', lh, 0.25 * smooth(0.80, 0.45, dot(ls, lh)), this.sw); const af = norm(perp(sub(p.anL, p.anR), up), lh); tw('hipL', 'hipR', af, 0.25 * smooth(0.82, 0.45, dot(lh, af)), this.hw);
    const la = norm(sub(hm, mul(add(p.anL, p.anR), 0.5))), tf = norm(perp(toe, la)), bk = dot(up, tf); if (bk < -0.35) { const e = Math.min(0.05, (-0.35 - bk) * 0.2); for (const s of 'LR') { p['sh' + s] = mad(p['sh' + s], tf, e); p['hip' + s] = mad(p['hip' + s], tf, -e * 0.5); } }
    { const d = sub(p.sp, mul(add(hm, sm), 0.5)), f = dot(d, fw), x = f > 0.05 ? 0.05 - f : f < -0.16 ? -0.16 - f : 0, l = dot(d, lh), y = l > 0.08 ? 0.08 - l : l < -0.08 ? -0.08 - l : 0; if (x || y) p.sp = add(p.sp, add(mul(fw, x * 0.5), mul(lh, y * 0.5))); }
    { const d = sub(p.head, sm), n = norm(d), c = dot(n, up); if (c < 0.70) p.head = mad(p.head, sub(mad(sm, norm(mix(n, up, 0.5)), len(d)), p.head), 0.35); }
    for (const [s, k] of LR) {
      const a = p['hip' + s], b = p['an' + s], n = norm(sub(b, a)), f = norm(perp(toe, n), toe), kn = 'kn' + s, d = dot(perp(sub(p[kn], a), n), f); if (d < 0.03) p[kn] = mad(p[kn], f, (0.03 - d) * 0.7);
      for (const j of ['ha', 'el']) { const h = j + s, r = sub(p[h], p['sh' + s]), b_ = dot(r, fw), lim = j === 'ha' ? -0.34 : -0.20; if (b_ < lim) p[h] = mad(p[h], fw, (lim - b_) * 0.4); const o = dot(r, lh) * k; if (o < -0.24) p[h] = mad(p[h], lh, k * (-0.24 - o) * 0.4); // 躯干里面不放手
        const v = sub(p[h], hm), y = dot(v, up); if (y > -0.12 && y < this.trunk) { const c = mad(v, up, -y), l = Math.max(1e-4, len(c)), r_ = 0.19; if (l < r_) p[h] = mad(p[h], c, (r_ - l) / l * 0.6); } }
    }
    for (const [k, y0] of [['head', 0.42], ['shL', 0.30], ['shR', 0.30], ['haL', 0.05], ['haR', 0.05], ['elL', 0.06], ['elR', 0.06]]) { const l = qrot(qconj(Q), sub(p[k], pos)), w = smooth(0.40, 0.20, Math.abs(l[0])) * smooth(1.0, 0.78, Math.abs(l[2])) * smooth(-0.15, 0.0, l[1]), e = (y0 - l[1]) * w; if (e > 0) p[k] = mad(p[k], qrot(Q, [0, 1, 0]), Math.min(e * 0.3, 0.03)); }
  }

  pose(m) { // 质点 -> 胯、胸、头朝向和手脚目标（相对 state.pos）
    const S = m.S, P = {}, k_ = this.acc / H; for (const k of PT) P[k] = sub(mad(this.p[k], sub(this.p[k], this.q[k]), k.startsWith('an') ? 0 : k_), S.pos); const hm = mul(add(P.hipL, P.hipR), 0.5), sm = mul(add(P.shL, P.shR), 0.5), I = m.I, X = m.H;
    const fr = (l, u) => { const x = norm(perp(l, u)); return qbasis(x, u, cross(x, u)); }, up = norm(sub(sm, hm)), u1 = norm(mix(norm(sub(P.sp, hm)), up, 0.25)), u2 = norm(mix(norm(sub(sm, P.sp)), up, 0.25)), Qp = fr(sub(P.hipL, P.hipR), u1), Qc = fr(sub(P.shL, P.shR), u2);
    const hu = norm(sub(P.head, sm)), Qh = slerp(Qc, qface(hu, norm(perp(qrot(Qc, [0, 0, 1]), hu))), 0.85), pel = sub(hm, qrot(Qp, sub(mul(add(this.b.hipL, this.b.hipR), 0.5), X[I.hips])));
    const pole = (a, b, c) => { const d = sub(c, a), n = norm(d); return norm(perp(sub(b, a), n), norm(perp([0, -1, 0], n))); }; return { pel, Qp, Qc, Qh, hL: P.haL, hR: P.haR, eL: pole(P.shL, P.elL, P.haL), eR: pole(P.shR, P.elR, P.haR), kL: pole(P.hipL, P.knL, P.anL), kR: pole(P.hipR, P.knR, P.anR) };
  }
}
const num = (v) => (Number.isFinite(v) ? v : 0);
