/* 探索玩法的总装：发现、线路、活动、记录、回放、奖励、存档都从这里走。不依赖 three 和 DOM。
   主循环：sim.step(dt, input); game.update(dt); adv.update(dt, input); 界面读 adv.hud / adv.events；然后清空 sim.events、game.events、adv.events。 */
import { buildContent, ACT } from './content.js';
import { Explorer, REGION_NAMES } from './explore.js';
import { LineTracker, gradeOf } from './lines.js';
import { GhostRecorder, Ghost } from './ghost.js';
import { Lessons } from './lessons.js';
import { progress, claim, outfit, met } from './rewards.js';
import { ENV } from './content.js';
import { better } from './activities.js';
const hyp = Math.hypot;
/* 建议给 sim 的参数：徒步按真人速度要走十几分钟才到主峰，游戏里走快一倍 */
export const SIM_PARAMS = { move: { hikeFlat: 2.7 } };
export const TRAVEL = { liftR: 28, actR: 16, stopR: 60 };

export class Adventure {
  constructor({ sim, terrain, game, store, content }) {
    this.sim = sim; this.T = terrain || sim.T; this.game = game; this.store = store; this.data = store.data; this.C = content || buildContent(this.T); game.acts = this.C.activities; game.records = this.data.acts; this.events = []; this.explorer = new Explorer({ content: this.C, terrain: this.T, data: this.data }); this.lines = new LineTracker(this.C.lines); this.lessons = new Lessons(this.data.lessons); this.lineRec = null; this.actRec = null; this.ghost = null; this.dirty = 0; this.saveT = 0; this.busy = false; this.just = false; this.hud = {}; this.stat0 = { ...game.stat }; this.rewinding = 0; this.offers = {}; this.lastAct = null; this.held = 0;
    claim(this.data, this.prog()); this.setAssist(this.data.settings.assist);
  }
  emit(type, d) { this.events.push({ type, ...d }); if (this.events.length > 100) this.events.splice(0, 30); }
  prog() { return progress(this.data, this.C); }
  poi(id) { return this.C.pois.find((p) => p.id === id); } line(id) { return this.C.lines.find((l) => l.id === id); } act(id) { return this.C.activities.find((a) => a.id === id); }
  get outfit() { return outfit(this.data); }

  /* ---------- 开始、换地方 ---------- */
  /* 上次离开的位置；第一次玩从缆车顶站出发 */
  home() { const l = this.data.last; if (l && Math.max(Math.abs(l.x), Math.abs(l.z)) < 2950) return l; const p = this.poi('resort') || this.C.pois[0]; return { x: p.x, z: p.z, yaw: p.yaw }; }
  async begin() { const p = this.home(); await this.goTo(p, true); this.explorer.begin(p.x, p.z); return p; }
  /* 等地形就绪再落地。用 sim 的安全点机制换位置：时间、里程不清零，活动和线路会自动作废 */
  async goTo(p, first = false) {
    this.moving = true; try { if (this.T.load) await this.T.load(p.x, p.z, 320); } finally { this.moving = false; } const s = this.spot(p), yaw = p.yaw ?? this._fall(s.x, s.z);
    if (first) { this.sim.reset({ x: s.x, z: s.z, heading: yaw }); this.sim.start(0); } else { this.sim.safe.push({ x: s.x, z: s.z, yaw }); this.sim.toSafePoint(); this.sim.ring.length = 0; } if (this.game.run) this.game.stop(); this.lines.clear(); this._ghostOff(); this.touch(); this.emit('arrive', { x: s.x, z: s.z }); return s;
  }
  _fall(x, z) { const f = this.T.fall ? this.T.fall(x, z) : { x: 0, z: -1 }; return Math.atan2(f.x, -f.z); }
  /* 目标点附近找一处空地，别落在树里 */
  spot(p) { const hit = (x, z) => this.T.collidersNear && this.T.collidersNear(x, z, 1.6).length > 0; for (let i = 0; i < 60; i++) { const a = i * 2.4, r = 0.9 * Math.sqrt(i), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (!hit(x, z)) return { x, z }; } return p; }
  canTravel() { return !['air', 'crash', 'getup'].includes(this.sim.state.mode); }
  travel(id) { const p = this.poi(id); if (!p || !this.explorer.known(p) || !this.canTravel()) return null; return this.goTo(p); }
  toLine(id) { const l = this.line(id); if (!l || !this.lineOpen(l) || !this.canTravel()) return null; return this.goTo(l.start); }
  /* 线路和活动的起点所在地被点亮过，才在地图上显示、才能直接去 */
  lineOpen(l) { return !!this.data.lines[l.id] || this.explorer.fog.at(l.start.x, l.start.z) === 1; }
  actOpen(a) { return !!this.data.acts[a.id] || this.explorer.fog.at(a.start.x, a.start.z) === 1; }
  async goAct(id) { const a = this.act(id); if (!a || !this.canTravel()) return false; await this.goTo({ ...a.start }); return this.startAct(id); }
  startAct(id) { const a = this.act(id); if (!a) return false; if (this.game.run) this.game.stop(); const ok = this.game.start(id); if (ok) { this.lastAct = id; this.result = null; this._ghostOn('a.' + id); this.actRec = null; } return ok; }
  retry() { return this.lastAct ? this.goAct(this.lastAct) : false; }
  quitAct() { this.game.stop(); this._ghostOff(); }

