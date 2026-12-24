/* Q / E 提示：Q 在人左边、E 在右边，第三人称跟着人走，第一人称固定在两侧。中间的板子和前方路线一直空着。
   大动作：键帽、动作名、一句会发生什么、往里收的圈；小动作只有小键帽和名字。做成过三次就不再写说明。
   数据只看 sim.state.offers，t 到 0 是最佳时机。rects() 给镜头溅雪用：这些地方不落雪。 */
import { h, swap } from './dom.js';
import { moveName, moveWhat } from '../game/styles.js';
import { t } from '../i18n/index.js';
import { renamed } from '../game/tricks.js';
/* 现在能亮哪些动作提示：走路、上下板时都不出；踩着板站着只留看风景、摆姿势；步行提示亮着（walk）时全部让位。按键、触屏按钮和提示牌都问这里 */
const POSE = ['pose_a', 'pose_b'];
export const shown = (st, walk) => { const o = st.offers || []; return st.mode === 'hike' || walk ? [] : ['ride', 'skate', 'ready'].includes(st.mode) && st.speed < 0.5 ? o.filter((q) => POSE.includes(q.id)) : o; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), R = 30, C = 2 * Math.PI * R;
export const PROMPT = { near: 0.12, known: 3, first: { x: 0.27, y: 0.60 }, gap: 1.15 };
/* 一个键的提示什么时候真的显示。物理每一帧都可能改主意，原样照搬会一闪一闪：
   小动作要稳住 0.12 秒才出来；出来了至少留 0.45 秒，中间断一下（0.1 秒以内）不算没了；按了一边，另一边在反馈那一下里不再冒出来。纯逻辑，可在 Node 里测 */
