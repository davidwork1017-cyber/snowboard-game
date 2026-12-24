/* 活动：旗门计时、大跳、自由式、穿林、跳崖。每种活动一个小状态机：armed（在起点等出发）→ run → done。
   定义来自 terrain.activities：{ id, kind, name, start{x,z}, finish?, checkpoints[], par?, time?, radius? } */
import { MOVE } from './styles.data.js';
const hyp = Math.hypot, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const RULES = {
  startR: 12, // 起点范围 m
  missPenalty: 3, // 漏一个旗门加几秒
  freestyle: 90, bigairJumps: 3, bigairDist: 4, /* 大跳：每米几分，再乘落地质量 */ away: 260, lost: 25, lostD: 70, // 自由式时长 s；大跳取前几跳；离开场地多远算放弃 m；旗门：离下一道门 lostD 米以外、又这么多秒没过门，算不玩了
  link: { carve: 0.35, angle: 0.42, pts: 70, slack: 1, step: 0.1, max: 2 }, // 连弯：刻过去的比例、拐够的角度、每弧度几分、中间允许搓几下、每接一个加多少倍、封顶
  butter: { window: 3.5, step: 0.25, max: 3 }, // 平花：几秒内接上、每接一个加多少倍、封顶
  miss: { gold: 0.2, silver: 0.3 }, // 旗门：漏门不超过几成才给金牌、银牌（向下取整，至少一道）。金牌定一成的话，熟练玩家在绕山线拿金的趟数从 14 掉到 4（30 趟）
  near: { d: 0.9, v: 6, pts: 25 }, // 擦着树过：净距、最低速度、得分
  cliffWait: 5, // 跳崖：第一次落差后再等几秒，取最大的一跳，崖前小颠一下不算完
  pipe: { step: 0.25, max: 3, time: 100 }, // 半管：连着落稳一个，下一个多算几成、封顶几倍；最长多少秒
};

/* p→q 是否穿过门；返回 null 没过线，否则 {f 过线时刻比例, off 偏离门中心的横向距离} */
export function cross(p, q, g) {
  const a = (p.x - g.x) * g.tx + (p.z - g.z) * g.tz, b = (q.x - g.x) * g.tx + (q.z - g.z) * g.tz; if (!(a < 0 && b >= 0)) return null; const f = a / (a - b), x = p.x + (q.x - p.x) * f, z = p.z + (q.z - p.z) * f; return { f, off: (x - g.x) * -g.tz + (z - g.z) * g.tx };
}
/* 补全缺省的门方向：指向下一个点 */
function gates(def) {
  const c = (def.checkpoints || []).map((g) => ({ half: 4, ...g })), fin = def.finish ? [{ ...def.finish, half: def.finish.half || 14, finish: true }] : [], all = c.concat(fin);
  return all.map((g, i) => { if (Number.isFinite(g.tx) && Number.isFinite(g.tz)) return g; const a = i ? all[i - 1] : def.start, b = all[i + 1] || g, l = hyp(b.x - a.x, b.z - a.z) || 1; return { ...g, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l }; });
}

export const TIMED = new Set(['freestyle', 'link', 'butter']);
/* 这个动作算不算：翻、转、抓 */
export const counts = (only, t) => { if (!only) return true; const a = t.id && MOVE[t.id] && MOVE[t.id].air; if (a) return only === 'flip' ? !!a.flip || a.tilt > 60 : only === 'spin' ? a.half > 0 : a.grab > 0; return only === 'flip' ? (t.flips || 0) !== 0 : only === 'spin' ? (t.half || 0) !== 0 : (t.grab || 0) > 0; };

export class Run {
  constructor(def, st) {
    this.def = def; this.kind = def.kind; this.phase = 'armed'; this.t = 0; this.score = 0; this.valid = true; this.gates = def.kind === 'gates' || def.kind === 'trees' ? gates(def) : (def.checkpoints || []); this.i = 0; this.missed = 0; this.penalty = 0; this.jumps = []; this.seen = {}; this.crashes = 0; this.last = { ...st.pos }; this.best = 0; this.splits = []; this.chain = 0; this.top = 0; this.bad = 0; this.cT = 0; this.fin = def.kind === 'pipe' ? gates({ ...def, checkpoints: [] })[0] : null;
  }
  get target() { const g = this.phase === 'armed' && !this.gates.length ? this.def.start : this.gates[Math.min(this.i, this.gates.length - 1)]; return g ? { x: g.x, z: g.z } : null; }
  get public() { return { id: this.def.id, kind: this.kind, name: this.def.name, phase: this.phase, time: this.t + this.penalty, score: Math.round(this.score), trees: this.trees || 0, gate: this.i, gates: this.gates.length - (this.gates.length && this.gates[this.gates.length - 1].finish ? 1 : 0) /* 终点不算一道门 */, missed: this.missed, jumps: this.jumps.length, chain: this.chain, only: this.def.only || null, left: TIMED.has(this.kind) ? Math.max(0, (this.def.time || RULES.freestyle) - this.t) : null, valid: this.valid, target: this.target }; }