  /* ---------- 缆车、倒带、安全点 ---------- */
  liftNear() { const p = this.sim.state.pos; let b = null, d = TRAVEL.liftR; for (const l of this.C.lifts) { const q = hyp(l.base.x - p.x, l.base.z - p.z); if (q < d) { d = q; b = l; } } return b; }
  board(l = this.liftNear()) { if (!l || this.game.run) return false; return this.sim.boardLift(l); }
  skipLift() { return this.sim.exitLift(); }
  /* 按住倒带：每帧往回放一小段，松手就从那里继续。返回还能倒的秒数 */
  rewind(dt, rate = 3) { const s = this.sim; if (s.S.mode === 'lift') return 0; this.held += dt * rate; if (this.held >= 0.1) { const d = s.rewind(this.held); this.rewinding += d; this.held = 0; } return s.ring.length * s.P.rewind.every; }
  rewindEnd() { const r = this.rewinding; this.rewinding = 0; this.held = 0; return r; }
  safePoint() { if (this.sim.S.mode === 'lift') return false; this.sim.toSafePoint(1); return true; }

  /* ---------- 玩家的设置 ---------- */
  setMarker(p) { this.data.marker = p ? { x: p.x, z: p.z } : null; this.touch(); this.emit('marker', { on: !!p }); }
  setGear(slot, id) { if (!this.data.got[id]) return false; this.data.gear[slot] = id; this.touch(); this.emit('gear', { outfit: this.outfit }); return true; }
  setEnv(k, id) { const e = ENV[k] && ENV[k].find((q) => q.id === id); if (!e || !met(e.need, this.prog())) return false; this.data.env[k] = id; this.touch(); this.emit('env', { ...this.data.env }); return true; }
  setAssist(a) { this.sim.setAssist(a); }
  touch() { this.dirty = 1; }
  save() { const p = this.sim.state.pos, g = this.game.stat, S = this.data.stats, o = this.stat0; S.time += g.time - o.time; S.dist += Math.max(0, g.dist - o.dist); S.drop += g.drop - o.drop; S.crash += g.crash - o.crash; S.top = Math.max(S.top, this.game.best.speed); S.air = Math.max(S.air, this.game.best.air); this.stat0 = { ...g }; if (p && !['lift', 'air'].includes(this.sim.state.mode)) this.data.last = { x: +p.x.toFixed(1), z: +p.z.toFixed(1), yaw: +(this.sim.state.heading || 0).toFixed(2) }; this.data.fog = this.explorer.fog.save(); this.data.acts = this.game.records; this.dirty = 0; this.saveT = 0; return this.store.save(); }
  resetAll() { this.store.reset(); this.data = this.store.data; this.game.records = this.data.acts; this.explorer = new Explorer({ content: this.C, terrain: this.T, data: this.data }); this.lessons = new Lessons(this.data.lessons); claim(this.data, this.prog()); return this.begin(); }