export class Gate {
  constructor() { this.o = null; this.since = this.age = this.mute = this.gone = 0; this.late = false; }
  clear(mute = 0) { this.o = null; this.since = this.age = 0; this.mute = mute; this.late = false; }
  step(dt, o) {
    if (this.mute > 0) { this.mute -= dt; this.since = 0; return null; } this.late = false;
    if (o) { this.since += dt; if (!this.o && !(o.tier > 1) && this.since < 0.12) return null; this.age += dt; this.gone = 0; return (this.o = o); }
    this.since = 0; if (this.o && (this.age < 0.45 || this.gone < 0.1)) { this.age += dt; this.gone += dt; this.late = true; return this.o; } this.clear(); return null;
  }
}
/* 牌子长什么样。已经亮着时同一个键换成别的动作（多半是换小一号）：只换字，大小、圈和说明行都照旧，不闪也不重播。prev 是现在亮着的样子，n 是这个动作做成过几次 */
export function card(prev, o, n) { const big = o.tier > 1 || !!(prev && prev.big); return { big, line: prev ? prev.line : big && n < PROMPT.known, lead: prev ? prev.lead : Math.max(0.2, o.lead || 1), fresh: prev ? prev.fresh : null }; }
/* 圈画多大。时机往后延一点时圈停住等它，不往外弹；差得多就是另一次机会，重新开始。prev 是上一帧画的，null 表示刚出来 */
export const ringAt = (prev, f) => (prev === null || f - prev > 0.35 ? f : Math.min(prev, f));
export class Prompts {
  constructor(ui) {
    this.ui = ui; this.p = { x: 0, y: 0, w: 0, on: false }; this.s = {}; this.el = h('div.qps', ['Q', 'E'].map((k) => { const cap = h('kbd'), ring = h('i.rg', { html: `<svg viewBox="-60 -60 120 120" aria-hidden="true"><circle class="b" r="${R}"/><circle class="r" r="${R}"/></svg>` }), name = h('b'), what = h('span'), el = h('button.qp.' + k.toLowerCase(), { type: 'button', tabindex: '-1' }, h('span.cap', ring, cap), h('span.qt', name, what)); el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (this.s[k].o) ui.act(k === 'Q' ? 'act1' : 'act2'); }); this.s[k] = { el, cap, r: ring.querySelector('.r'), name, what, o: null, key: '', hit: 0, gate: new Gate() }; return el; }));
  }
  label(k) { const l = this.ui.input.label(k === 'Q' ? 'act1' : 'act2'); return this.ui.input.device === 'touch' ? k : l; }
  /* 按下的那一刻：键帽填满、圈收掉。没有提示时按也闪一下键帽，知道按到了 */
  pressed(k) { const s = this.s[k]; if (!s || !s.o) return; s.hit = 0.34; s.el.classList.add('hit'); s.gate.clear(); const q = this.s[k === 'Q' ? 'E' : 'Q']; q.el.classList.remove('on', 'hot'); q.hot = false; q.o = null; q.key = ''; q.gate.clear(0.34); }
  frame(dt, st, live) {
    const ui = this.ui, touch = ui.input.device === 'touch', L = live && !ui.rewinding && ui.set.hud !== undefined ? shown(st) : [], sc = ui.adv.school, use = sc ? sc.keys : 'QE'; let any = false;
    for (const k of ['Q', 'E']) {
      const s = this.s[k], off = !live || !use.includes(k) || ui.rewinding || st.mode === 'crash' || (k === 'E' && ui.eBusy); if (off) s.gate.clear(s.gate.mute); const o = off || s.hit > 0 ? null : s.gate.step(dt, L.find((q) => q.slot === k)); if (s.hit > 0) { s.hit -= dt; if (s.hit <= 0) { s.el.classList.remove('on', 'hit'); s.o = null; s.key = ''; } any = true; continue; }
      if (!o) { if (s.o) { s.o = null; s.key = ''; s.el.classList.remove('on', 'hot'); s.hot = false; } continue; } any = true;
      const key = o.id + ui.input.device; if (key !== s.key) { s.key = key; const n = (ui.adv.data.moves[o.id] || {}).n || 0, c = card(s.o && s.card, o, n); s.card = c; if (c.fresh === null) c.fresh = n === 0 && !!ui.adv.data.got['mv:' + o.id]; s.cap.textContent = this.label(k); s.name.textContent = moveName(o.id); s.what.textContent = c.line ? moveWhat(o.id) : ''; s.el.classList.toggle('bgm', c.big); s.el.classList.toggle('new', c.fresh); s.el.setAttribute('aria-label', `${this.label(k)} ${moveName(o.id)}`); s.wd = 0; }
      if (!s.o) s.f = null; s.o = o; s.el.classList.add('on'); const lead = s.card.lead, f = (s.f = ringAt(s.f, clamp(o.t / lead, 0, 1))), hot = !s.gate.late && Math.abs(o.t) <= (o.perfect ? o.perfect[1] : PROMPT.near); s.r.style.transform = `scale(${(1 + 0.95 * f).toFixed(3)})`; s.r.style.opacity = (0.35 + 0.65 * (1 - f)).toFixed(2); if (s.hot !== hot) { s.hot = hot; s.el.classList.toggle('hot', hot); }
    }
    this.any = any; this.lead = ['Q', 'E'].some((k) => this.s[k].o && this.s[k].card.big); if (!any) { this.snap = true; return; } if (touch) return; this._place(dt, st);
  }
  /* 位置：跟着人但走得慢，免得跟着颠；夹在安全区里，不碰速度表和指南针 */
  _place(dt, st) {
    const W = innerWidth, H = innerHeight, u = (this.u ||= parseFloat(getComputedStyle(this.ui.root).fontSize) || 15), p = this.p; let x = W / 2, y = H * PROMPT.first.y, w = W * (0.5 - PROMPT.first.x); const c = st.com || st.pos, pr = this.ui.host.project;
    if (this.ui.set.view !== 'first' && pr) { const a = pr(st.pos.x, st.pos.z, st.pos.y), tx = a.x, ty = a.y, b = pr(c.x, c.z, c.y + 0.75), hh = Math.max(40, Math.abs(ty - b.y)); if (a.on || b.on) { x = tx; y = ty - hh * 0.62; w = Math.max(hh * 0.62, u * 4.6); } }
    let m = u * 8; for (const k of ['Q', 'E']) { const s = this.s[k]; if (s.o) m = Math.max(m, (s.wd ||= s.el.offsetWidth) + u * 0.8); } /* 按牌子的真实宽度留边；窗口窄就往中间收，不能滑出画面 */ w = Math.min(w, Math.max(u * 2.4, W / 2 - m)); x = W < 2 * (m + w) ? W / 2 : clamp(x, m + w, W - m - w); y = clamp(y, H * 0.32, H * 0.72); const k = this.snap ? 1 : 1 - Math.exp(-dt * 7); this.snap = false; p.x += (x - p.x) * k; p.y += (y - p.y) * k; p.w += (w - p.w) * k;
    this.s.Q.el.style.transform = `translate(${(p.x - p.w).toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-100%, -50%)`; this.s.E.el.style.transform = `translate(${(p.x + p.w).toFixed(1)}px, ${p.y.toFixed(1)}px) translate(0, -50%)`;
  }
  resize() { this.u = 0; this.snap = true; }
  rects(extra = []) { const o = [], W = innerWidth, H = innerHeight, add = (e) => { const r = e.getBoundingClientRect(); if (r.width) o.push({ x: r.left / W - 0.01, y: r.top / H - 0.01, w: r.width / W + 0.02, h: r.height / H + 0.02 }); }; for (const k of ['Q', 'E']) if (this.s[k].o) add(this.s[k].el); for (const e of extra) add(e); return o; }
}

