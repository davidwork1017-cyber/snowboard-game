/* 课：基础课和三位教练。每步只教一件事；没做成就回到这一步的起点再来，不扣分也不说教。
   纯逻辑：step() 看状态和事件，返回要不要重来；挪位置、换流派由 Adventure 做。
   每步：text 说按什么；done(c) 做到了；fix(c) 还差什么（返回另一句提示）；at 起点（雪道、沿线米数、起步速度）；len 滑过这么远还没做成就重来；keys 这一步要用的动作键，别的动作提示先不亮 */
export const COACHES = [
  { style: 'park', id: 'coach-park', piste: 'park', d: 596, side: 7.5, place: { zh: '公园道第二个跳台上面', en: 'the park, above the second jump' } },
  { style: 'carve', id: 'coach-carve', piste: 'red', d: 296, side: 8, place: { zh: '云脊直下的上段', en: 'the top of Cloud Ridge Direct' } },
  { style: 'flat', id: 'coach-flat', piste: 'blue', d: 1196, side: 7.5, place: { zh: '绕山线下段的缓坡', en: 'the flats low on the Long Way' } },
];
const did = (c, f) => c.done.some((e) => c.MOVE[e.id] && (!c.style || c.MOVE[e.id].style === c.style) && f(e)), slot = (c, s) => did(c, (e) => c.MOVE[e.id].slot === s);
const slowFast = (lo, hi) => (c) => (lo && c.st.speed < lo && c.st.mode === 'ride' ? 'ls.f.slow' : hi && c.st.speed > hi ? 'ls.f.fast' : null);
export const COURSES = {
  basic: { steps: [
    { text: 'ls.b1', keys: '', at: ['park', 88, 4], len: 170, done: (c) => { const s = c.inp.steer || 0, m = c.m; if (c.st.speed > 1.5) { if (s < -0.4) m.l = (m.l || 0) + c.dt; if (s > 0.4) m.r = (m.r || 0) + c.dt; } return m.l > 0.45 && m.r > 0.45; } },
    { text: 'ls.b2', keys: '', at: ['park', 150, 7], len: 150, fix: (c) => (c.st.speed < 3 && !c.m.b ? 'ls.b2b' : null), done: (c) => (c.m.b = (c.m.b || 0) + (c.inp.brake > 0.5 && c.st.speed > 2.5 ? c.dt : 0)) > 0.55 },
    { text: 'ls.b3', keys: '', at: ['park', 200, 7], len: 150, done: (c) => { if (c.ev('pop')) c.m.p = 1; return !!c.m.p && c.ev('land'); } },
    { text: 'ls.b4', keys: 'QE', at: ['park', 250, 7], len: 140, done: (c) => c.done.length > 0 || c.ev('move') },
    { text: 'ls.b5', keys: 'QE', at: ['park', 352, 9.5], len: 185, tries: 3, done: (c) => did(c, (e) => !e.small && e.air && e.tier > 1) },
    /* 走几步再上板。不想试的继续滑就行，滑出去就算过 */
    { text: 'ls.b6', keys: '', at: ['park', 520, 3], len: 220, tries: 1, rest: true, max: 22, fix: (c) => (c.st.mode === 'hike' ? ((c.m.w || 0) > 2 ? 'ls.b6c' : 'ls.b6b') : null), done: (c) => { if (c.st.mode === 'hike') { c.m.off = 1; if (!c.st.hike || c.st.hike.ph === 'walk') c.m.w = (c.m.w || 0) + c.st.speed * c.dt; } return !!c.m.off && c.m.w > 1 && c.st.mode !== 'hike'; } },
  ] },
  park: { style: 'park', steps: [
    { text: 'ls.p1', keys: 'E', at: ['park', 660, 9.5], len: 120, done: (c) => did(c, (e) => e.air && !e.small && c.MOVE[e.id].slot === 'E') },
    { text: 'ls.p2', keys: 'Q', at: ['park', 660, 9.5], len: 120, back: true, done: (c) => did(c, (e) => e.air && !e.small && c.MOVE[e.id].slot === 'Q') },
    { text: 'ls.p3', keys: 'QE', at: ['park', 875, 9.5], len: 150, done: (c) => did(c, (e) => e.air && !e.small) },
  ] },
  carve: { style: 'carve', steps: [
    { text: 'ls.c1', keys: '', at: ['red', 312, 6], len: 220, done: (c) => c.st.speed > 8.5 },
    { text: 'ls.c2', keys: 'Q', at: ['red', 400, 9], len: 300, fix: slowFast(6), done: (c) => slot(c, 'Q') },
    { text: 'ls.c3', keys: 'E', at: ['red', 470, 9], len: 320, fix: slowFast(6), done: (c) => did(c, (e) => e.id === 'swap') },
  ] },
  flat: { style: 'flat', steps: [
    { text: 'ls.f1', keys: 'Q', at: ['blue', 1212, 5], len: 170, fix: slowFast(2.2, 10.5), done: (c) => slot(c, 'Q') },
    { text: 'ls.f2', keys: 'E', at: ['blue', 1260, 5.5], len: 170, fix: slowFast(2.2, 10.5), done: (c) => slot(c, 'E') },
    { text: 'ls.f3', keys: 'QE', at: ['blue', 1290, 5.5], len: 200, fix: slowFast(2.2, 10.5), done: (c) => { c.m.w = (c.m.w ?? 99) + c.dt; if (!c.done.length) return false; const ok = c.m.w < 5 || c.done.some((e) => e.chain > 1); c.m.w = 0; return ok; } },
  ] },
};
export const SCHOOL = { good: 1.1, fall: 1.5, idle: 16, tries: 5 };