  /* ---------- 幽灵 ---------- */
  _ghostOn(key) { this.ghost = null; const t = this.store.getGhost(key); if (!t) return; try { this.ghost = { key, g: new Ghost(t), t: 0, on: false, pose: {} }; } catch { this.store.dropGhost(key); } }
  _ghostOff() { this.ghost = null; this.lineRec = null; this.actRec = null; }

  /* ---------- 每帧 ---------- */
  update(dt, input = {}) {
    const st = this.sim.state, se = this.sim.events, ge = this.game.events, emit = (t, d) => this.emit(t, d); if (st.waiting) return this._publish(dt);
    this.just = false; this.explorer.step(dt, st, (t, d) => { if (t === 'discover') this.just = true; this.touch(); emit(t, d); });
    /* 活动 */
    if (this.actRec) this.actRec.step(dt, st);
    for (const e of ge) {
      if (e.type === 'go') { this.actRec = new GhostRecorder(); if (this.ghost) this.ghost.on = true; }
      if (e.type === 'abort') { this.actRec = null; if (this.ghost && this.ghost.key[0] === 'a') this.ghost = null; }
      if (e.type === 'result') { const rec = this.data.acts[e.id], a = this.act(e.id), isBest = ge.some((q) => q.type === 'record' && q.id === e.id), prev = this._prev && this._prev.id === e.id ? this._prev.best : null; const time = a.kind === 'gates', grade = time ? gradeOf(e.time, a.par) : a.kind === 'trees' ? gradeOf(e.time, a.par) : scoreGrade(a, e); if (rec) { if (rec.best && isBest) rec.best.grade = Math.max(grade, (prev && prev.grade) || 0); if (isBest && this.actRec && e.valid) { this.actRec.step(0, st); this.store.putGhost('a.' + e.id, this.actRec.encode()); } } this.actRec = null; this.ghost = null; this.touch(); this.result = { ...e, act: a, grade, best: isBest, prev, kindName: ACT[a.kind] }; emit('result', this.result); }
    }
    if (this.game.run && this.game.run.phase === 'armed') { const r = this.data.acts[this.game.run.def.id]; this._prev = { id: this.game.run.def.id, best: r ? { ...r.best } : null }; }
    /* 线路 */
    const done = this.lines.step(dt, st, se, this.game.total, (t, d) => { if (t === 'lineOn' && !this.game.run) this._lineGhost(d.id); if (t === 'lineOff' && this.ghost && this.ghost.key[0] === 'l') this.ghost = null; const b = t === 'lineCp' && this.data.lines[d.id]; emit(t, b && b.best.splits && b.best.splits.length === d.n ? { ...d, delta: d.time - b.best.splits[d.i] } : d); });
    if (this.lines.run.size) { if (!this.lineRec) this.lineRec = new Map(); for (const [id, c] of this.lines.run) { if (c.t < 0) continue; let r = this.lineRec.get(id); if (!r || r.c !== c) this.lineRec.set(id, (r = { c, g: new GhostRecorder() })); r.g.step(dt, st); } }
    if (done) this._lineDone(done, st); if (this.lineRec) for (const id of this.lineRec.keys()) if (!this.lines.run.has(id)) this.lineRec.delete(id);
    if (this.ghost && this.ghost.on) { this.ghost.t = this.ghost.key[0] === 'l' ? (this.lines.active ? this.lines.active.t : this.ghost.t + dt) : this.ghost.t + dt; this.ghost.g.at(this.ghost.t, this.ghost.pose); }
    /* 解锁 */
    if (this.just || done || ge.some((e) => e.type === 'result')) for (const g of claim(this.data, this.prog())) emit('unlock', g);
    /* 上手提示 */
    if (this.data.settings.tips) this.lessons.step(dt, st, input, se, { justFound: this.just, found: this.explorer.count, nearLift: !!this.liftNear() && st.mode !== 'lift' && !this.game.run, busy: this.busy || !!this.game.run || st.mode === 'air' }, emit);
    this.saveT += dt; if ((this.dirty && this.saveT > 3) || this.saveT > 30) this.save(); this._publish(dt);
  }
  _lineGhost(id) { this._ghostOn('l.' + id); if (this.ghost) { this.ghost.on = true; this.ghost.t = this.lines.active ? this.lines.active.t : 0; } }
  _lineDone(r, st) {
    const L = this.line(r.id), o = this.data.lines[r.id], first = !o, best = r.valid && (!o || r.time < o.best.time), prev = o ? { ...o.best } : null, rec = this.lineRec && this.lineRec.get(r.id); const b = best ? { time: +r.time.toFixed(2), score: r.score, top: +r.top.toFixed(1), air: +r.air.toFixed(2), splits: r.splits, grade: Math.max(r.grade, (o && o.best.grade) || 0), assist: this.sim.assist } : o ? o.best : { time: +r.time.toFixed(2), score: r.score, top: +r.top.toFixed(1), air: +r.air.toFixed(2), grade: 0, void: 1 };
    b.maxScore = Math.max(r.score, (o && o.best.maxScore) || 0); b.maxTop = Math.max(+r.top.toFixed(1), (o && o.best.maxTop) || 0); b.maxAir = Math.max(+r.air.toFixed(2), (o && o.best.maxAir) || 0); this.data.lines[r.id] = { runs: (o ? o.runs : 0) + 1, best: b };
    if (best && rec) { rec.g.step(0, st); this.store.putGhost('l.' + r.id, rec.g.encode()); } this.explorer.fog.reveal(L.end.x, L.end.z, 260); if (this.ghost && this.ghost.key === 'l.' + r.id) this.ghost = null; this.touch(); this.lastLine = { ...r, line: L, first, best, prev }; this.emit('lineDone', this.lastLine);
  }
  _publish(dt) {
    const h = this.hud, st = this.sim.state, p = st.pos, run = this.game.run, L = this.lines.active; h.speed = st.speed; h.alt = p.y; h.region = REGION_NAMES[this.explorer.region] || ''; h.mode = st.mode; h.act = this.game.state.activity; h.line = L && !run ? { id: L.L.id, name: L.L.name, diff: L.L.diff, t: L.t, k: L.i / L.L.cps.length, valid: L.valid } : null; h.lesson = this.lessons.now; h.near = this.explorer.near; h.moving = !!this.moving; h.heading = st.look ? st.look.yaw : st.heading;
    h.gateMark = run && run.target ? { kind: 'gate', x: run.target.x, z: run.target.z } : null; const lift = st.mode !== 'lift' && !run ? this.liftNear() : null, act = !run && !lift && ['ride', 'skate', 'hike'].includes(st.mode) && st.speed < 6 ? this.game.nearby(TRAVEL.actR) : null; h.offer = lift ? { type: 'lift', lift } : act ? { type: 'act', act, best: this.data.acts[act.id] ? this.data.acts[act.id].best : null } : null; if (st.mode === 'lift') { const q = this.sim.S.lift, a = q.points; let len = 0; for (let i = 1; i < a.length; i++) len += hyp(a[i].x - a[i - 1].x, a[i].y - a[i - 1].y, a[i].z - a[i - 1].z); h.lift = { k: Math.min(1, q.d / len), left: Math.max(0, (len - q.d) / q.speed) }; } else h.lift = null;
  }
  /* 交互键：缆车优先，其次活动；都没有就交给 sim（穿脱板） */
  interact() { const o = this.hud.offer; if (!o) return false; if (o.type === 'lift') return this.board(o.lift); return this.startAct(o.act.id); }
}
/* 没有参考时间的活动按分数给奖牌 */
export const SCORE_PAR = { bigair: 900, freestyle: 3000, cliff: 1200 };
export function scoreGrade(a, r) { const k = (r.score || 0) / (a.gold || SCORE_PAR[a.kind] || 1e9); return k >= 1 ? 3 : k >= 0.6 ? 2 : k >= 0.3 ? 1 : 0; }
export { better };