/* 连段和得分：只有顶上这一处。连着做时数字往上走，不反复弹出；断了或结算后自己淡掉 */
export class ComboView {
  constructor(ui) { this.ui = ui; this.pf = h('p.pf', t('q.perfect')); this.name = h('p.n'); this.sc = h('b'); this.mu = h('em'); this.bar = h('i.cb'); this.el = h('div.combo', this.pf, this.name, h('p.s', this.sc, this.mu), this.bar); this.t = 0; this.v = 0; this.to = 0; }
  _re(e, c) { e.classList.remove(c); void e.offsetWidth; e.classList.add(c); }
  _say(f) { this.nm = f; this.name.textContent = f(); }
  lang() { if (this.nm) this._say(this.nm); }
  trick(e, c) { this._say(() => renamed(e.name)); this.to = Math.round(c.points * c.mult); this.mu.textContent = c.count > 1 ? `×${c.mult.toFixed(1)}` : ''; this.t = 2.4; this.live = true; this.lost = false; this.el.classList.toggle('sm', !!e.small || e.tier === 1); this.el.classList.toggle('pfon', !!e.perfect); if (e.perfect) { this.pfT = 1; this._re(this.pf, 'go'); } this._re(this.sc, 'go'); }
  bank(e) { if (e.combo < 2 && !this.live) return; this.live = false; this.to = Math.round(e.score); this.t = e.combo > 1 ? 2.2 : 0.8; if (e.combo > 1) { this._say(() => t('q.combo', { n: e.combo })); this.mu.textContent = ''; } }
  drop() { if (!this.live) return; this.live = false; this.lost = true; this._say(() => t('q.lost')); this.to = 0; this.mu.textContent = ''; this.t = 0.9; }
  frame(dt, c, off) { this.pfT = Math.max(0, (this.pfT || 0) - dt); if (this.live && c.count) this.t = Math.max(this.t, 0.4); this.t = Math.max(0, this.t - dt); const on = this.t > 0 && !off; if (this.on !== on) { this.on = on; this.el.classList.toggle('on', on); if (!on) this.v = 0; } if (!on) return; const d = this.to - this.v; this.v = Math.abs(d) < 1 ? this.to : this.v + d * (1 - Math.exp(-dt * 14)); const s = this.lost ? '' : Math.round(this.v).toLocaleString('en-US'); if (s !== this._s) { this._s = s; this.sc.textContent = s; } this.bar.style.transform = `scaleX(${this.live ? clamp(c.left, 0, 1).toFixed(3) : 0})`; }
}

/* 解锁：动作名、按哪个键、什么时候会出现。不停下滑行；在空中、摔倒时先等着，三秒内收起 */
export class UnlockCard {
  constructor(ui) { this.ui = ui; this.q = []; this.el = h('div.unlock', { role: 'status' }); this.t = 0; }
  add(o) { this.q.push(o); }
  _fill(o) { this.o = o; swap(this.el, h('p.k', o.kind), h('p.n', o.key ? h('kbd', o.key) : null, h('b', o.name)), o.note ? h('p.w', o.note) : null); }
  frame(dt, st, hold) { if (this.t > 0) { this.t -= dt; if (this.t <= 0) { this.el.classList.remove('on'); this.gap = 0.5; } return; } if ((this.gap = Math.max(0, (this.gap || 0) - dt)) > 0 || !this.q.length || hold || ['air', 'crash', 'getup', 'lift'].includes(st.mode)) return; const o = this.q.shift(); this._fill(o); this.t = this.q.length > 1 ? 1.6 : 2.7; this.el.classList.add('on'); }
  get showing() { return this.t > 0; }
  /* 连淡出的半秒也算 */
  get busy() { return this.t > 0 || this.gap > 0; }
}
