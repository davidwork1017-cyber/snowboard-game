/* 探索玩法的总装：发现、线路、活动、记录、回放、奖励、存档都从这里走。不依赖 three 和 DOM。
   主循环：sim.step(dt, input); game.update(dt); adv.update(dt, input); 界面读 adv.hud / adv.events；然后清空 sim.events、game.events、adv.events。 */
import { trySpot } from './tryspot.js';
import { clearSpot } from '../app/spawns.js';
import { buildContent, ACT } from './content.js';
import { Explorer, REGION_NAMES } from './explore.js';
import { LineTracker, gradeOf } from './lines.js';
import { SCORE_V, outdated, missCap } from './activities.js';
import { GhostRecorder, Ghost } from './ghost.js';
import { Lessons, LESSONS } from './lessons.js';
import { progress, claim, outfit, met } from './rewards.js';
import { ENV } from './content.js';
import { better, byTime } from './activities.js';
import { Guide } from './guide.js';
import { edgeDist, EDGE } from '../app/edge.js';
import { INVITE, LIFT_TALK } from './trail.js';
import { Styles, MOVE } from './styles.js';
import { School, buildCoaches } from './school.js';
import { nextMove } from './rewards.js';
import { t as tr, L as L_ } from '../i18n/index.js';
const hyp = Math.hypot;
/* 建议给 sim 的参数。步行速度现在由物理按坡度和雪深定，这里不再改 */
export const SIM_PARAMS = {};
export const TRAVEL = { liftR: 28, actR: 22, wideR: 58, stopR: 60, inviteR: 75, inviteT: 5 };

export class Adventure {
  constructor({ sim, terrain, game, store, content }) {
    this.sim = sim; this.T = terrain || sim.T; this.game = game; this.store = store; this.data = store.data; this.C = content || buildContent(this.T); game.acts = this.C.activities; game.records = this.data.acts; this.events = []; this.explorer = new Explorer({ content: this.C, terrain: this.T, data: this.data }); this.lines = new LineTracker(this.C.lines); this.lessons = new Lessons(this.data.lessons); this.lineRec = null; this.actRec = null; this.ghost = null; this.dirty = 0; this.saveT = 0; this.busy = false; this.just = false; this.hud = {}; this.stat0 = { ...game.stat }; this.rewinding = 0; this.offers = {}; this.lastAct = null; this.held = 0; this.guide = new Guide({ content: this.C, terrain: this.T, data: this.data, explorer: this.explorer }); this.fresh = !Object.keys(this.data.seen).length; this.rode = 0; this.invT = 6; this.invited = {}; this.liftT = 0; this.talk = 0; this.talkN = 0;
    if (!this.C.coaches) this.C.coaches = buildCoaches(this.T); this.styles = new Styles({ data: this.data, sim }); this.school = new School({ T: this.T, MOVE });
    this._dropMoved(); claim(this.data, this.prog()); this.setAssist(this.data.settings.assist);
  }
  emit(type, d) { this.events.push({ ...d, type, of: d && d.type }); if (this.events.length > 100) this.events.splice(0, 30); }
  prog() { return progress(this.data, this.C); }
  poi(id) { return this.C.pois.find((p) => p.id === id); } line(id) { return this.C.lines.find((l) => l.id === id); } act(id) { return this.C.activities.find((a) => a.id === id); }
  get outfit() { return outfit(this.data); }

  /* ---------- 开始、换地方 ---------- */
  /* 上次离开的位置；第一次玩从缆车顶站出发 */
  home() { const l = this.data.last; if (l && Math.max(Math.abs(l.x), Math.abs(l.z)) < 2950) return l; const p = this.poi('resort') || this.C.pois[0]; return { x: p.x, z: p.z, yaw: p.yaw }; }
  async begin() { const p = this.home(); await this.goTo(p, true); this.explorer.begin(p.x, p.z); this._dress(); return p; }
  /* 换地方、读档之后把流派和动作交给物理 */
  _dress(s = this.data.style) { if (this.sim.setStyle) this.sim.setStyle(s, true); this.styles.sync(); }
  setStyle(id) { if (this.school.on || !this.styles.set(id)) return false; this.touch(); this.emit('style', { id }); return true; }

