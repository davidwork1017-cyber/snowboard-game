/* 滑行时的界面。平时只有速度和指南针，站着不动就淡掉；其余都是用得上才出现，过一会自己走。
   每帧只改变化了的内容，避免无谓的重排。 */
import { GuideGate } from './guidegate.js';
import { LowBar, markBusy, footBox } from './lowbar.js';
import { RARE } from '../game/tryspot.js';
import { h, put, swap, icon, diff, medal, clock, delta, speed, UNITS, dist, int, ago } from './dom.js';
import { taleText } from '../game/guide.js';
import { byTime } from '../game/activities.js';
import { renamed } from '../game/tricks.js';
import { REGION_NAMES } from '../game/explore.js';
import { KIND, ACT, DIFF } from '../game/content.js';
import { canRetry, retryKey, eDoes } from './ekey.js';
import { Prompts, ComboView, UnlockCard } from './prompt.js';
import { STYLES, MOVE, EXTRAS, moveName, moveWhat, styleName } from '../game/styles.js';
import { t as tr, L as lx, cap } from '../i18n/index.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), DEG = 180 / Math.PI;
const txt = (e, s) => { if (e._t !== s) { e._t = s; e.textContent = s; } }, vis = (e, on) => { if (e._v !== on) { e._v = on; e.classList.toggle('on', on); } };
/* 画面上的目标标记离人多近就不画、多远开始淡 */
const WP = { near: 45, far: 1600 };
const SPAN = 100; // 指南针一眼能看到的角度

