/* 玩法层：读 sim 的状态和事件，管活动、动作计分、连击、弯道质量和教练提示。不改物理，确定性，不依赖 three。
   主循环：sim.step(dt, input); game.update(dt); …界面读 game.state / game.events…; sim.events.length = 0; game.events.length = 0; */
import { describe, score, landed, TRICK } from './tricks.js';
import { CarveMeter } from './carve.js';
import { moveName, MOVE } from './styles.js';
import { Run, RULES, better, outdated, SCORE_V } from './activities.js';
export { RULES } from './activities.js';
export { TRICK } from './tricks.js';

export const COMBO = { window: 4.5, carveKeep: 0.6, step: 0.5, max: 5 }; // 连击保持时间 s；漂亮走刃时倒计时放慢的比例；每个动作加的倍数；上限
const TIPS = { // 教练提示：条件持续一段时间才说，每条有冷却
  catch: '刃压反了，先把板放平再换刃', back: '落地前把板对准坡面，别往后坐', skid: '弯里搓雪多，早一点立刃、少扭板', bottom: '落差太大，挑陡一点或雪厚一点的地方落', washout: '倾得太多，冰面和慢速时收着点', nose: '粉雪里重心靠后，别压板头', brake: '一直横着板会很累，用连续的弯来控速', late: '起跳早了，板头到台口再松开', good: '这个弯很干净，继续',
};

export class Game {
  constructor({ sim, terrain, activities, save } = {}) {
    this.sim = sim; this.T = terrain || sim.T; this.acts = activities || this.T.activities || []; this.events = []; this.records = {}; this.run = null; this.seenEv = 0; this.resetRide(); if (save) this.load(save);
    this.state = {}; this._publish();
  }
  resetRide() { this.carve = new CarveMeter(); this.total = 0; this.combo = { n: 0, mult: 1, pts: 0, left: 0 }; this.recent = []; this.best = { air: 0, height: 0, dist: 0, g: 0, speed: 0, trick: 0, trickName: '' }; this.last = null; this.lastTurn = null; this.stat = { crash: 0, dist: 0, drop: 0, time: 0 }; this.cool = {}; this.skid = 0; this.brk = 0; this.y = null; this.good = 0; }
  emit(type, d) { this.events.push({ type, t: this.sim.state.time, ...d }); if (this.events.length > 200) this.events.splice(0, 50); }

  /* ---------- 活动 ---------- */
  nearby(r = RULES.startR) { const p = this.sim.state.pos; let b = null, bd = r; for (const a of this.acts) { const d = Math.hypot(a.start.x - p.x, a.start.z - p.z); if (d < bd) { bd = d; b = a; } } return b; }
  /* at：不在起点也能开始时（公园大跳从中间的跳台进、宽起点的活动），从 at 这里算起 */
  start(id, at) { let def = this.acts.find((a) => a.id === id); if (!def) return false; if (at) def = { ...def, start: { ...def.start, x: at.x, z: at.z } }; this.run = new Run(def, this.sim.state); this.emit('ready', { id, name: def.name, kind: def.kind }); this._look(); return true; }
  stop() { if (this.run) { this.emit('abort', { id: this.run.def.id, why: 'quit' }); this.run = null; this._look(); } }
  _look() { this.sim.lookTarget = this.run ? this.run.target : null; }

