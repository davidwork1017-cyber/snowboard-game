/* 指路：随时给出「下一处值得去的地方」。只看存档、内容表和玩家的位置，不依赖界面。
   目标自动从附近没发现的地点、没滑过的线路、没玩过的活动、没去过的区里挑；纸条指着的地方优先。
   玩家可以按键换一个，也可以在地图上自己定；自己定了目标，这里就不说话。滑过头了不催，悄悄换下一个。
   guide.now = { kind, id, x, z, name, text, dist, show, k }，show 表示这会儿该不该把话显示出来。 */
import { TALES } from './trail.js';
import { REGION_NAMES } from './explore.js';
import { styleName } from './styles.js';
import { t as tr, L, cap } from '../i18n/index.js';
const hyp = Math.hypot, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const GUIDE = { first: 4, gap: 3.5, talk: 8, nudge: 36, nudges: 3, near: 1900, skip: 240, passed: 90 };
/* 方位和远近说成人话 */
export const dirWord = (d) => { const a = Math.abs(d); return a < 0.3 ? '正前方' : a < 1.05 ? (d > 0 ? '右前方' : '左前方') : a < 2.2 ? (d > 0 ? '右手边' : '左手边') : '身后'; };
export const farWord = (m) => (m < 130 ? '一百来米' : m < 180 ? '一百多米' : m < 260 ? '两百来米' : m < 420 ? '三四百米' : m < 650 ? '半公里左右' : m < 900 ? '七八百米' : m < 1300 ? '一公里出头' : m < 1800 ? '一公里半' : '两公里开外');