export class Hud {
  constructor(ui) {
    this.ui = ui; this.idle = 0; this.q = []; this.feed = []; const T = (this.el = h('div.hud'));
    this.spd = h('b', '0'); this.unit = h('span'); this.sub = h('div.sub'); this.speedo = h('div.speed', h('div.v', this.spd, this.unit), this.sub);
    this.strip = h('div.cp-s'); this.marks = h('div.cp-m'); this.goal = h('div.cp-g'); this.comp = h('div.compass', h('div.cp-w', this.strip, this.marks), h('i.cp-c'), this.goal); this._strip();
    this.run = h('div.run'); this.tip = h('div.tip', { role: 'status' }); this.offer = h('button.offer', { type: 'button', onclick: () => ui.act('interact') }); this.big = h('div.big', { role: 'status' }); this.qp = new Prompts(ui); this.combo = new ComboView(ui); this.un = new UnlockCard(ui); this.les = h('div.les', { role: 'status' }); this.wk = h('div.wk'); this.stk = h('span'); this.stn = h('span.pg2'); this.stl = h('button.stl', { type: 'button', tabindex: '-1', onclick: () => ui.act('style') }, h('span', (this.stt = h('b')), this.stn), this.stk); this.side = h('div.feed', { role: 'status' }); this.lift = h('div.lift'); this.rw = h('div.rw'); this.fall = h('div.fall'); this.guide = h('div.guide', { role: 'status' }); this.paper = h('div.paper'); this.pt = 0; this.wpd = h('span'); this.wp = h('div.wp', h('i'), this.wpd); this.res = h('div.res', { role: 'status' }); put(T, [h('i.scrim.a'), h('i.scrim.b'), this.wp, this.speedo, this.comp, this.guide, this.paper, this.run, this.res, this.big, this.combo.el, this.un.el, this.side, this.stl, this.les, (this.lowEl = h('div.low', this.tip, this.wk, this.offer, this.lift, this.fall, this.rw))]); T.append(this.qp.el); this.pool = [];
  }
  _strip() { const N = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'], o = []; for (let k = -1; k <= 1; k++) for (let a = 0; a < 360; a += 15) { const n = a % 45 === 0; o.push(h('i' + (n ? (a % 90 ? '.n.s' : '.n') : ''), { style: { left: `${(a + k * 360) / SPAN * 100}%` } }, n ? N[a / 45] : '')); } swap(this.strip, o); }
  /* 按键名的写法统一：{动作} → 键帽 */
  keys(s) { const out = []; for (const p of lx(s).split(/(\{\w+\})/)) { const m = /^\{(\w+)\}$/.exec(p); if (!m) out.push(p.trim()); else { const l = this.ui.input.label(m[1]); out.push(...(this.ui.input.device === 'key' && m[1] === 'steer' ? l.split(' ') : [l]).map((k) => h('kbd', k))); } } return out.filter((x) => x !== ''); }

  /* 可点的东西前面的键帽：触屏上按钮自己就能点，不写 */
  cap(a) { return this.ui.input.device === 'touch' ? '' : this.keys(`{${a}}`); }

  /* ---------- 事件 → 界面 ---------- */
  event(e) { this.src = e; this._event(e); this.src = null; }
  _event(e) {
    const ui = this.ui, A = ui.adv; switch (e.type) {
      case 'discover': this.title({ kind: h('p.k', icon(e.poi.kind), cap(lx(KIND[e.poi.kind])), h('i'), lx(REGION_NAMES[e.poi.region]) + ` ${e.region.have} / ${e.region.of}`), name: e.poi.name, note: e.poi.note, more: !e.tale && e.clues.length ? [h('b', '附近'), e.clues[0].hint] : null, t: e.tale ? 5.5 : 7 }); if (e.tale) { this.pt = 12; this._paper(e.tale); this._re(this.paper); } break;
      case 'regionDone': this.title({ kind: h('p.k', icon('peak'), '这一带走遍了'), name: e.name, t: 5 }); break;
      case 'invite': this.push('inv', h('span', e.kind === 'line' ? '线路' : ACT[e.kind]), h('b', e.name), h('p.iv', e.text)); break;
      case 'edge': this.push('b', h('span', '前面起雾了，再往外没有路，往回滑吧')); break;
      case 'talk': this.say = { s: e.text, t: 8 }; break;
      case 'there': this.push('there', h('span', '到了，标记已经收起来')); break;
      case 'region': if (e.first) this.title({ name: e.name, t: 3.6, region: true }); else this.sub0 = { t: lx(e.name), left: 4 }; break;
      case 'unlock': if (e.move) { const m = e.move, ok = A.styles.learned(m.style); this.un.add({ src: e,  kind: tr('un.move') + ' · ' + styleName(m.style), key: this.qp.label(m.slot), slot: m.slot, name: moveName(m.id), note: ok ? tr(RARE.has(m.id) ? 'un.when.high' : m.kind === 'air' ? 'un.when.air' : 'un.when.ground') : tr('un.later', { style: styleName(m.style) }) }); break; } this.push(e.type, e.slot || !e.slotName ? h('span', '拿到') : null, h('b', e.slotName ? `${lx(e.slotName)} · ${lx(e.name)}` : e.name)); break;
      case 'lineOn': this.lineFlash = 3; break;
      case 'lineDone': this.result({ glyph: diff(e.line.diff), kind: DIFF[e.line.diff].name, name: e.name, grade: e.grade, main: clock(e.time, 1), best: e.best && !e.first, prev: e.prev ? lx('{n} 秒', { n: delta(e.time - e.prev.time) }) : null, better: e.valid && e.prev && e.time < e.prev.time, note: e.valid ? null : '倒带过，不计入最佳', rows: [['最高速度', `${speed(e.top, ui.units)} ${UNITS[ui.units][0]}`], ['最长滞空', lx('{n} 秒', { n: e.air.toFixed(1) })], ['得分', int(e.score)]], retry: () => ui.travel(() => A.toLine(e.id), e.name) }); break;
      case 'result': { const t = byTime(e.kind), k = t ? 'time' : 'score', p = e.prev; const rows = []; if (e.missed !== undefined) rows.push(['漏门', e.missed ? lx('{n} 个，加 {s} 秒', { n: e.missed, s: (e.time - e.raw).toFixed(0) }) : '没有']); if (e.kind === 'trees') rows.push(['贴树', int(e.trees || 0)]); if (e.drop) rows.push(['落差', lx('{n} 米', { n: e.drop.toFixed(1) })]); if (e.jumps) for (const j of e.jumps.slice(0, 3)) rows.push([renamed(j.name), int(j.pts)]); if (e.crashes) rows.push(['摔倒', lx('{n} 次', { n: e.crashes })]); const v = t ? clock(e.time, 1) : int(e.score); this.result({ glyph: icon(e.kind), kind: e.kindName, name: e.name, grade: e.grade, main: v, unit: t ? '' : '分', best: e.best && !!p, prev: p && p[k] !== undefined ? (t ? lx('{n} 秒', { n: delta(e.time - p.time) }) : lx('{n} 分', { n: (e.score >= p.score ? '+' : '−') + int(Math.abs(e.score - p.score)) })) : null, better: e.valid !== false && p && (t ? e.time < p.time : e.score > p.score), note: e.valid === false ? '倒带过，不计入最佳' : e.cap === 2 ? lx('漏了 {n} 道门，最多银牌', { n: e.missed }) : e.cap ? lx('漏了 {n} 道门，最多铜牌', { n: e.missed }) : null, rows, retry: () => ui.retry() }); break; }
      case 'ready': this.flash = null; break;
      case 'go': this.cp(lx('出发')); break;
      case 'gate': break;
      case 'miss': this.cp(lx('漏门 +{n} 秒', { n: e.penalty }), 'bad'); break;
      case 'near': this.cp(lx('贴树 {n}', { n: e.n }), 'good'); break;
      case 'drop': this.cp(e.pts ? lx('落差 {n} 米', { n: e.drop.toFixed(1) }) : lx('没站住'), e.pts ? 'good' : 'bad'); break;
      case 'hit': this.cp(`${renamed(e.name)} +${e.pts}` + (e.chain > 1 ? `  ×${e.mult}` : ''), 'good'); break;
      case 'lineCp': if (e.delta !== undefined) this.cp(delta(e.delta), e.delta <= 0 ? 'good' : 'bad'); break;
      case 'abort': this.push('abort', h('span', e.why === 'quit' ? '已退出活动' : e.why)); break;
      case 'trick': if (e.score >= 60 || e.style) this.combo.trick(e, A.game.combo.n ? { count: A.game.combo.n, mult: A.game.combo.mult, points: A.game.combo.pts } : { count: 1, mult: 1, points: e.score }); break;
      case 'comboBank': this.combo.bank(e); break;
      case 'comboLost': this.combo.drop(); break;
      case 'schoolGood': this.lg = 1.1; break;
      case 'schoolDone': this.un.add({ src: e,  kind: e.style ? tr('un.style') : tr('ls.title'), name: e.style ? styleName(e.style) : tr('ls.done'), note: e.style ? lx(STYLES[e.style].line) : tr('ls.donesub') }); break;
      case 'style': this.stF = 4; break;
      case 'coach': if (ui.set.tips && !A.hud.lesson && A.sim.state.mode !== 'crash') this.coach = { s: e.text, t: 5 }; break;
      case 'crash': this.fallT = 0; this.fell = true; break;
      case 'stuck': this.coach = { s: '卡住了？按 {pause}，选「回安全点」', t: 5 }; break;
      case 'bounds': this.push('b', h('span', '再往外就下山了，已经送你回来')); break;
      case 'rescue': this.push('b', h('span', '送你回到了安全点')); break;
    }
  }
  styleName(s) { return styleName(s); }
  moveName(id) { return moveName(id); }
  /* 「F 步行」「F 上板」：真卡住才说；走到能滑的下坡时说上板。用过三次以后晚一点、淡一点。爬了 10 秒没上去，提示回安全点 */
  _walk(dt, st, inp) {
    if (st.hint === 'safe') return 'safe'; const hike = st.mode === 'hike', n = this.ui.adv.data.school.walk || 0, ride = ['ride', 'skate'].includes(st.mode), a = this.wkP;
    /* 真卡住：按着往前，一直没离开原地 6 米。快过 8 公里/时就是滑起来了，马上收掉 */
    if (!ride || !a) { this.wkP = { x: st.pos.x, z: st.pos.z }; this.wkT = this.wkI = 0; } else if (Math.hypot(st.pos.x - a.x, st.pos.z - a.z) > 6) { this.wkP = { x: st.pos.x, z: st.pos.z }; this.wkT = st.speed > 3.5 ? 0 : this.wkT * 0.5; /* 沟比 6 米长一点，慢慢荡过去的不从头计时 */ }
    else if (inp && inp.crouch > 0.5) { this.wkT += dt; this.wkI = 0; } else { this.wkI = (this.wkI || 0) + dt; if (this.wkI > 3 && st.speed > 0.6) this.wkT = 0; else if (this.wkT > 0 && this.wkI < 1.2) this.wkT += dt; /* 按着按着松一下手，照样计时 */ }
    this.wbT = hike && st.hint === 'board' ? (this.wbT || 0) + dt : 0;
    if (hike) { this.wkA = 0; return this.wbT > (n > 3 ? 2.5 : 0.6) && (n <= 3 || this.wbT < 7) ? 'board' : ''; }
    /* 沟里来回荡的人停不下来，所以只要不快就亮，不等他停。速度在门槛上下晃会闪，亮了至少留半秒 */
    const lit = this.wkA > 0, want = ride && st.speed <= 2.2 && this.wkT > (st.hint === 'walk' ? 2 : n > 3 ? 3 : 2.5) && (n <= 3 || this.wkT < 12);
    this.wkA = want || (lit && ride && this.wkA < 0.52) ? (this.wkA || 0) + dt : 0; return this.wkA > 0 ? 'walk' : '';
  }
  /* 换语言：摆着的和排着队的都按原来那件事重做一遍，时间接着走 */
  lang() {
    const un = this.un, again = (o) => { if (!o || !o.src) return o; const K = { q: this.q, feed: this.feed, pt: this.pt, rs: this.rs, uq: un.q, fell: this.fell }; this.q = []; this.feed = []; un.q = []; this.event(o.src); const r = this.q[0] || this.feed[0] || un.q[0] || (this.rs !== K.rs ? this.rs : null) || o; Object.assign(this, { q: K.q, feed: K.feed, pt: K.pt, rs: K.rs, fell: K.fell }); un.q = K.uq; return r; };
    const now = this.now, rs = this.rs, fd = this.fd; this.q = this.q.map(again); this.feed = this.feed.map(again); un.q = un.q.map(again); if (now) { this.now = { ...again(now), t: now.t, on: now.on }; this._big(this.now); } if (rs) this.rs = { ...again(rs), t: rs.t }; if (fd) { this.fd = { ...again(fd), t: fd.t }; swap(this.side, this.fd.c); } if (un.showing && un.o) un._fill(again(un.o)); this.combo.lang(); if (this.tale) this._paper(this.tale);
    Object.assign(this, { ok: null, tk0: null, flash: null, sub0: null, rk: null, lk0: null, sk0: null, wk0: null, gt: null, fk: null, mt: 0 }); this.qp.s.Q.key = this.qp.s.E.key = '';
  }
  pressed(k) { this.qp.pressed(k); }
  _re(e) { e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); }
  _paper(q) { this.tale = q; swap(this.paper, h('p', taleText(q)), h('p.sg', '老秦')); }
  _big(o) { this.big.classList.toggle('rg', !!o.region); swap(this.big, o.kind || null, h('h2', o.name), o.note ? h('p.t', o.note) : null, o.more ? h('p.c', o.more) : null); }
  title(o) { o.src = this.src; this.q.push(o); if (this.q.length > 3) this.q.splice(1, 1); }
  push(k, ...c) { this.feed.push({ c, t: 4.6, src: this.src }); if (this.feed.length > 5) this.feed.shift(); }
  cp(s, c = '') { this.flash = { s, c, t: 1.7 }; }
  result(o) { this.rs = { ...o, t: 11, src: this.src }; swap(this.res, h('p.k', o.glyph, o.kind), h('p.n', o.name), h('div.m', h('b', o.main), o.unit ? h('span', o.unit) : null, medal(o.grade)), o.best || o.prev ? h('p.d' + (o.better || o.best ? '.up' : ''), o.best ? '新纪录 ' : '比最佳 ', o.prev || '') : null, h('dl', o.rows.map((r) => h('div', h('dt', r[0]), h('dd', r[1])))), o.note ? h('p.nt', o.note) : null, o.retry ? (this.rtb = h('button.rt', { type: 'button', hidden: !this.canE, onclick: () => this.retry() }, this.cap('act2'), '再来一次')) : null); this._re(this.res); }
  retry() { const r = this.rs; if (!r || !r.retry || !canRetry(this.ui.adv.sim.state.mode, this.ui.moving)) return false; this.rs = null; r.retry(); return true; }