  /* ---------- 上课 ---------- */
  /* 课在固定的坡段上：等地形、换上那个流派、放到第一步的起点 */
  async startLesson(id) { const s = this.school.start(id); if (!s) return false; if (this.game.run) this.game.stop(); const st = this.school.now.style; this.styles.loan = st; this.school.wait = true; /* 还在路上：先不计步，免得一开始就算重来 */ await this.goTo(s); if (!this.school.on) return false; this.school.wait = false; this._dress(st || this.data.style); this._place(s); this.emit('lesson1', { id }); return true; }
  /* 就地挪到某一步的起点 */
  _place(s) { this.sim.reset({ x: s.x, z: s.z, heading: s.yaw }); this.sim.start(s.v); this._dress(this.styles.loan || this.data.style); this.emit('replace', {}); }
  quitLesson(done = false) {
    const n = this.school.now; if (!n) return false; this.school.stop(); this.styles.loan = null; let learned = null; if (n.id === 'basic') { this.data.school.basic = 1; /* 课上教过的不再提示 */ if (done) for (const k of ['steer', 'brake', 'crouch', 'jump', ...(this.data.school.walk ? ['hike', 'unhike'] : [])]) this.data.lessons[k] = 1; } else if (done) { this.data.school[n.id] = 1; if (this.styles.learn(n.style)) learned = n.style; this.data.style = n.style; }
    this._dress(); this.touch(); this.emit(done ? 'schoolDone' : 'schoolQuit', { id: n.id, style: done ? n.style : null, learned }); if (learned) for (const g of claim(this.data, this.prog())) this.emit('unlock', g); return true;
  }
  _school(dt, st, inp, se) { const r = this.school.step(dt, st, inp, se); if (!r) return; if (r.good) this.emit('schoolGood', { eased: !!r.eased }); if (r.again) { this._place(r.again); this.emit('schoolAgain', {}); } if (r.step && r.move) this._place(r.move); if (r.done) this.quitLesson(true); }
  /* 等地形就绪再落地。用 sim 的安全点机制换位置：时间、里程不清零，活动和线路会自动作废 */
  async goTo(p, first = false) {
    this.moving = true; try { if (this.T.load) await this.T.load(p.x, p.z, 320); } finally { this.moving = false; } const s = this.spot(p, p.yaw ?? this._fall(p.x, p.z)), yaw = p.yaw ?? this._fall(s.x, s.z);
    if (first) { this.sim.reset({ x: s.x, z: s.z, heading: yaw }); this.sim.start(0); } else { this.sim.safe.push({ x: s.x, z: s.z, yaw }); this.sim.toSafePoint(); this.sim.ring.length = 0; } if (this.game.run) this.game.stop(); this.lines.clear(); this._ghostOff(); if (!first) this._of = null; this.touch(); this.emit('arrive', { x: s.x, z: s.z }); return s;
  }
  _fall(x, z) { const f = this.T.fall ? this.T.fall(x, z) : { x: 0, z: -1 }; return Math.atan2(f.x, -f.z); }
  /* 目标点附近找一处空地：前方开阔，镜头后面也没东西 */
  spot(p, yaw = this._fall(p.x, p.z)) { return this.T.height ? clearSpot(this.T, p, yaw) : p; }
  canTravel() { return !['air', 'crash', 'getup'].includes(this.sim.state.mode); }
  travel(id) { const p = this.poi(id); if (!p || !this.explorer.known(p) || !this.canTravel()) return null; return this.goTo(p); }
  toLine(id) { const l = this.line(id); if (!l || !this.lineOpen(l) || !this.canTravel()) return null; return this.goTo(l.start); }
  /* 线路和活动的起点所在地被点亮过，才在地图上显示、才能直接去 */
  lineOpen(l) { return !!this.data.lines[l.id] || this.explorer.fog.at(l.start.x, l.start.z) === 1; }
  actOpen(a) { return !!this.data.acts[a.id] || this.explorer.fog.at(a.start.x, a.start.z) === 1; }
  /* 流派活动要先学会那个流派 */
  canAct(a) { return !a.style || this.styles.learned(a.style); }
  async goAct(id) { const a = this.act(id); if (!a || !this.canAct(a) || !this.canTravel()) return false; await this.goTo({ ...a.start }); return this.startAct(id); }
  startAct(id, at) { const a = this.act(id); if (!a || !this.canAct(a)) return false; if (a.style && this.data.style !== a.style) { if (!this.setStyle(a.style)) { this.data.style = a.style; this._dress(); this.emit('style', { id: a.style }); } } if (this.game.run) this.game.stop(); const ok = this.game.start(id, at); if (ok) { this._of = null; this.lastAct = id; this.result = null; this._ghostOn('a.' + id); this.actRec = null; } return ok; }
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
  /* 换语言：正说着的指路和上手提示重新取字 */
  relang() { this.guide.relang(this.sim.state); const n = this.lessons.now, l = n && LESSONS.find((q) => q.id === n.id); if (l) n.text = l.text; }
  resetAll() { this.store.reset(); /* 这次开局攒的统计一起清，不然下次存档又写回去 */ this.game.stop(); this.game.resetRide(); this.stat0 = { ...this.game.stat }; this.data = this.store.data; this.game.records = this.data.acts; this.explorer = new Explorer({ content: this.C, terrain: this.T, data: this.data }); this.lessons = new Lessons(this.data.lessons); this.guide = new Guide({ content: this.C, terrain: this.T, data: this.data, explorer: this.explorer }); this.lineRec = this.actRec = this.ghost = this.lastAct = null; this.fresh = true; this.rode = this.liftT = this.talk = this.talkN = 0; this.invT = 6; this.invited = {}; this.styles = new Styles({ data: this.data, sim: this.sim }); this.school.stop(); claim(this.data, this.prog()); return this.begin(); }