  update(dt) {
    const st = this.sim.state, ev = this.sim.events, tricks = [], S = this.stat;
    if (st.waiting) return; S.time += dt; const B = this.best; B.speed = Math.max(B.speed, st.speed); if (st.mode === 'ride') B.g = Math.max(B.g, st.gForce);
    if (st.mode !== 'lift' && this.y !== null && this.y > st.pos.y) S.drop += Math.min(5, this.y - st.pos.y); this.y = st.pos.y; S.dist = st.odometer;
    /* 落地那一帧物理先报 moveDone、后报同一跳的 trick。先收 trick 再结算动作，不然一跳会算两次分、连段也多加一次 */
    const done = ev.filter((e) => e.type === 'moveDone'), list = done.length ? [...ev.filter((e) => e.type !== 'moveDone'), ...done] : ev; if (this.mv && S.time - this.mv.t > 8) this.mv = null;
    for (const e of list) {
      if (e.type === 'move') this.mv = { id: e.id, t: S.time }; else if (e.type === 'moveMiss') { if (this.mv && this.mv.trick) tricks.push({ ...this.mv.trick, name: moveName(e.id), score: 0 }); this.mv = null; } else if (e.type === 'moveDone') { const q = this._move(e); if (q) tricks.push(q); this.mv = null; }
      else if (e.type === 'trick') { /* 用 Q / E 做的空中动作等 moveDone 一起算，不重复计分 */ if (this.mv) { this._air(e); this.mv.trick = { ...e, half: 0, flips: 0 }; if (e.kind === 'crash') { tricks.push({ ...e, name: '', score: 0 }); this.mv = null; } } else tricks.push(this._trick(e)); }
      else if (e.type === 'land' && !e.minor) { if (e.kind === 'crash' || e.kind === 'hand') { if (e.why === 'backward' || e.why === 'tilt') this._tip('back'); if (e.why === 'bottom') this._tip('bottom'); } }
      else if (e.type === 'crash') { this.mv = null; S.crash++; this._drop(true); if (e.kind === 'catch') this._tip('catch'); if (e.kind === 'washout') this._tip('washout'); if (e.kind === 'nosedive') this._tip('nose'); }
      else if (e.type === 'rewind' || e.type === 'safepoint') { this.mv = null; this._drop(true); }
    }
    const turn = this.carve.step(dt, st); if (turn) { this.lastTurn = turn; this.emit('turn', turn); if (turn.quality >= 70) { this.good++; if (turn.quality >= 80 && this.good % 6 === 1) this._tip('good'); this.total += Math.round(turn.quality / 10); this.skid = 0; } else if (turn.carve < 0.3 && turn.speed > 5 && ++this.skid >= 4) { this._tip('skid'); this.skid = 0; } }
    this.brk = st.brake > 0.5 && st.speed > 3 ? this.brk + dt : Math.max(0, this.brk - dt); if (this.brk > 6) { this._tip('brake'); this.brk = 0; }
    const c = this.combo; if (c.n && st.mode !== 'air') { c.left -= dt * (st.carve > 0.7 ? COMBO.carveKeep : 1); if (c.left <= 0) tricks.push({ kind: 'bank', banked: this._drop(false) }); }
    const R = this.run; if (R && R.kind === 'freestyle' && R.phase === 'run' && this.combo.n && st.mode !== 'air' && R.t + dt >= (R.def.time || RULES.freestyle)) tricks.push({ kind: 'bank', banked: this._drop(false) }); // 到点时把手里的连击入账
    if (this.run) { const r = this.run.step(dt, st, ev, tricks, this.T, (t, d) => this.emit(t, d), turn); this._look(); if (r) { if (!r.aborted) this._record(r); this.result = r; this.run = null; this._look(); } }
    for (const k in this.cool) this.cool[k] -= dt; this._publish();
  }
  _trick(e) {
    const d = describe(e, this.sim.P.stance), rep = this.recent.filter((k) => k === d.key).length, pts = e.kind === 'crash' || e.time < TRICK.minAir ? 0 : score(e, d, rep), t = { ...e, name: d.name, score: pts, half: d.half, flips: d.flips }; if (pts) { this.recent.push(d.key); if (this.recent.length > 6) this.recent.shift(); }
    const B = this.best, c = this.combo; if (e.kind !== 'crash') { B.air = Math.max(B.air, e.time); B.height = Math.max(B.height, e.height); B.dist = Math.max(B.dist, e.dist); if (pts > B.trick) { B.trick = pts; B.trickName = d.name; } }
    if (pts > 0) { c.n++; c.mult = Math.min(COMBO.max, 1 + COMBO.step * (c.n - 1)); c.pts += pts; c.left = COMBO.window; if (e.kind === 'hand') c.mult = Math.max(1, c.mult - 1); this.last = { name: d.name, score: pts, kind: e.kind, mult: c.mult }; this.emit('trick', { name: d.name, score: pts, kind: e.kind, quality: e.quality, mult: c.mult, combo: c.n, spin: e.spin, flip: e.flip, time: e.time, height: e.height, dist: e.dist }); }
    return t;
  }
  _air(e) { const B = this.best; if (e.kind === 'crash') return; B.air = Math.max(B.air, e.time); B.height = Math.max(B.height, e.height); B.dist = Math.max(B.dist, e.dist); }
  /* Q / E 动作：sim 给的分已含时机，这里管落地质量、重复衰减和连段。没分的（停着做的小动作）不进连段 */
  _move(e) {
    if (!(e.score > 0)) return null; const key = 'm:' + e.id, rep = this.recent.filter((k) => k === key).length, a = this.mv && this.mv.trick, pts = Math.round(e.score * (a && MOVE[e.id] && MOVE[e.id].kind === 'air' ? landed(a.quality) : 1) * TRICK.repeat[Math.min(rep, TRICK.repeat.length - 1)]), c = this.combo; this.recent.push(key); if (this.recent.length > 6) this.recent.shift();
    c.n++; c.mult = Math.min(COMBO.max, 1 + COMBO.step * (c.n - 1)); c.pts += pts; c.left = COMBO.window; if (e.perfect) c.perfect = (c.perfect || 0) + 1; if (pts > this.best.trick) { this.best.trick = pts; this.best.trickName = moveName(e.id); } this.last = { name: moveName(e.id), score: pts, kind: 'move', mult: c.mult };
    const o = { id: e.id, name: moveName(e.id), score: pts, kind: 'move', style: e.style, perfect: e.perfect, tier: e.tier, small: e.small, quality: a ? a.quality : 1, mult: c.mult, combo: c.n, spin: 0, flip: 0, time: a ? a.time : 0, height: a ? a.height : 0, dist: a ? a.dist : 0, rep }; this.emit('trick', o); return { ...o, move: true };
  }
  _drop(lost) { const c = this.combo, v = c.n && !lost ? Math.round(c.pts * c.mult) : 0; if (c.n) this.emit(lost ? 'comboLost' : 'comboBank', { score: lost ? c.pts : v, combo: c.n, mult: c.mult }); this.total += v; this.combo = { n: 0, mult: 1, pts: 0, left: 0 }; return v; }
  _tip(k) { if (this.cool[k] > 0 || this.cool.any > 0) return; this.cool[k] = 45; this.cool.any = 8; this.emit('coach', { key: k, text: TIPS[k] }); }
  _record(r) { const o = this.records[r.id]; if (!r.valid) return; const n = (o ? o.runs : 0) + 1, best = outdated(r.kind, o && o.best) || better(r.kind, r, o && o.best, this.acts.find((a) => a.id === r.id)); /* 旧规则的分数不拦新纪录，奖牌留着 */ this.records[r.id] = { kind: r.kind, runs: n, best: best ? { time: r.time, score: r.score, missed: r.missed, drop: r.drop, assist: this.sim.assist, sv: SCORE_V, ...(o && o.best && o.best.grade ? { grade: o.best.grade } : {}) } : o.best }; if (best) this.emit('record', { id: r.id, first: !o, time: r.time, score: r.score }); }

  _publish() {
    const o = this.state, c = this.combo, C = this.carve; o.activity = this.run ? this.run.public : null; o.nearby = this.run ? null : this.nearby(); o.score = this.total; o.combo = { count: c.n, mult: c.mult, points: c.pts, left: c.n ? c.left / COMBO.window : 0 }; o.lastTrick = this.last;
    o.coach = { carve: Math.round(C.average), turns: C.count, cleanTurns: C.clean, bestTurn: C.best, carvedMeters: C.len, lastTurn: this.lastTurn, maxG: this.best.g, longestAir: this.best.air, highestAir: this.best.height, topSpeed: this.best.speed, bestTrick: this.best.trick, bestTrickName: this.best.trickName, crashes: this.stat.crash, distance: this.stat.dist, descent: this.stat.drop, time: this.stat.time };
  }
  save() { return JSON.parse(JSON.stringify({ v: 1, records: this.records })); }
  load(o) { if (o && o.v === 1 && o.records) this.records = JSON.parse(JSON.stringify(o.records)); }
}