export class Guide {
  constructor({ content, terrain, data, explorer }) { Object.assign(this, { C: content, T: terrain, data, X: explorer }); this.now = null; this.t = 0; this.wait = GUIDE.first; this.tick = 0; this.skipped = new Map(); this.kinds = []; this.time = 0; this.chain = null; this.on = true; }
  /* 纸条指向的地方，接下来优先去 */
  follow(id) { const p = id && this.C.pois.find((q) => q.id === id); this.chain = p && !this.data.seen[id] ? id : this.chain; }
  /* 换了语言：正说着的话按新语言重说 */
  relang(st) { const n = this.now; if (n) { if (n.kind === 'coach') n.name = tr('ls.coach', { style: styleName(n.id) }); n.text = this.say(n, st, n.n); } this.rs = null; }
  skip() { if (!this.now) return false; this._drop(GUIDE.skip); this.wait = 0.6; return true; }
  _drop(sec) { const n = this.now; if (n) { this.skipped.set(n.key, this.time + sec); if (this.chain === n.id) this.chain = null; } this.now = null; this.wait = GUIDE.gap; }
  /* 所有候选，附上「费劲程度」：远、要爬坡、在身后都算费劲 */
  options(st) {
    const p = st.pos, d = this.data, out = [], yaw = st.look ? st.look.yaw : st.heading || 0, add = (kind, id, q, name, hint, base) => {
      const key = kind + ':' + id; if ((this.skipped.get(key) || 0) > this.time) return; const dx = q.x - p.x, dz = q.z - p.z, dist = hyp(dx, dz); if (dist > GUIDE.near) return; const up = this.T.height(q.x, q.z) - p.y, turn = Math.abs(wrap(Math.atan2(dx, -dz) - yaw));
      out.push({ kind, id, key, x: q.x, z: q.z, name, hint, dist, up, cost: dist + Math.max(0, up - 8) * 9 + (dist > 60 ? Math.max(0, turn - 1.2) * 130 : 0) + base }); };
    /* 还没学的流派排最前，其次是能学到新动作的地方，只推荐一个 */
    const mv = (id) => (id === this.prefer ? -420 : 0), old = (id) => (id === this.prefer ? tr('gd.board') : ''); for (const c of this.C.coaches || []) if (!d.styles || !d.styles[c.style]) add('coach', c.style, c, tr('ls.coach', { style: styleName(c.style) }), '', -900);
    for (const q of this.C.pois) if (!d.seen[q.id] && q.hint) add('poi', q.id, q, null, () => L(q.say || q.hint) + old(q.id), q.id === this.chain ? -700 : (q.kind === 'secret' ? 260 : 0) + mv(q.id));
    const tired = this.kinds.slice(-2).every((k) => k === 'poi') && this.kinds.length > 1 ? -160 : 0;
    for (const a of this.C.activities) if (!d.acts[a.id]) add('act', a.id, a.start, a.name, () => L(a.note || '') + (a.id === this.prefer ? tr('gd.act') : ''), 170 + tired + mv(a.id));
    for (const l of this.C.lines) if (!d.lines[l.id]) add('line', l.id, l.start, l.name, l.note, 190 + tired + (l.diff === 'double' ? 200 : 0));
    return out.sort((a, b) => a.cost - b.cost);
  }
  _pick(st) {
    const p = st.pos, O = this.options(st), b = O[0]; if (b && b.cost < 1500 && b.up < 90) return b;
    /* 滑到底了：最近的缆车 */
    let L = null, ld = 1e9; for (const l of this.C.lifts) { const m = hyp(l.base.x - p.x, l.base.z - p.z), up = this.T.height(l.base.x, l.base.z) - p.y; if (m > 26 && m < 1500 && up < 40 && m + Math.max(0, up) * 9 < ld && !((this.skipped.get('lift:' + l.id) || 0) > this.time)) { ld = m; L = l; } } if (L) return { kind: 'lift', id: L.id, key: 'lift:' + L.id, x: L.base.x, z: L.base.z, name: L.name, dist: ld, up: 0 };
    /* 附近都看过了：换个没去过的区，地图上能直接过去 */
    const q = this.C.pois.find((r) => r.cat && !this.data.regions[r.region] && !((this.skipped.get('area:' + r.id) || 0) > this.time)); if (q) return { kind: 'area', id: q.id, key: 'area:' + q.id, x: q.x, z: q.z, name: q.name, region: q.region, dist: hyp(q.x - p.x, q.z - p.z), up: 0 }; return b && b.cost < 4000 ? b : null;
  }
  say(n, st, again = 0) {
    const dx = n.x - st.pos.x, dz = n.z - st.pos.z, m = hyp(dx, dz), w = dirWord(wrap(Math.atan2(dx, -dz) - (st.look ? st.look.yaw : st.heading || 0))), f = farWord(m), near = m < 70, at = L('{w}{f}', { w, f }), V = { at, w, f, name: n.name, hint: (typeof n.hint === 'function' ? n.hint() : n.hint) || '' }, S = (s) => cap(L(s, V)); // 中文「右前方三四百米」，英文「300 or 400 m ahead to your right」
    if (n.kind === 'area') return L('这一带看得差不多了。{r}还没去过，按 {map} 开地图，雪地车能送到{name}。', { r: REGION_NAMES[n.region], name: n.name });
    if (n.kind === 'lift') return (again ? '' : L('滑到底了。')) + S(near ? '{name}就在{w}，坐上去接着滑。' : '{at}有{name}，坐上去接着滑。');
    if (again) return S(near ? '到了，在{w}找找看。' : n.name ? '{name}在{w}，还有{f}。' : '还有{f}，在{w}。');
    if (n.kind === 'coach') return tr(near ? 'gd.coach.near' : 'gd.coach', { at, dir: L(w), name: n.name, style: styleName(n.id) });
    if (n.kind === 'poi') return S(near ? '就在{w}。{hint}' : '{at}。{hint}');
    if (n.kind === 'line') return S(near ? '{name}的起点就在{w}。{hint}' : '{at}是{name}的起点。{hint}');
    return S(near ? '{name}就在{w}，过去就能玩。{hint}' : '{at}能玩{name}。{hint}');
  }
  step(dt, st, { busy = false, marker = false } = {}, emit) {
    this.time += dt; const p = st.pos, off = !this.on || marker || busy || ['lift', 'crash', 'getup'].includes(st.mode); if (off) { if (this.now) { this.now.show = false; if (marker || !this.on || st.mode === 'lift') { this.now = null; this.wait = GUIDE.gap; } } return; }
    if (!this.now) { if ((this.wait -= dt) > 0) return; const b = this._pick(st); if (!b) { this.wait = 10; return; } this.now = { ...b, near: b.dist, low: p.y, from: p.y, tk: 0, n: 0, show: true, text: '' }; this.now.text = this.say(this.now, st); this.kinds.push(b.kind); if (this.kinds.length > 6) this.kinds.shift(); emit('guide', { id: b.id, target: b.kind, text: this.now.text, first: true }); return; }
    const n = this.now; if (!(this.held && n.show)) n.tk += dt; /* 这句话正被连段得分、解锁卡盖着：停表，露出来再接着说 */ n.dist = hyp(n.x - p.x, n.z - p.z); n.near = Math.min(n.near, n.dist); n.show = n.tk < GUIDE.talk; if ((this.tick -= dt) > 0) return; this.tick = 0.25;
    /* 到了、做过了、滑过头了 */
    const d = this.data, gone = n.kind === 'coach' ? d.styles[n.id] || n.dist < 20 : n.kind === 'poi' ? d.seen[n.id] : n.kind === 'act' ? d.acts[n.id] : n.kind === 'line' ? d.lines[n.id] : false; if (gone) { this.now = null; this.wait = GUIDE.gap; return; } if ((n.kind === 'act' || n.kind === 'line') && n.dist < 26) { this._drop(GUIDE.skip); return; } if (n.kind === 'lift' && n.dist < 30) { this._drop(20); return; } if (n.kind === 'area') { if (n.tk > 30 || d.regions[n.region]) this._drop(GUIDE.skip); return; }
    const up = this.T.height(n.x, n.z) - p.y; if ((up > 45 && n.dist > n.near + 60) || n.dist > n.near + 260) { this._drop(GUIDE.passed); this.wait = 1.5; return; }
    if (n.tk > GUIDE.nudge) { if (++n.n > GUIDE.nudges) { this._drop(GUIDE.skip); return; } n.tk = GUIDE.talk - 5; n.text = this.say(n, st, n.n); n.show = true; emit('guide', { id: n.id, target: n.kind, text: n.text, first: false }); }
  }
  /* 活动进行中：半天没进展就说一声下一道门、下一个跳台在哪 */
  run(dt, st, a, emit) {
    /* 自由式没有下一道门：二十来秒没得分就提一句，剩十秒也说一声 */
    if (a && a.left !== null && a.phase !== 'armed') {
      const k = a.id + '~' + a.score; if (a.id !== this.fk0 || a.time < (this.ft0 || 0)) this.fEnd = false; this.fk0 = a.id; this.ft0 = a.time; if (k !== this.rk) { this.rk = k; this.rt = 0; } this.rt += dt; if (this.rs && (this.rs.t -= dt) <= 0) this.rs = null; let s = ''; if (a.left < 10 && a.left > 0 && !this.fEnd) { this.fEnd = true; s = tr('gd.last'); } else if (this.rt > 18 && a.left > 14) { this.rt = 0; s = a.kind === 'link' ? tr('gd.link') : a.score > 0 ? tr('gd.mix') : tr('gd.press'); }
      if (s) { this.rs = { kind: 'run', show: true, t: 5, x: st.pos.x, z: st.pos.z, dist: 0, text: s }; emit('guide', { target: 'run', text: s }); } return this.rs;
    }
    if (!a || !a.target) { this.rk = null; return this.rs = null; } const k = a.id + a.phase + a.gate + '/' + a.jumps; if (k !== this.rk) { this.rk = k; this.rt = 0; this.rs = null; } this.rt += dt; if (this.rs && (this.rs.t -= dt) <= 0) this.rs = null; if (this.rt < 20) return this.rs; this.rt = 0;
    const dx = a.target.x - st.pos.x, dz = a.target.z - st.pos.z, m = hyp(dx, dz), w = dirWord(wrap(Math.atan2(dx, -dz) - (st.look ? st.look.yaw : st.heading || 0))); if (m < 25) return null; this.rs = { kind: 'run', show: true, t: 6, x: a.target.x, z: a.target.z, dist: m, text: L(a.kind === 'bigair' ? '下一个跳台在{w}，{f}。' : a.kind === 'cliff' ? '起跳的地方在{w}，{f}。' : '下一道门在{w}，{f}。', { w, f: farWord(m) }) }; emit('guide', { target: 'run', text: this.rs.text }); return this.rs;
  }
  /* 当前目标，给指南针和画面上的标记用 */
  get mark() { const n = this.now; return n && n.kind !== 'area' ? { kind: 'goal', id: n.id, type: n.kind === 'poi' ? (this.C.pois.find((q) => q.id === n.id) || {}).kind : n.kind, x: n.x, z: n.z, name: n.name || '' } : null; }
}
export const taleOf = (id) => TALES[id] || null;
/* 纸条的正文，落款另外画 */
export const taleText = (t) => L(t.text).replace(/\s*(老秦|Old Qin)$/, '');