  /* ---------- 幽灵 ---------- */
  _ghostOn(key) { this.ghost = null; const t = this.store.getGhost(key); if (!t) return; try { this.ghost = { key, g: new Ghost(t), t: 0, on: false, pose: {} }; } catch { this.store.dropGhost(key); } }
  /* 岔路小回转改过道：旧回放的终点在树林里，离现在的终点 195 米，读档时丢掉。成绩和奖牌不动 */
  _dropMoved() { const a = this.act('gates-fork'), k = 'a.gates-fork', t = a && this.store.getGhost(k); if (!t) return; try { const g = new Ghost(t), q = g.at(g.time, {}); if (hyp(q.x - a.finish.x, q.z - a.finish.z) < 60) return; } catch { /* 坏的也丢 */ } this.store.dropGhost(k); }
  _ghostOff() { this.ghost = null; this.lineRec = null; this.actRec = null; }

  /* ---------- 每帧 ---------- */
  update(dt, input = {}) {
    const st = this.sim.state, se = this.sim.events, ge = this.game.events, emit = (t, d) => this.emit(t, d); if (st.waiting) return this._publish(dt);
    this.just = false; this.explorer.step(dt, st, (t, d) => { if (t === 'discover') { this.just = true; if (d.tale) this.guide.follow(d.tale.to); } this.touch(); emit(t, d); });
    /* 活动 */
    if (this.actRec) this.actRec.step(dt, st);
    for (const e of ge) {
      if (e.type === 'go') { this.actRec = new GhostRecorder(); if (this.ghost) this.ghost.on = true; }
      if (e.type === 'abort') { this.actRec = null; if (this.ghost && this.ghost.key[0] === 'a') this.ghost = null; }
      if (e.type === 'result') { const rec = this.data.acts[e.id], a = this.act(e.id), isBest = ge.some((q) => q.type === 'record' && q.id === e.id), prev = this._prev && this._prev.id === e.id ? this._prev.best : null; const grade = e.valid === false ? 0 : byTime(a.kind) ? Math.min(gradeOf(e.time, a.par), missCap(a, e.missed)) : scoreGrade(a, e); /* 倒带过的不给奖牌 */ if (rec) { if (rec.best && e.valid !== false) rec.best.grade = Math.max(grade, rec.best.grade || 0); if (isBest && this.actRec && e.valid) { this.actRec.step(0, st); this.store.putGhost('a.' + e.id, this.actRec.encode()); } } this.actRec = null; this.ghost = null; this.touch(); this.result = { ...e, act: a, grade, best: isBest, prev: outdated(a.kind, prev) ? null : prev, cap: e.valid !== false && byTime(a.kind) && gradeOf(e.time, a.par) > grade ? missCap(a, e.missed) : 0 /* 漏门压低了一档：最多几等 */, kindName: ACT[a.kind] }; emit('result', this.result); }
    }
    if (this.game.run && this.game.run.phase === 'armed') { const r = this.data.acts[this.game.run.def.id]; this._prev = { id: this.game.run.def.id, best: r ? { ...r.best } : null }; }
    /* 线路 */
    const done = this.lines.step(dt, st, se, this.game.total, (t, d) => { if (t === 'lineOn' && !this.game.run) this._lineGhost(d.id); if (t === 'lineOff' && this.ghost && this.ghost.key[0] === 'l') this.ghost = null; const b = t === 'lineCp' && this.data.lines[d.id]; emit(t, b && b.best.splits && b.best.splits.length === d.n ? { ...d, delta: d.time - b.best.splits[d.i] } : d); });
    if (this.lines.run.size) { if (!this.lineRec) this.lineRec = new Map(); for (const [id, c] of this.lines.run) { if (c.t < 0) continue; let r = this.lineRec.get(id); if (!r || r.c !== c) this.lineRec.set(id, (r = { c, g: new GhostRecorder() })); r.g.step(dt, st); } }
    if (done) this._lineDone(done, st); if (this.lineRec) for (const id of this.lineRec.keys()) if (!this.lines.run.has(id)) this.lineRec.delete(id);
    if (this.ghost && this.ghost.on) { this.ghost.t = this.ghost.key[0] === 'l' ? (this.lines.active ? this.lines.active.t : this.ghost.t + dt) : this.ghost.t + dt; this.ghost.g.at(this.ghost.t, this.ghost.pose); }
    /* 解锁：地点、活动、线路、小任务 */
    for (const e of se) if (e.type === 'hike' && e.on) this.data.school.walk = (this.data.school.walk || 0) + 1; const up = this.styles.step(dt, st, se, ge, this.explorer.region); if (up || se.some((e) => e.type === 'moveDone')) this.touch(); if (this.just || done || up || ge.some((e) => e.type === 'result')) { let mv = false; for (const g of claim(this.data, this.prog())) { emit('unlock', g); if (g.type === 'move') { mv = true; if (this.styles.learned(g.move.style)) { const q = trySpot(this.T, g.move, st.pos); const far = q ? hyp(q.x - st.pos.x, q.z - st.pos.z) : 0; this.tryAt = q && { ...q, id: g.move.id, t: 0, max: Math.max(900, far * 1.3), sec: far > 700 ? 600 : 240 }; } } } if (mv) this.styles.sync(); }
    if (this.school.on) this._school(dt, st, input, se);
    /* 快到地图边上了 */
    const ed = edgeDist(this.T.bounds, st.pos.x, st.pos.z); if (ed < EDGE.from && !this.atEdge) { this.atEdge = true; emit('edge', {}); } else if (ed > EDGE.from + 60) this.atEdge = false;
    /* 指路、招呼、缆车上的闲聊 */
    const run = !!this.game.run, mk = this.data.marker; if (['ride', 'air'].includes(st.mode) && st.speed > 1.5) this.rode += dt; if (mk && hyp(mk.x - st.pos.x, mk.z - st.pos.z) < 30 && st.mode !== 'lift') { this.setMarker(null); emit('there', {}); }
    this.guide.on = this.data.settings.guide !== false; if ((this.nmT = (this.nmT || 0) - dt) <= 0) { this.nmT = 2; const q = nextMove(this.data, this.prog(), this.C, st.pos, (x, z) => this.T.height(x, z)), n = q && q.move.need; this.guide.prefer = n && (n.id || n.act) ? n.id || n.act : null; } this.guide.step(dt, st, { busy: run || this.busy || this.school.on, marker: !!this.data.marker }, emit); this._invite(dt, st, run, emit);
    if (st.mode === 'lift') { this.liftT += dt; if (this.liftT > 9 + 26 * this.talkN) { this.talkN++; emit('talk', { text: LIFT_TALK[this.talk++ % LIFT_TALK.length] }); } } else { this.liftT = 0; this.talkN = 0; } for (const e of se) if (e.type === 'lift' && !e.on && e.id && !this.data.got['lift:' + e.id]) { this.data.got['lift:' + e.id] = 1; const l = this.C.lifts.find((q) => q.id === e.id); this.touch(); if (l) emit('unlock', { id: 'lift:' + e.id, type: 'start', slotName: '新出发点', name: L_('{name}上站', { name: l.name }) }); }
    /* 上手提示 */
    if (this.data.settings.tips && !this.school.on) this.lessons.step(dt, st, input, se, { justFound: this.just, found: this.explorer.count, nearLift: !!this.liftNear() && st.mode !== 'lift' && !this.game.run, busy: this.busy || !!this.game.run || st.mode === 'air' }, emit);
    this.saveT += dt; if ((this.dirty && this.saveT > 3) || this.saveT > 30) this.save(); this._publish(dt);
  }
  /* 路过旗门、跳台、线路起点时招呼一声：每处只说一次，不拦路 */
  _invite(dt, st, run, emit) {
    if ((this.invT -= dt) > 0 || run || this.school.on || this.busy || !this.data.settings.guide || st.mode !== 'ride' || st.speed < 2 || this.rode < 12) return; this.invT = 0.3; const p = st.pos; let b = null, bd = TRAVEL.inviteR;
    const chk = (k, id, name, q, kind) => { if (this.invited[k + id]) return; const dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz); if (d < bd && Math.abs(this.T.height(q.x, q.z) - p.y) < 30 && dx * st.vel.x + dz * st.vel.z > 0) { bd = d; b = { k: k + id, id, name, kind, x: q.x, z: q.z }; } };
    for (const a of this.C.activities) chk('a', a.id, a.name, a.start, a.kind); for (const l of this.C.lines) if (!this.lines.active) chk('l', l.id, l.name, l.start, 'line'); if (!b) return; this.invited[b.k] = 1; this.invT = 14; emit('invite', { ...b, text: INVITE[b.kind] });
  }
  /* 线路的起点改过以后，旧回放会从空处出发：第一个点不在起点线上就不放，成绩照旧 */
  _lineGhost(id) { this._ghostOn('l.' + id); if (this.ghost) { const s = this.line(id).start, q = this.ghost.g.at(0, {}), k = (q.x - s.x) * Math.sin(s.yaw) - (q.z - s.z) * Math.cos(s.yaw); if (k < -3 || k > 12) this.ghost = null; } if (this.ghost) { this.ghost.on = true; this.ghost.t = this.lines.active ? this.lines.active.t : 0; } }
  _lineDone(r, st) {
    /* 只有倒带过的成绩（void）不算纪录：不拦后面的，也不拿来比 */
    const L = this.line(r.id), all = this.data.lines[r.id], o = all && !all.best.void ? all : null, first = !o, best = r.valid && (!o || !(o.best.time > 0) || r.time < o.best.time), prev = o ? { ...o.best } : null, rec = this.lineRec && this.lineRec.get(r.id); const b = best ? { time: +r.time.toFixed(2), score: r.score, top: +r.top.toFixed(1), air: +r.air.toFixed(2), splits: r.splits, grade: Math.max(r.grade, (o && o.best.grade) || 0), assist: this.sim.assist } : o ? o.best : { time: +r.time.toFixed(2), score: r.score, top: +r.top.toFixed(1), air: +r.air.toFixed(2), grade: 0, void: 1 };
    /* 倒带过的一趟不更新任何一项最高：倒回去时分数和速度不会退 */ const q = r.valid ? r : { score: 0, top: 0, air: 0 }; b.maxScore = Math.max(q.score, (o && (o.best.sv || 1) >= SCORE_V && o.best.maxScore) || 0); b.sv = SCORE_V; b.maxTop = Math.max(+q.top.toFixed(1), (o && o.best.maxTop) || 0); b.maxAir = Math.max(+q.air.toFixed(2), (o && o.best.maxAir) || 0); this.data.lines[r.id] = { runs: (all ? all.runs : 0) + 1, best: b };
    if (best && rec) { rec.g.step(0, st); this.store.putGhost('l.' + r.id, rec.g.encode()); } this.explorer.fog.reveal(L.end.x, L.end.z, 260); if (this.ghost && this.ghost.key === 'l.' + r.id) this.ghost = null; this.touch(); this.lastLine = { ...r, grade: r.valid ? r.grade : 0, line: L, first, best, prev }; this.emit('lineDone', this.lastLine);
  }
  _publish(dt) {
    const h = this.hud, st = this.sim.state, p = st.pos, run = this.game.run, L = this.lines.active; h.speed = st.speed; h.alt = p.y; h.region = REGION_NAMES[this.explorer.region] || ''; h.mode = st.mode; h.act = this.game.state.activity; h.line = L && !run ? { id: L.L.id, name: L.L.name, diff: L.L.diff, t: L.t, k: L.i / L.L.cps.length, valid: L.valid } : null; h.lesson = this.lessons.now; h.near = this.explorer.near; h.moving = !!this.moving; h.heading = st.look ? st.look.yaw : st.heading;
    if (this.tryAt) { const q = this.tryAt; q.t += dt; if (q.t > q.sec || this.data.moves[q.id] || hyp(q.x - st.pos.x, q.z - st.pos.z) > q.max) this.tryAt = null; }
    h.gateMark = run && run.target ? { kind: 'gate', x: run.target.x, z: run.target.z } : null; h.school = this.school.now; const cls = !this.school.on && !run, lift = cls && ['ride', 'skate', 'hike', 'ready'].includes(st.mode) /* 空中、摔倒时上不去，就不写 */ ? this.liftNear() : null, coach = cls && !lift && ['ride', 'skate', 'hike'].includes(st.mode) ? this.C.coaches.find((q) => !this.data.styles[q.style] && hyp(q.x - st.pos.x, q.z - st.pos.z) < 26) : null, act = cls && !lift && !coach && ['ride', 'skate', 'hike'].includes(st.mode) ? this._offerAct(st) : null; h.guide = (run && this.guide.run(dt, st, this.game.state.activity, (t, d) => this.emit(t, d))) || (run ? null : this.guide.now); h.offer = lift ? { type: 'lift', lift } : coach ? { type: 'coach', coach } : act ? { type: 'act', act, best: this.data.acts[act.id] ? this.data.acts[act.id].best : null } : null; if (st.mode === 'lift') { const q = this.sim.S.lift, a = q.points; let len = 0; for (let i = 1; i < a.length; i++) len += hyp(a[i].x - a[i - 1].x, a[i].y - a[i - 1].y, a[i].z - a[i - 1].z); h.lift = { k: Math.min(1, q.d / len), left: Math.max(0, (len - q.d) / q.speed) }; } else h.lift = null;
  }
  /* 能马上开始的活动。滑过去时也给，至少留 4 秒，来得及按；刚开局先让人滑一会儿 */
  _offerAct(st) { if (this.fresh && this.rode < 9 && st.speed > 3) return null; const ln = this.lines.active; if (ln && ln.t > 6 && st.speed > 4) return this._of ? this._keepOffer(null, st) : null; /* 正在计时滑一条线路，不拿别的活动打断；停下来再给 */ const n = this.game.acts, p = st.pos, keep = this._of; let b = null, bd = 1; for (const a of n) { if (!this.canAct(a)) continue; const r = a.wide || a.kind === 'freestyle' ? TRAVEL.wideR : TRAVEL.actR, q = a.kind === 'bigair' ? [a.start, ...a.checkpoints.map((k) => ({ x: k.x - (k.tx || 0) * 30, z: k.z - (k.tz || 0) * 30 }))] : [a.start], d = Math.min(...q.map((s) => hyp(s.x - p.x, s.z - p.z))) / (a.kind === 'bigair' ? 34 : r); if (d < bd) { bd = d; b = a; } } return this._keepOffer(b, st); }
  /* 邀请至少在画面上停够 5 秒：滑出范围、被别的提示盖住都不算，露出来接着数。停够以前不换别的邀请。
     旗门、穿林要从头过门，离开起点就只多留 4 秒；离得太远、放了 20 秒还没机会露面，也算了 */
  _keepOffer(b, st) {
    const o = this._of, t = st.time, back = o && t < o.t; if (o && !back && b !== o.a) { const s = o.a.start, far = hyp(s.x - st.pos.x, s.z - st.pos.z), free = ['freestyle', 'butter', 'link', 'cliff'].includes(o.a.kind); if (o.seen < TRAVEL.inviteT && this.canAct(o.a) ? free ? t - o.t < 20 && far < 260 : t - o.t < 4 : !b && t - o.t < 4) return o.a; }
    if (!b) { this._of = null; return null; } if (!o || back || o.a !== b) this._of = { a: b, t, seen: 0 }; else o.t = t; return b;
  }
  /* 界面每帧告诉这里：活动邀请这会儿真的看得见 */
  offerSeen(dt) { if (this._of) this._of.seen += dt; }
  /* 交互键：缆车优先，其次活动；都没有就交给 sim（穿脱板） */
  interact() { const o = this.hud.offer; if (!o) return false; if (o.type === 'lift') return this.board(o.lift); if (o.type === 'coach') { this.emit('wantLesson', { id: o.coach.style }); return true; } const p = this.sim.state.pos, s = o.act.start; return this.startAct(o.act.id, hyp(s.x - p.x, s.z - p.z) > 10 ? p : null); }
}
/* 没有参考时间的活动按分数给奖牌 */
export const SCORE_PAR = { bigair: 900, freestyle: 3000, cliff: 1200, pipe: 2300 };
/* 金牌线。银牌六成、铜牌三成。按 tools/play/medals.mjs 和 cliffs.mjs 量的定：目标是普通玩家金牌两到三成、熟练玩家五到六成，大跳只直着跳最多铜牌；跳崖每处高低不同，各定各的 */
export const GOLD = { 'fs-park': 17000, 'fs-bowl': 15500, 'fs-glacier': 19500, 'fs-mid': 6800, 'fs-open': 3750, 'pipe-run': 2300, 'butter-blue': 7000, 'butter-bend': 4750, 'link-red': 2450, 'link-blue': 1600, 'bigair-park': 1600, 'bigair-ridge': 850, 'best-park': 760, 'spin-blue': 850, 'grab-red': 1000, 'flip-park': 580, 'cliff-cornice': 850, 'cliff-back': 800, 'cliff-bowl': 3000, 'cliff-glacier': 1900, 'cliff-canyon': 1600, 'cliff-canyon2': 1650, 'cliff-small': 360, 'cliff-mid': 400, 'cliff-big': 2000, 'cliff-lake': 1250 };
export const goldOf = (a) => GOLD[a.id] || a.gold || SCORE_PAR[a.kind] || 0;
export function scoreGrade(a, r) { const k = (r.score || 0) / (goldOf(a) || 1e9); return k >= 1 ? 3 : k >= 0.6 ? 2 : k >= 0.3 ? 1 : 0; }
export { better };