/* 雪道中线上第 d 米处的点；side 往右挪几米 */
export function onPiste(T, id, d, side = 0) { const p = T.meta && T.meta.pistes && T.meta.pistes.find((q) => q.id === id); if (!p) return null; let s = 0; for (let i = 1; i < p.line.length; i++) { const a = p.line[i - 1], b = p.line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (s + l >= d || i === p.line.length - 1) { const f = Math.min(1, (d - s) / l), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l; return { x: a[0] + (b[0] - a[0]) * f - tz * side, z: a[1] + (b[1] - a[1]) * f + tx * side, yaw: Math.atan2(tx, -tz) }; } s += l; } return null; }
export function buildCoaches(T) { return COACHES.map((c) => { const p = onPiste(T, c.piste, c.d, c.side); return p && { ...c, kind: 'coach', x: p.x, z: p.z, yaw: p.yaw }; }).filter(Boolean); }

export class School {
  constructor({ T, MOVE }) { this.T = T; this.MOVE = MOVE; this.now = null; }
  get on() { return !!this.now; }
  start(id, i = 0) { const c = COURSES[id]; if (!c) return null; this.from = null; this.fell = this.idle = 0; this.wait = false; this.now = { id, i, n: c.steps.length, style: c.style || null, phase: 'run', t: 0, m: {}, tries: 0, fix: null }; return this.spot(); }
  /* 现在能亮的动作提示：上课时只有这一步要用的，不上课都行 */
  get keys() { return !this.now ? 'QE' : this.wait ? '' : this.def.keys; }
  get def() { return COURSES[this.now.id].steps[this.now.i]; }
  spot() { const [p, d, v] = this.def.at, q = onPiste(this.T, p, d); return q && { ...q, v }; }
  stop() { this.now = null; }
  /* 返回 null | { again } 这一步重来 | { step } 进下一步，move 表示要挪到新起点 | { done } 全部上完 */
  step(dt, st, inp, ev) {
    const n = this.now; if (!n || this.wait) return null; n.t += dt; const d = this.def, p = st.pos, done = ev.filter((e) => e.type === 'moveDone').map((e) => ({ ...e, air: (this.MOVE[e.id] || {}).kind === 'air' })), c = { st, inp, dt, m: n.m, style: n.style, MOVE: this.MOVE, done, ev: (t, f) => ev.some((e) => e.type === t && (!f || f(e))) };
    if (n.phase === 'good') { if (n.t < SCHOOL.good || ['air', 'crash', 'getup'].includes(st.mode)) return null; if (n.i + 1 >= n.n) return { done: true }; n.i++; n.phase = 'run'; n.t = 0; n.m = {}; n.tries = 0; n.fix = null; this.from = null; const s = this.spot(); return { step: true, move: s && (!!this.def.back || Math.hypot(s.x - p.x, s.z - p.z) > 150 || this._past(st, s)) ? s : null }; }
    this.from ||= { x: p.x, z: p.z }; if (d.done(c)) { n.phase = 'good'; n.t = 0; n.fix = null; return { good: true }; } n.fix = d.fix ? d.fix(c) : null; const far = Math.hypot(p.x - this.from.x, p.z - this.from.z) > d.len, fell = st.mode === 'crash' || st.mode === 'getup'; this.fell = fell ? (this.fell || 0) + dt : 0; this.idle = st.speed < 0.6 && st.mode === 'ride' && !d.rest ? (this.idle || 0) + dt : 0;
    if (d.max && n.t > d.max && st.mode !== 'hike') { n.phase = 'good'; n.t = 0; n.eased = true; return { good: true, eased: true }; }
    if (((far && st.mode === 'ride') || this.fell > SCHOOL.fall || this.idle > SCHOOL.idle)) { this.from = null; this.fell = this.idle = 0; n.tries++; n.m = {}; n.t = 0; if (n.tries >= (d.tries || SCHOOL.tries)) { n.phase = 'good'; n.t = 0; n.eased = true; return { good: true, eased: true }; } return { again: this.spot() }; } return null;
  }
  /* 已经滑过下一步的起点很多了，就得送回去 */
  _past(st, s) { const dx = st.pos.x - s.x, dz = st.pos.z - s.z; return dx * Math.sin(s.yaw) - dz * Math.cos(s.yaw) > 25; }
}