  /* emit(type, data) 发给界面；返回结果对象表示结束 */
  step(dt, st, events, tricks, T, emit, turn = null) {
    this.turn = turn;
    const p = this.last, q = st.pos, s = this.def.start; this.last = { x: q.x, y: q.y, z: q.z };
    if (this.phase === 'armed') { const d = hyp(q.x - s.x, q.z - s.z); if (st.mode !== 'hike' && st.speed > 2 && (d > 3 || this.gates.some((g, i) => i === 0 && g.tx !== undefined && cross(p, q, g)))) { this.phase = 'run'; this.t = 0; emit('go', { id: this.def.id }); } else if (d > 60) return this._quit(emit, '离开起点'); if (this.phase === 'armed') return null; }
    this.t += dt; for (const e of events) { if (e.type === 'crash') this.crashes++; if (e.type === 'rewind' || (e.type === 'lift' && e.on)) this.valid = false; }
    if (hyp(q.x - p.x, q.z - p.z) > 25) return null; // 传送或回安全点，不算过门
    return this['_' + this.kind] ? this['_' + this.kind](dt, st, p, q, events, tricks, T, emit) : this._quit(emit, '未知活动');
  }
  _quit(emit, why) { this.phase = 'done'; emit('abort', { id: this.def.id, why }); return { id: this.def.id, kind: this.kind, aborted: true, why }; }
  _done(emit, o) { this.phase = 'done'; const r = { id: this.def.id, kind: this.kind, name: this.def.name, valid: this.valid, crashes: this.crashes, ...o }; emit('result', r); return r; }
  _far(q) { let m = hyp(q.x - this.def.start.x, q.z - this.def.start.z); for (const g of this.gates) m = Math.min(m, hyp(q.x - g.x, q.z - g.z)); return m > (this.def.radius || 0) + RULES.away; }
  /* 往别处滑了：离下一道门越来越远，不用等跑出整个场地 */
  _stray(dt, q) { const g = this.gates[this.i], d = g ? hyp(q.x - g.x, q.z - g.z) : 0; if (this.i !== this.li) { this.li = this.i; this.sd = d; this.st = 0; } if (d < this.sd - 1) { this.sd = d; this.st = 0; } else this.st = d > RULES.lostD ? this.st + dt : 0; return this.st > RULES.lost || (d > this.sd + 140 && d > 180); }
  _pass(dt, p, q, emit) { // 依次过门；越过后面的门，中间的算漏
    for (let k = this.i; k < Math.min(this.i + 4, this.gates.length); k++) {
      const g = this.gates[k], c = cross(p, q, g); if (!c) continue; const ok = Math.abs(c.off) <= g.half; if (!ok && Math.abs(c.off) > g.half + 40) continue;
      if (!ok && g.finish) continue; for (let m = this.i; m < k; m++) this._miss(m, emit); if (!ok) this._miss(k, emit); else { const t = this.t - dt * (1 - c.f); this.splits.push(t); emit('gate', { i: k, time: t + this.penalty, off: c.off, left: this.gates.length - k - 1 }); if (k === this.gates.length - 1) this.t = t; }
      this.i = k + 1; return this.i >= this.gates.length;
    }
    return false;
  }
  _miss(i, emit) { this.missed++; this.penalty += RULES.missPenalty; emit('miss', { i, penalty: RULES.missPenalty }); }
  _gates(dt, st, p, q, ev, tr, T, emit) { if (this._pass(dt, p, q, emit)) return this._done(emit, { time: this.t + this.penalty, raw: this.t, missed: this.missed, splits: this.splits }); return this._far(q) || this._stray(dt, q) ? this._quit(emit, '离开场地') : null; }
  _trees(dt, st, p, q, ev, tr, T, emit) {
    if (st.mode === 'ride' && st.speed > RULES.near.v && T.collidersNear) for (const o of T.collidersNear(q.x, q.z, 1.8)) { const k = o.x.toFixed(1) + ',' + o.z.toFixed(1), d = hyp(o.x - q.x, o.z - q.z) - o.r; if (o.kind === 'tree' && d < RULES.near.d && !this.seen[k]) { this.seen[k] = 1; const pts = Math.round(RULES.near.pts * clamp(st.speed / 10, 0.6, 2)); this.score += pts; this.trees = (this.trees || 0) + 1; emit('near', { pts, d, n: this.trees }); } }
    this.score = Math.max(0, this.score - 80 * ev.filter((e) => e.type === 'crash').length);
    if (this._pass(dt, p, q, emit)) return this._done(emit, { time: this.t + this.penalty, raw: this.t, missed: this.missed, trees: this.trees || 0, score: Math.round(this.score) }); return this._far(q) || this._stray(dt, q) ? this._quit(emit, '离开场地') : null;
  }
  _bigair(dt, st, p, q, ev, tr, T, emit) {
    for (const e of ev) if (e.type === 'takeoff') { let bi = -1, bd = 14; this.gates.forEach((g, i) => { const d = hyp(e.x - g.x, e.z - g.z); if (d < bd) { bd = d; bi = i; } }); this.from = this.gates.length ? bi : 0; } // 只算从台子上起跳的
    for (const t of tr) if (t.kind !== 'bank' /* 连段入账不是一跳，没有得分 */ && this.from >= 0 && this.from !== undefined) { const pts = t.kind === 'crash' ? 0 : t.score + Math.round(RULES.bigairDist * t.dist * (t.quality ?? 1)); this.jumps.push({ kicker: this.from, name: t.name, pts, dist: t.dist, height: t.height }); this.best = Math.max(this.best, pts); emit('jump', this.jumps[this.jumps.length - 1]); this.i = Math.min(this.gates.length - 1, this.from + 1); this.from = -1; }
    /* 滑过了没跳的台子不再等；下面没有台子了就按已有的跳结算 */
    let over = false; if (st.mode !== 'air' && !(this.from >= 0) && T.height) while (this.i < this.gates.length && T.height(this.gates[this.i].x, this.gates[this.i].z) > q.y + 22) { if (this.i === this.gates.length - 1) { over = T.height(this.gates[this.i].x, this.gates[this.i].z) > q.y + 45; break; } this.i++; }
    /* 从最后一个台子旁边滑过去了：到过四十米以内，又往下离开了八十米 */ const g = this.gates[this.gates.length - 1]; if (g && st.mode !== 'air' && !(this.from >= 0)) { const d = hyp(q.x - g.x, q.z - g.z); this.near = Math.min(this.near ?? 1e9, d); if (this.near < 40 && d > 80 && T.height && T.height(g.x, g.z) > q.y + 3) over = true; }
    const n = Math.min(RULES.bigairJumps, this.gates.length || RULES.bigairJumps), s = this.jumps.map((j) => j.pts).sort((a, b) => b - a).slice(0, n); this.score = s.reduce((a, b) => a + b, 0);
    if (this.jumps.length >= n || over || this._far(q) || (st.mode !== 'air' && this._stray(dt, q))) return this.jumps.length ? this._done(emit, { score: this.score, best: this.best, jumps: this.jumps }) : this._quit(emit, over ? '跳台都过去了' : '离开场地'); return null;
  }
  /* 时间到就结算；半空里等落地 */
  _time(q, st, emit) { const lim = this.def.time || RULES.freestyle; if (this.t >= lim && st.mode !== 'air') return this._done(emit, { score: Math.round(this.score), chain: this.top, time: lim }); return this._far(q) ? this._quit(emit, '离开场地') : null; }
  _add(pts, emit, name) { const R = RULES[this.kind]; this.chain++; this.top = Math.max(this.top, this.chain); const m = Math.min(R.max, 1 + R.step * (this.chain - 1)), v = Math.round(pts * m); this.score += v; emit('chain', { n: this.chain, pts: v, name }); }
  _link(dt, st, p, q, ev, tr, T, emit) {
    const R = RULES.link, e = this.turn; if (e) { if (e.carve >= R.carve && e.angle >= R.angle) { this.bad = 0; this._add(R.pts * Math.min(2.4, e.angle) * (0.6 + 0.4 * e.quality / 100), emit); } else if (e.angle >= R.angle && ++this.bad > R.slack) this.chain = 0; }
    for (const t of tr) if (t.move && t.style === 'carve') this._add(t.score, emit, t.name); if (ev.some((x) => x.type === 'crash')) this.chain = 0; return this._time(q, st, emit);
  }
  _butter(dt, st, p, q, ev, tr, T, emit) {
    this.cT -= dt; if (this.cT <= 0 && !st.move) this.chain = 0; for (const t of tr) if (t.move && t.style === 'flat') { this._add(t.score, emit, t.name); this.cT = RULES.butter.window; } if (ev.some((x) => x.type === 'crash')) this.chain = 0; return this._time(q, st, emit);
  }
  _freestyle(dt, st, p, q, ev, tr, T, emit) { if (this.def.only) { for (const t of tr) if (t.score > 0 && counts(this.def.only, t)) this.score += t.score; } else for (const t of tr) if (t.banked) this.score += t.banked; const lim = this.def.time || RULES.freestyle; if (this.t >= lim && st.mode !== 'air') return this._done(emit, { score: Math.round(this.score), time: lim }); return this._far(q) ? this._quit(emit, '离开场地') : null; }
  _pipe(dt, st, p, q, ev, tr, T, emit) { // 一趟滑到管尾：连着落稳的动作一个比一个值钱，摔了从头累计
    if (ev.some((e) => e.type === 'crash')) this.chain = 0;
    for (const t of tr) if (t.score > 0) { this.chain++; const mult = Math.min(RULES.pipe.max, 1 + RULES.pipe.step * (this.chain - 1)), pts = Math.round(t.score * mult); this.score += pts; this.best = Math.max(this.best, pts); this.jumps.push({ name: t.name, pts, mult, height: t.height }); emit('hit', { name: t.name, pts, mult, chain: this.chain }); }
    const c = cross(p, q, this.fin); if ((c && Math.abs(c.off) <= this.fin.half && st.mode !== 'air') || this.over || (this.t > RULES.pipe.time && st.mode !== 'air')) return this.jumps.length ? this._done(emit, { score: this.score, best: this.best, hits: this.jumps.length, jumps: this.jumps.slice().sort((a, b) => b.pts - a.pts), time: this.t }) : this._quit(emit, '一个动作都没做');
    if (c && Math.abs(c.off) <= this.fin.half) this.over = true; // 越线时还在空中：等落地再结算
    return this._far(q) ? this._quit(emit, '离开场地') : null;
  }
  _cliff(dt, st, p, q, ev, tr, T, emit) { // 落差 = 起跳点到落地点的高度差
    for (const e of ev) { if (e.type === 'takeoff') this.y0 = q.y; if (e.type === 'land' && this.y0 !== undefined) { const drop = this.y0 - q.y; this.y0 = undefined; if (drop > 2 && e.kind !== 'crash') { const pts = Math.round(60 * drop * (0.4 + 0.6 * e.quality)); this.score = this.def.finish ? this.score + pts : Math.max(this.score, pts); this.best = Math.max(this.best, drop); this.dT ??= this.t; emit('drop', { drop, pts, kind: e.kind }); } else if (drop > 2) emit('drop', { drop, pts: 0, kind: 'crash' }); } }
    const f = this.def.finish; if (f ? hyp(q.x - f.x, q.z - f.z) < (f.half || 20) : this.best > 0 && st.mode === 'ride' && this.t - this.dT >= RULES.cliffWait) return this.best > 0 ? this._done(emit, { score: this.score, drop: this.best, time: this.t }) : this._quit(emit, '没有跳崖'); return this._far(q) ? this._quit(emit, '离开场地') : null;
  }
}

