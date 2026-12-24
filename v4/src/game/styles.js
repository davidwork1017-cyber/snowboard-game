/* 流派和动作归谁：学会了哪些流派、拿到了哪些动作、做过几次、常用和关掉的、小任务数到几。
   只看存档和事件，不依赖界面。sim 只认 setMoves 给的那几个 id，这里是唯一的来源。
   第二批动作没做完之前不出现在任何地方：BATCH 以内的才算数。 */
import { STYLES, ORDER, MOVES, MOVE, EXTRAS } from './styles.data.js';
import { L } from '../i18n/index.js';
export { STYLES, ORDER, MOVES, MOVE, EXTRAS };
export const moveName = (id) => { const m = MOVE[id] || EXTRAS[id]; return m ? L(m.name) : ''; }, moveWhat = (id) => { const m = MOVE[id] || EXTRAS[id]; return (m && L(m.what)) || ''; }, styleName = (id) => L(STYLES[id].name);
export const BATCH = 2;
export const LIVE = MOVES.filter((m) => m.batch <= BATCH);
const RAD = Math.PI / 180;
/* 小任务怎么数。carve：走刃为主、拐够了的弯；中间搓雪一两下不清零，摔了或停下才重来 */
export const TASK = { carve: { carve: 0.35, angle: 24 * RAD, slack: 2 }, bowl: { angle: 55 * RAD, v: 7 }, pipe: { gap: 6 }, stop: 1.2 };

export class Styles {
  constructor({ data, sim }) { this.data = data; this.sim = sim; this.run = { switch: 0, carve: 0, flat: 0, pipe: 0, bowl: 0 }; this.bad = 0; this.stopT = 0; this.pipeT = 0; this.dirty = false; if (!data.styles.free) data.styles.free = 1; if (!data.styles[data.style]) data.style = 'free'; }
  learned(s) { return !!this.data.styles[s]; }
  /* 动作拿到没有。起始动作跟着流派走，其余看 got */
  got(m) { return m.need ? !!this.data.got['mv:' + m.id] : this.learned(m.style); }
  usable(m) { return this.learned(m.style) && this.got(m); }
  count() { return [LIVE.filter((m) => this.usable(m)).length, LIVE.length]; }
  /* 把当前能用的动作交给 sim。拿到了还没做过的排最前 */
  sync() { const d = this.data, own = LIVE.filter((m) => (this.loan ? this.loan === m.style && !m.need : this.usable(m))).map((m) => m.id); if (this.sim.setMoves) this.sim.setMoves({ owned: own, fav: Object.keys(d.fav), off: this.loan ? MOVES.filter((m) => m.style !== this.loan).map((m) => m.id) : Object.keys(d.off), fresh: own.filter((id) => MOVE[id].need && !(d.moves[id] && d.moves[id].n)) }); }
  set(id) { if (!this.learned(id) || !this.sim.setStyle || this.sim.setStyle(id) === false) return false; this.data.style = id; return true; }
  next() { const l = ORDER.filter((s) => this.learned(s)); return l[(l.indexOf(this.data.style) + 1) % l.length]; }
  learn(id) { if (this.learned(id)) return false; this.data.styles[id] = 1; this.sync(); return true; }
  fav(id, on) { if (on) this.data.fav[id] = 1; else delete this.data.fav[id]; this.sync(); }
  /* 每个流派、每个键至少留一个动作，不能全关掉 */
  off(id, on) { const m = MOVE[id]; if (on && !LIVE.some((q) => q.id !== id && q.style === m.style && q.slot === m.slot && this.usable(q) && !this.data.off[q.id])) return false; if (on) { this.data.off[id] = 1; delete this.data.fav[id]; } else delete this.data.off[id]; this.sync(); return true; }

  /* 每帧：记动作次数，数小任务。返回这一帧任务有没有往前走 */
  step(dt, st, simEvents, gameEvents, region) {
    const d = this.data, R = this.run, T = d.task; let up = false; const bump = (k, v) => { R[k] = v; if (v > (T[k] || 0)) { T[k] = Math.floor(v); up = true; this.last = k; } };
    for (const e of simEvents) {
      if (e.type === 'moveDone' && MOVE[e.id]) { const m = (d.moves[e.id] ||= { n: 0, perfect: 0, best: 0 }), was = m.n; if (e.score > 0) { m.n++; if (e.perfect) m.perfect++; m.best = Math.max(m.best, e.score); if (!was && MOVE[e.id].need) this.sync(); } if (MOVE[e.id].style === 'flat' && e.score > 0) bump('flat', e.chain > 1 || this.flatT > 0 ? R.flat + 1 : 1); this.flatT = 4.5; }
      if (e.type === 'crash' || e.type === 'rewind' || e.type === 'safepoint') { R.switch = R.carve = R.flat = R.pipe = R.bowl = 0; this.bad = 0; }
      if (e.type === 'land' && !e.minor && st.pipe) { bump('pipe', this.pipeT > 0 ? R.pipe + 1 : 1); this.pipeT = TASK.pipe.gap; }
    }
    for (const e of gameEvents) if (e.type === 'turn') { if (e.carve >= TASK.carve.carve && e.angle >= TASK.carve.angle) { this.bad = 0; bump('carve', R.carve + 1); } else if (++this.bad > TASK.carve.slack) R.carve = 0; if (region === 'bowl' && e.angle >= TASK.bowl.angle && e.speed >= TASK.bowl.v) bump('bowl', R.bowl + 1); }
    this.flatT = Math.max(0, (this.flatT || 0) - dt); if (!this.flatT) R.flat = 0; this.pipeT = Math.max(0, this.pipeT - dt); if (!this.pipeT) R.pipe = 0;
    if (st.mode === 'ride' || st.mode === 'air') { if (st.switchStance && st.speed > 1) bump('switch', R.switch + st.speed * dt); else if (!st.switchStance) R.switch = 0; }
    this.stopT = st.speed < 0.8 && st.mode !== 'air' ? this.stopT + dt : 0; if (this.stopT > TASK.stop) R.carve = R.bowl = R.switch = 0; return up;
  }
  /* 正在往上涨、又还没拿到对应动作的任务，给 HUD 显示：{ k, a, n } */
  progress() { let b = null; for (const m of LIVE) if (m.need && m.need.task && !this.got(m)) { const n = m.need.n, a = Math.min(n, Math.floor(this.run[m.need.task] || 0)); if (a >= n * 0.3 && a > (m.need.task === 'switch' ? 20 : 1) && (!b || a / n > b.a / b.n)) b = { k: m.need.task, a, n, id: m.id }; } return b; }
}