  /* 现在画面上写的 E 是哪件事，按 E 时照这个做 */
  get eNow() { return eDoes({ prompt: this.qp.s.E.o, offer: this.offer._v, retry: this.canE && this.ui.input.device !== 'touch' }); }

  /* ---------- 每帧 ---------- */
  frame(dt, live) {
    const ui = this.ui, A = ui.adv, H = A.hud, st = A.sim.state, S = ui.set, full = S.hud === 'full', off = S.hud === 'off', touch = ui.input.device === 'touch'; this.idle = st.speed < 0.7 && !['air', 'lift'].includes(st.mode) ? this.idle + dt : 0; const calm = this.idle > 3 && !full;
    vis(this.el, live); if (!live) return; const L = H.lift, busy = !!H.act || !!H.line;
    /* 速度：静止淡出；徒步和坐缆车时不显示 */
    vis(this.speedo, !off && (full || (!calm && !L && st.mode !== 'hike'))); txt(this.spd, String(speed(st.speed, ui.units))); txt(this.unit, UNITS[ui.units][0]); if (this.sub0 && (this.sub0.left -= dt) <= 0) this.sub0 = null; txt(this.sub, full ? lx('海拔 {n} 米', { n: int(st.pos.y) }) + '  ' + lx(H.region) : this.sub0 ? this.sub0.t : '');
    this._compass(dt, H, st, off || (calm && this.idle > 7 && !A.data.marker) || ui.rewinding);
    this._guide(dt, H, st, off, ui.rewinding);
    /* 正在进行的活动或线路 */
    vis(this.run, !off && busy && !this.rs); if (busy) this._run(H, dt);
    if (this.rs && ((this.rs.t -= dt) <= 0 || (H.act && this.rs.t < 10))) this.rs = null; vis(this.res, !!this.rs && !off);
    /* 「再来一次」只在按了真能重来时出现；触屏上直接点，不占 E，滑着也能点 */ this.canE = touch ? !!this.rs && canRetry(st.mode, ui.moving) : retryKey({ card: this.res._v && this.rs.retry, offer: H.offer, mode: st.mode, moving: ui.moving, speed: st.speed, was: this.canE }); if (this.rs && this.rtb && this.rtb.hidden === this.canE) this.rtb.hidden = !this.canE;
    /* 大标题：一次一个。指路的话刚出来不到 1.2 秒，先让人看完 */
    if (!this.now && !this.un.showing && !this.combo.on && !(this.gate && this.gate.fresh) && this.q.length && st.mode !== 'air') { const o = (this.now = this.q.shift()); this._big(o); this._re(this.big); } if (this.now && !this.un.showing && (this.now.on = (this.now.on || 0) + dt, this.now.t -= dt * (this.q.length ? 1.6 : 1)) <= (this.q.length && this.now.on > 2.4 ? 9 : 0)) this.now = null; /* 后面又来了一个地方：这个看过两秒多就换，别过了第二块牌还写着第一块 */
    const cb = A.game.combo; this.combo.frame(dt, { count: cb.n, left: cb.n ? cb.left / 4.5 : 0 }, off || ui.rewinding || this.un.busy /* 解锁卡在的两三秒，得分让位，等卡淡完再回来；分照算 */); this.uw = this.combo.on && this.un.q.length ? (this.uw || 0) + dt : 0; this.un.frame(dt, st, ui.rewinding || this.combo.pfT > 0 || (this.combo.on && this.uw < 6) /* 等连段收了再出，免得两样叠在人头上；一直连着就只等 6 秒 */); vis(this.big, !!this.now && !this.combo.on && !this.un.showing && !ui.rewinding && !H.school);
    this.qp.frame(dt, st, live && st.mode !== 'hike' && !this.wk._v); /* 走路、上下板时，还有步行提示亮着时，动作提示让位 */ this._style(dt, st, off, ui.rewinding);
    if (this.feed.length && !this.fd) { this.fd = this.feed.shift(); swap(this.side, this.fd.c); this._re(this.side); } if (this.fd && (this.fd.t -= dt * (this.feed.length ? 1.8 : 1)) <= 0) this.fd = null; vis(this.side, !!this.fd);
    /* 下方一条：倒带 > 摔倒 > 缆车 > 可做的事 > 上手提示 */
    if (st.mode === 'crash' || st.mode === 'getup') this.fallT = (this.fallT || 0) + dt; else if (this.fell) { this.fell = false; } const rw = ui.rewinding, fall = !rw && this.fell && this.fallT > 1.1, of = !rw && !fall && !L && !H.moving && H.offer; vis(this.rw, rw); if (rw) this._rw(); vis(this.fall, !!fall && !off); if (fall && this.fk !== ui.input.device) { this.fk = ui.input.device; swap(this.fall, h('button', { type: 'button', 'data-hold': 'rewind' }, this.cap('rewind'), '按住倒带')); }
    vis(this.lift, !rw && !!L); if (L) this._lift(L, touch); /* 冲跳台太快：马上要用，排在邀请和上手提示前面，Q / E 提示亮着也照出 */ const fast = !!st.fast && !H.school && ui.set.tips !== false; const ok = of ? (of.type === 'lift' ? 'l' + of.lift.id : of.type === 'coach' ? 'c' + of.coach.style : 'a' + of.act.id) + ui.input.device : ''; if (ok && ok !== this.ok) swap(this.offer, touch ? '' : h('span.pr', '按', this.cap('interact')), of.type === 'lift' ? h('span', h('b', lx('坐{name}', { name: of.lift.name }))) : of.type === 'coach' ? h('span', h('b', tr('ls.offer', { style: styleName(of.coach.style) })), h('em', tr('ls.offersub'))) : h('span', h('b', of.act.name), h('em', ACT[of.act.kind], h('i'), of.best ? lx('最佳 {v}', { v: ui.actBest(of.act, of.best) }) : this.keys(of.act.note)))); if (ok) this.ok = ok; /* 邀请和 E 提示抢同一个键：画面上只留一个 E。等 E 静下来 0.8 秒再出，不跟着闪 */ this.oq = ok && !this.qp.s.E.o ? (this.oq || 0) + dt : 0; vis(this.offer, !fast && this.oq > (of && of.type !== 'lift' && st.speed > 2 && !this.offer._v ? 0.8 : 0)); if (of && of.type === 'act' && this.offer._v) A.offerSeen(dt);
    if (this.coach && (this.coach.t -= dt) <= 0) this.coach = null; const sc = H.school, les = sc && !rw && !fall && !L; if (sc) { if (this.lg > 0) this.lg -= dt; const good = sc.phase === 'good', s = good ? tr(sc.eased ? 'ls.later' : 'ls.good') : tr(sc.fix || ui.schoolText(sc)), k = s + sc.i + good + ui.input.device; if (k !== this.lk0) { this.lk0 = k; swap(this.les, h('p.ls1', good ? s : this.keys(s)), h('p.ls2', tr('ls.step', { i: sc.i + 1, n: sc.n }))); this.les.classList.toggle('ok', good); } } vis(this.les, !!les); const ls = fast ? '太快，按住 {brake} 慢一点' : sc ? '' : H.lesson && !['lift', 'liftlook'].includes(H.lesson.id) ? H.lesson.text : this.coach ? this.coach.s : '', tk = ls + ui.input.device, on = !!ls && (fast || !this.qp.lead) && !rw && !fall && (fast || !ok) && !L && (fast || this.tip._v && tk === this.tk0 || !this.paper._v && !this.combo.live); if (ls && tk !== this.tk0) { this.tk0 = tk; swap(this.tip, this.keys(ls)); } vis(this.tip, on);
    const wm = this._walk(dt, st, ui.input.out), safe = wm === 'safe', wo = !!wm && !off && (safe || (!on && !les && !touch)) && !ok && !rw && !fall && !L, wq = wo ? wm + ui.input.device + ui.input.label(safe ? 'pause' : 'walk') /* 改了键，提示跟着变 */ : ''; if (wo && this.wk0 !== wq) { this.wk0 = wq; swap(this.wk, safe ? h('button', { type: 'button', onclick: () => ui.act('safe') }, touch ? tr('wk.safet') : [this.cap('pause'), tr('wk.safe')]) : [this.cap('walk'), h('span', tr('wk.' + wm))]); this.wk.classList.toggle('dim', !safe && (A.data.school.walk || 0) > 3); } vis(this.wk, wo); if (wo) { if (this.qp.any) this.qp.frame(0, st, false); if (safe) { vis(this.tip, false); vis(this.les, false); } }
    /* 解锁卡上的键帽：同一个键正写在别处时先收起，名字照留 */ const uk = this.un.showing && this.un.o ? this.un.o.slot : ''; this.un.el.classList.toggle('nk', uk === 'E' ? !!this.eNow : uk === 'Q' && !!this.qp.s.Q.o);
    this.lowBar ||= new LowBar(this.lowEl, [this.spd.parentElement, this.stl]); this.lowBar.frame(dt, () => this._feet(st), (this.lu ||= parseFloat(getComputedStyle(this.ui.root).fontSize) || 15));
  }
  /* 角落的流派名：平时只有名字，刚换上时多写一行 Q / E 是什么 */
  _style(dt, st, off, rw) { const A = this.ui.adv, s = A.styles.loan || A.data.style, k = s + this.ui.input.device + A.styles.count()[0] + A.school.on; if (this.stF > 0) this.stF -= dt; if (k !== this.sk0) { this.sk0 = k; txt(this.stt, styleName(s)); swap(this.stk, Object.keys(A.data.styles).length > 1 && !A.school.on /* 上课时不能换，就不写键 */ ? this.cap('style') : ''); txt(this.stn, lx(STYLES[s].line)); } vis(this.stl, !off && !rw && st.mode !== 'lift' && (this.idle < 7 || this.stF > 0)); this.stn.hidden = !(this.stF > 0); }
  /* 指路的话写在指南针下面，几秒后自己收起；目标在画面里时，那个方向上有个小点 */
  _guide(dt, H, st, off, rw) {
    /* 纸条只在闲着滑的时候看：来了大提示、在连动作、出地名时先收起来，静下来 1.2 秒再接着看完。一直静不下来就算了，地图里能重读 */ const pw = this.pt > 0 && !off && !rw && !H.act && !H.school; this.pq = this.qp.lead || this.combo.on || this.now || this.un.showing || this.offer._v || st.mode === 'air' ? 0 : (this.pq || 0) + dt; const pn = pw && this.pq > (this.paper._v ? 0 : 1.2) && (this.paper._v || !(this.tip._v || this.offer._v || this.wk._v)); if (pn) this.pt -= dt; else if (this.pt > 0 && !H.school) this.pt -= pw ? dt * 0.2 : dt; vis(this.paper, pn); const tc = this.ui.input.device === 'touch' && !!this.now; /* 手机上地名和指路的话挤在一处，等地名收了再说 */ if (this.say && !tc && (this.say.t -= dt) <= 0) this.say = null; const g = H.guide, s = this.say ? this.say.s : g && g.show ? g.text : ''; const on = (this.gate ||= new GuideGate()).frame(dt, { want: !!s, combo: this.combo.on, block: this.un.showing || !!(this.now && !this.now.region) || tc, off: off || rw }); if (s && s + this.ui.input.device !== this.gt) { this.gt = s + this.ui.input.device; swap(this.guide, h('p', this.keys(s))); this._re(this.guide); } vis(this.guide, on); this.ui.adv.guide.held = !!(g && g.show && !this.say && !on); this.goal.style.opacity = on ? '0' : '';
    const m = H.act ? null : this.ui.adv.data.marker ? { ...this.ui.adv.data.marker, own: 1 } : g && g.kind !== 'area' ? g : null, w = this.wp; let q = null, d = 0; if (m && !off && !rw && st.mode !== 'lift' && this.ui.host.project) { d = Math.hypot(m.x - st.pos.x, m.z - st.pos.z); if (d > WP.near) q = this.ui.host.project(m.x, m.z); } const show = !!q && q.on && (m.own || g.show || st.speed < 3 || d < 260); if (q && ((this.combo.on || this.now || this.un.showing) ? markBusy(q.x, q.y, innerWidth, innerHeight) : H.school && markBusy(q.x, q.y, innerWidth, innerHeight, 0.27))) this.wpH = 0.6; else this.wpH = Math.max(0, (this.wpH || 0) - dt); /* 让开后至少隔 0.6 秒再出来，两个动作之间不闪 */ vis(w, show && !this.wpH); if (q && (show || w._v)) { w.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`; txt(this.wpd, dist(d)); w.style.setProperty('--o', String(clamp((d - WP.near) / 30, 0, 1) * (q.hid ? 0.55 : 1))); }
  }
  /* 板子在屏幕上的位置和占的宽度；第一人称没有 */
  _feet(st) { const pr = this.ui.host.project; if (!pr || this.ui.set.view === 'first' || !st.pos) return null; const a = pr(st.pos.x, st.pos.z, st.pos.y), c = st.com || st.pos, b = pr(c.x, c.z, st.pos.y + 0.8); if (!(a.d < 30) || a.y < innerHeight * 0.3) return null; const T = this.ui.adv.T, k = Math.sin(st.heading || 0) * 0.75, m = -Math.cos(st.heading || 0) * 0.75, e = [1, -1].map((q) => pr(st.pos.x + k * q, st.pos.z + m * q, T ? T.height(st.pos.x + k * q, st.pos.z + m * q) : st.pos.y)); return footBox(a, Math.abs(a.y - b.y), e); }
  _run(H, dt) {
    const a = H.act, l = H.line, key = a ? 'a' + a.id + a.phase : 'l' + l.id; if (key !== this.rk) { this.rk = key; const t = (this.rt = h('b')), n = (this.rn = h('span.g')), f = (this.rf = h('span.f')); swap(this.run, a ? h('p.k', icon(a.kind), a.name) : h('p.k', diff(l.diff), l.name), h('div.m', t, f), n, (this.rb = h('i.pb'))); }
    if (a) { const go = a.phase !== 'armed', big = a.kind === 'bigair', n = big ? Math.min(3, a.gates) : a.gates, i = big ? a.jumps : a.gate; txt(this.rt, !go ? lx('准备') : a.left !== null ? clock(a.left, 1) : a.kind === 'gates' || a.kind === 'trees' ? clock(a.time, 1) : int(a.score)); txt(this.rn, !go ? a.left !== null || ['gates', 'trees'].includes(a.kind) ? lx('往下滑就开始计时') : lx('往下滑就开始') : a.left !== null ? int(a.score) + tr('ac.pts') + (a.chain > 1 ? '  ' + tr('q.combo', { n: a.chain }) : '') : big ? lx('第 {i} 跳，共 {n} 跳', { i: Math.min(i + 1, n), n }) : a.kind === 'cliff' ? lx('找到边缘，跳下去') : a.kind === 'pipe' ? (a.chain ? lx('连着 {n} 个  下一个 ×{m}', { n: a.chain, m: Math.min(3, 1 + 0.25 * a.chain) }) : lx('上墙，做一个动作')) : `${Math.min(i, n)} / ${n}` + (a.kind === 'trees' && a.trees ? '  ' + lx('贴树 {n}', { n: a.trees }) : '')); this.rb.style.setProperty('--k', go && n ? i / n : 0); } else { txt(this.rt, clock(l.t, 1)); txt(this.rn, l.valid ? '' : lx('倒带过，这趟不计最佳')); this.rb.style.setProperty('--k', l.k); }
    if (this.flash) { this.flash.t -= dt; txt(this.rf, this.flash.s); this.rf.className = 'f on ' + this.flash.c; if (this.flash.t <= 0) { this.flash = null; this.rf.className = 'f'; } } else if (this.rf.className !== 'f') this.rf.className = 'f';
  }
  _lift(L, touch) { if (!this.lk || this.lk !== this.ui.input.device) { this.lk = this.ui.input.device; const l = this.ui.adv.C.lifts.find((q) => q.id === this.ui.adv.sim.S.lift.id) || {}; swap(this.lift, h('p', h('b', l.name || '缆车'), (this.lt = h('span'))), h('div.ln', (this.lb = h('i'))), h('button', { type: 'button', 'data-hold': 'jump' }, this.cap('jump'), '按住直接到顶')); } this.lb.style.width = L.k * 100 + '%'; txt(this.lt, lx('还有{t}', { t: ago(L.left / 60) })); this.lift.style.setProperty('--h', this.ui.skip || 0); }
  _rw() { const u = this.ui, g = (u.adv.rewinding || 0).toFixed(1), left = u.rwLeft / 12; if (!this.rwb) swap(this.rw, h('p', icon('rewind'), (this.rwt = h('b'))), h('div.ln', (this.rwb = h('i')))); txt(this.rwt, '−' + lx('{n} 秒', { n: g })); this.rwb.style.width = clamp(left, 0, 1) * 100 + '%'; vis(this.rwb, left > 0.02); }

  /* 指南针：一条刻度，标记按方位排开；远的淡、近的实，出了视野贴边 */
  _compass(dt, H, st, hide) {
    this.lq = this.les._v ? 0 : (this.lq ?? 9) + dt; vis(this.comp, !hide && !H.school && this.lq > 0.6 /* 上课时顶上让给课的说明，板子前面就空出来了；下课时等「做到了」淡完再出，不和目标名叠在一起 */); if (hide) return; const yaw = this.ui.host.yaw ? this.ui.host.yaw() : H.heading || 0, W = this.cw || (this.cw = this.comp.offsetWidth) || 400 /* 还没显示时量不到，先用着，不记下来 */, deg = ((yaw * DEG) % 360 + 360) % 360; this.strip.style.transform = `translateX(${(-deg / SPAN + 0.5) * W}px)`; const A = this.ui.adv, ex = []; if (H.gateMark) { const g = H.gateMark, dx = g.x - st.pos.x, dz = g.z - st.pos.z; ex.push({ ...g, dist: Math.hypot(dx, dz), yaw: Math.atan2(dx, -dz) }); }
    if ((this.mt = (this.mt || 0) - dt) <= 0) { this.mt = 0.2; const ty = A.tryAt, gm = !A.data.marker && (ty ? { kind: 'goal', id: 'try', x: ty.x, z: ty.z, name: tr('gd.try', { name: moveName(ty.id) }) } : A.guide.mark); this.ml = [...(gm ? [gm] : []), ...A.explorer.marks(st.pos).filter((m) => !gm || m.id !== gm.id)].slice(0, 9); } const list = [...ex, ...(H.act ? [] : this.ml || [])].map((m) => ({ ...m, yaw: Math.atan2(m.x - st.pos.x, -(m.z - st.pos.z)), dist: Math.hypot(m.x - st.pos.x, m.z - st.pos.z) })); let c = null, cd = 9; const seen = new Set();
    list.forEach((m, i) => { let e = this.pool[i]; if (!e) { e = this.pool[i] = h('span.mk'); this.marks.append(e); } const k = m.kind + (m.type || '') + (m.id || ''); if (e._k !== k) { e._k = k; e.className = 'mk ' + m.kind; swap(e, m.kind === 'poi' ? icon(m.type) : m.kind === 'lift' ? icon('lift') : m.kind === 'coach' ? icon('coach') : m.kind === 'marker' ? icon('pin') : m.kind === 'gate' ? h('i.gt') : m.kind === 'goal' ? h('i.go') : '?'); } const d = wrap(m.yaw - yaw) * DEG, big = m.kind === 'gate' || m.kind === 'marker' || m.kind === 'goal', lim = big ? 0.4 : 0.485, x = clamp(d / SPAN, -lim, lim), edge = Math.abs(d / SPAN) > 0.485; e.style.transform = `translateX(${(x + 0.5) * W}px)`; const o = big ? 1 : edge ? 0 : clamp(1.25 - m.dist / 1300, 0.35, 1) * clamp((0.485 - Math.abs(d / SPAN)) * 12, 0, 1); e.style.opacity = o.toFixed(2); e.hidden = false; seen.add(i); const w = Math.abs(d) - (big ? 8 : 0); if (!edge && w < cd) { cd = w; c = m; } }); for (let i = list.length; i < this.pool.length; i++) this.pool[i].hidden = true;
    txt(this.goal, c ? (c.kind === 'gate' ? '' : c.name ? lx(c.name) + ' ' : lx('没去过的地方') + ' ') + dist(c.dist) : ''); this.gq = this.combo.on || this.qp.lead ? 0 : (this.gq || 0) + dt; vis(this.goal, !!c && !this.combo.on && (this.goal._v || this.gq > 0.8) /* 连着做动作时上面只留得分；静下来 0.8 秒再出，两个动作之间不闪 */);
  }
  resize() { this.cw = 0; this.lu = 0; if (this.lowBar) this.lowBar.hold = 0; this.qp.resize(); }
  /* 画面上不能落雪的地方（0..1，左上原点） */
  keepOut() { return this.qp.rects(this.combo.on ? [this.combo.el] : this.un.showing ? [this.un.el] : []); }
}