/* 比用时的活动：判最佳、发奖牌、界面显示都看用时；其余三样都看分数 */
export const byTime = (kind) => kind === 'gates' || kind === 'trees';
/* 计分版本。2：Q / E 做的一跳只算一次分，连段只加一。3：落地质量管所有空中动作，没做动作的跳减半，大跳的距离分降低。规则改到旧分数没法比时加一；只管有空中动作的：自由式、大跳台、半管、平花。计时、穿林、跳崖、连弯不变 */
export const SCORE_V = 3; const TRICKY = new Set(['freestyle', 'bigair', 'pipe', 'butter']);
export const outdated = (kind, best) => !!best && TRICKY.has(kind) && (best.sv || 1) < SCORE_V;
/* 旗门最多漏几道还能拿金牌、银牌；别的活动不管。终点不计入门数 */
export const missMax = (def) => { const n = def && def.kind === 'gates' ? (def.checkpoints || []).length : 0; return n ? { gold: Math.max(1, Math.floor(n * RULES.miss.gold + 1e-9)), silver: Math.max(1, Math.floor(n * RULES.miss.silver + 1e-9)) } : null; };
/* 漏了这么多道，最好能拿几等：3 金 2 银 1 铜 */
export const missCap = (def, missed) => { const m = missMax(def); return !m || !(missed > m.gold) ? 3 : missed > m.silver ? 1 : 2; };
/* 是否刷新纪录。穿林早先按擦树得分选最佳，那种旧成绩会被更快的一趟换掉。旗门漏过三成的排在没漏过的后面，再快也不顶，反过来慢一点也能换掉它 */
export function better(kind, a, b, def) { if (!b) return true; const x = missCap(def, a.missed) < 2, y = missCap(def, b.missed) < 2; if (x !== y) return y; return byTime(kind) ? !(b.time > 0) || a.time < b.time : !Number.isFinite(b.score) /* 存坏过的成绩当作没有 */ || (a.score || 0) > b.score; }
