/* 界面总入口。用法见 docs/explore.md。
   const ui = new UI({ root, adv, host, name });  每帧：ui.step(dt)（推进物理、玩法、界面），或者自己分步调 ui.input / adv.update / ui.after。 */
import { h, put, icon, clock, int, relang } from './dom.js';
import { Input } from './input.js';
import { Nav } from './nav.js';
import { MouseLock } from './lock.js';
import { Hud } from './hud.js';
import { MapData, MapView } from './map.js';
import { titlePage, pausePage, linesPage, gearPage, envPage, settingsPage, lessonsPage, newsPage, sheet } from './pages.js';
import { photoPage } from './photo.js';
import { stylesPage, movesPage } from './styles.js';
import { byTime } from '../game/activities.js';
import { COURSES } from '../game/school.js';
import { shown } from './prompt.js';
import { t, L, lang, onLang } from '../i18n/index.js';
import { ENV } from '../game/content.js';
import { met } from '../game/rewards.js';
import { canRetry } from './ekey.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class UI {
  constructor({ root, adv, host = {}, name = '滚落线' }) {
    Object.assign(this, { root, adv, host, name, store: adv.store }); this.font = getComputedStyle(document.documentElement).getPropertyValue('--sans').trim() || 'system-ui, sans-serif'; this.stack = []; this.playing = false; this.rewinding = false; this.rwLeft = 0; this.skip = 0; this.trail = []; this.trT = 0; this.moving = false; this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.input = new Input({ settings: () => this.set, on: (a, down, e, pad) => this._action(a, down, e, pad), look: (x, y, k) => { if (!this.page && this.playing && host.look) host.look(x, y, k); } }); this.input.onDevice = (d) => this._device(d); this.nav = new Nav(); this.mapData = new MapData(adv.T, adv.C); this.hud = new Hud(this); this.fade = h('div.fade', h('p')); this.touch = this._touch();
    root.classList.add('ui'); put(root, [this.hud.el, this.touch, (this.layer = h('div.layer')), this.fade]); this.pages = { title: titlePage(this), pause: pausePage(this), map: new MapView(this), lines: linesPage(this), gear: gearPage(this), env: envPage(this), settings: settingsPage(this), photo: photoPage(this), styles: stylesPage(this), moves: movesPage(this, sheet), lessons: lessonsPage(this), news: newsPage(this) };
    addEventListener('resize', () => this.hud.resize()); document.addEventListener('visibilitychange', () => { if (document.hidden) { this._away(); adv.save(); } }); addEventListener('blur', () => this._away()); addEventListener('pagehide', () => adv.save()); this._device(this.input.device); onLang(() => this._lang()); this._looks(); this._holds();
    /* 鼠标默认直接转视角。菜单、地图、拍照时放开；锁着时按 Esc 是浏览器先收走，丢锁就当按了暂停 */
    this.lock = new MouseLock({ el: root, want: () => this.playing && !this.page && !this.moving && this.set.lookMode === 'lock' && this.input.device === 'key', look: (x, y) => { const s = this.set, k = s.look; if (host.look) host.look(x * k, y * k * (s.invertY ? -1 : 1), 0.0022); }, lost: () => { if (!document.hidden) this.open('pause'); }, change: (on) => { this.input.locked = on; root.classList.toggle('locked', on); this.hud.tk0 = this.hud.gt = null; } });
  }
  get set() { return this.adv.data.settings; } get units() { return this.set.units; } get page() { return this.stack[this.stack.length - 1] || null; } get paused() { return !!this.page || this.moving || !this.playing; }
  actBest(a, b) { if (!Number.isFinite(b[byTime(a.kind) ? 'time' : 'score'])) return '—'; /* 旧版本存坏过的成绩 */ return byTime(a.kind) ? clock(b.time, 1) : L('{n} 分', { n: int(b.score) }); }

  /* ---------- 页面 ---------- */
  open(id, o = {}) { const P = this.pages[id]; if (this.page === id) { P.open(o); return; } this.stack.push(id); this.input.release(); this.input.enabled = false; this.adv.busy = true; this.layer.replaceChildren(P.el); P.el.classList.remove('in'); void P.el.offsetWidth; P.el.classList.add('in'); this.root.dataset.page = id; this.root.toggleAttribute('data-play', this.playing); P.open(o); if (id !== 'photo' && id !== 'map') this.nav.set(P.el); else this.nav.root = P.el; if (this.input.device === 'touch' && document.activeElement) document.activeElement.blur(); this.adv.lessons.opened_(id); this._scene(); }
  _show() { const id = this.page; if (!id) { this.layer.replaceChildren(); delete this.root.dataset.page; this.input.release(); this.input.enabled = this.playing; this.adv.busy = false; this.nav.root = null; if (document.activeElement) document.activeElement.blur(); } else { const P = this.pages[id]; this.layer.replaceChildren(P.el); P.el.classList.add('in'); this.root.dataset.page = id; P.open(); if (id === 'map') this.nav.root = P.el; else this.nav.set(P.el); } this._scene(); }
  _scene() { if (this.host.scene) this.host.scene(this.page || (this.playing ? 'play' : 'title')); if (this.lock) this.lock.sync(); }
  /* 切到别的窗口：停下来，松开所有键 */
  _away() { if (this.playing && !this.page && !this.moving) this.open('pause'); }
  _leave() { const P = this.pages[this.stack.pop()]; if (P && P.close) P.close(); }
  back(hard) { const P = this.page && this.pages[this.page]; if (!P || this.moving) return; if (P.key && P.key('back', hard)) return; if (this.stack.length === 1 && !this.playing) return; this._leave(); this._show(); this.adv.touch(); }
  closeAll() { while (this.stack.length) this._leave(); this._show(); this.adv.touch(); }
  /* 开场：先进主菜单，镜头在外面慢慢转 */
  async title() { this.playing = false; if (!this.ready) { await this.adv.begin(); this.ready = true; } this.stack = []; this.open('title'); if (this.host.setEnv) this.host.setEnv({ ...this.adv.data.env }); if (this.host.setGear) this.host.setGear(this.adv.outfit); setTimeout(() => this.mapData.prepare(), 1200); }
  async start() { if (this.moving) return; if (this.host.start) this.host.start(); this.playing = true; this.closeAll(); const d = this.adv.data, news = !this.noSchool && !d.school.keys && !d.school.basic && !this.wantBasic; if (!this.noSchool) { d.school.keys = 1; this.adv.touch(); } if (this.wantBasic) return this.lesson('basic'); if (news) this.open('news'); }
  /* 第一次玩直接从基础课开始；老存档不拦，菜单里能重学 */
  get wantBasic() { const d = this.adv.data; return !this.noSchool && !d.school.basic && !this.adv.explorer.count && d.stats.dist < 200 && this.adv.C.coaches.length > 0; }
  lesson(id) { this.closeAll(); return this.travel(() => this.adv.startLesson(id), t(id === 'basic' ? 'ls.basic' : 'ls.coach', id === 'basic' ? null : { style: this.hud.styleName(id) })); }
  schoolText(s) { return COURSES[s.id].steps[s.i].text; }
  toTitle() { this.adv.save(); this.closeAll(); this.title(); }
  resetAll() { this.set.lang ||= lang(); /* 清了进度就看不出是老玩家了，先把语言记下 */ /* 清完就是新玩家：直接上基础课，和第一次点「开始」一样 */ this.hud.rs = null; const go = async () => { await this.adv.resetAll(); if (this.noSchool) return; this.adv.data.school.keys = 1; this.adv.touch(); if (this.wantBasic) await this.adv.startLesson('basic'); }; this.travel(go, this.noSchool ? '' : t('ls.basic')); if (this.host.setGear) this.host.setGear(this.adv.outfit); if (this.host.setEnv) this.host.setEnv({ ...this.adv.data.env }); }
  /* 换地方：画面过渡成雪白，等地形到齐再淡回来 */
  async travel(f, name) { if (this.moving) return; const p = f(); if (!p) return; this.moving = true; this.fade.firstChild.textContent = L(name || ''); this.fade.classList.add('on'); try { await Promise.all([p, sleep(this.reduced ? 200 : 620)]); this.adv.events.length && this.after(0); if (this.host.arrived) await this.host.arrived(); } catch (e) { console.error(e); } this.trail.push(null); this.moving = false; this.playing = true; this.closeAll(); this.fade.classList.remove('on'); }
  retry() { if (this.adv.lastAct && canRetry(this.adv.sim.state.mode, this.moving)) this.travel(() => this.adv.retry(), ''); }

  /* ---------- 设置 ---------- */
  applied(k) { const S = this.set; if (k === 'assist') this.adv.setAssist(S.assist); if (this.host.apply) this.host.apply(k, S[k], S); if (k === 'lookMode') this.lock.sync(); this.root.dataset.side = S.touchSide; this.adv.touch(); }
  setView(v) { const S = this.set; S.view = v || (S.view === 'first' ? 'third' : 'first'); this.applied('view'); this.adv.lessons.opened_('view'); }
  _device(d) { this.root.dataset.dev = d; this.root.dataset.side = this.set.touchSide; this.hud.ok = this.hud.tk0 = this.hud.lk = null; }
  /* 换语言：画面和每一页就地改字，不重新载入。拼出来的句子下一帧重算，正摆着的地名、成绩、解锁卡按新语言重摆 */
  _lang() { relang(this.root); for (const k in this.pages) relang(this.pages[k].el); this.adv.relang(); this.hud.lang(); this._device(this.input.device); }
  download(blob, name) { const u = URL.createObjectURL(blob), a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); }

  /* ---------- 动作 ---------- */
  _action(a, down, e, pad) {
    const P = this.page && this.pages[this.page]; if (P) {
      if (e && P.raw && P.raw(e, down)) { e.preventDefault(); return; } if (!down) return; const c = e && e.code; if (P.key && a !== 'back' && P.key(a, pad)) { if (e) e.preventDefault(); return; }
      if (c === 'Escape' || (pad && a === 'back') || a === 'pause' /* 暂停改了键，页面上写的也是新键 */ || (this.page === 'map' && a === 'map')) { if (e) e.preventDefault(); this.back(a === 'map'); return; } if (this.page === 'map' && e) { const k = { Equal: 0.6, NumpadAdd: 0.6, Minus: 1.67, NumpadSubtract: 1.67 }[c]; if (k) { P.zoom(k); return; } if ((c === 'Enter' || c === 'Space') && document.activeElement === document.body && P.enter()) { e.preventDefault(); return; } if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(c) && !P.sel && !this.nav.cur) return; if (/^Key[WASD]$/.test(c)) { this.wasd = true; document.activeElement.blur(); return; } }
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[c]; if (d) { if (e.target.type === 'range' && d[0]) return; e.preventDefault(); this.nav.move(...d); return; } if (pad && a === 'jump') { if (this.page === 'map' && P.kb) { P.enter(); return; } this.nav.press(); } return;
    }
    if (!this.playing || this.moving) return; if (a === 'rewind') { this.rwHeld = down; return; } if (down) this.act(a);
  }
  /* E 同一时刻只做一件事：慢慢靠近教练、缆车时是说话、上车，成绩卡上写着「再来一次」时是重来，动作提示让开；活动则等动作提示过去 */
  get eBusy() { if (this.hud.canE && this.input.device !== 'touch') return true; const o = this.adv.hud.offer, s = this.adv.sim.state; return !!o && o.type !== 'act' && s.speed < 8 && s.mode !== 'air'; }
  /* Q / E。E 照画面上写的做；没写的时候，慢下来（< 2 m/s）又有东西可做就是互动，其余直接交给 sim，会就地来个小动作 */
  _press(n) {
    const A = this.adv, st = A.sim.state, slot = n === 1 ? 'Q' : 'E', of = shown(st, this.hud.wk._v).some((o) => o.slot === slot), go = () => { this.input.act(n); this.hud.pressed(slot); }; if (st.mode === 'lift' || (st.mode === 'hike' && n === 1)) return; const e = n === 2 ? this.hud.eNow : ''; if (e === 'offer') { A.interact(); return; } if (e === 'retry') { this.hud.retry(); return; } if (of || e || n === 1) return go();
    if (A.hud.offer && (st.speed < 2 || this.eBusy) && A.interact()) return; if (st.mode !== 'hike') go();
  }
  act(a) { const A = this.adv; if (a === 'walk') { if (['ride', 'skate', 'hike'].includes(A.sim.state.mode)) this.input.walk(); } else if (a === 'act1') this._press(1); else if (a === 'act2') this._press(2); else if (a === 'style') this.styles(); else if (a === 'pause') this.open('pause'); else if (a === 'map') this.open('map'); else if (a === 'photo') this.open('photo'); else if (a === 'view') this.setView(); else if (a === 'interact') { if (A.sim.state.mode !== 'lift') A.interact(); } else if (a === 'retry') { if (!this.hud.retry() && A.game.run) this.retry(); } else if (a === 'safe') { if (A.safePoint()) { this._blink(); this.trail.push(null); } } else if (a === 'skip') { if (A.guide.skip()) this.hud.push('skip', h('span', '那换一处')); } }
  /* 换流派的小面板，见 styles.js */
  styles() { if (this.pages.styles && !this.adv.school.on) this.open('styles'); }
  _blink() { this.fade.firstChild.textContent = ''; this.fade.classList.add('on', 'fast'); setTimeout(() => this.fade.classList.remove('on', 'fast'), 160); }
  _holds() { const f = (on) => (e) => { const b = e.target.closest && e.target.closest('[data-hold]'); if (on && !b) return; if (on) e.preventDefault(); if (!on || b.dataset.hold === 'rewind') this.rwHeld = on; if (!on || b.dataset.hold === 'jump') this.skHeld = on; }; this.root.addEventListener('pointerdown', f(true)); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, f(false)); }
  /* 拖动画面转视角：按在界面控件上的不算 */
  _looks() { let id = null, x = 0, y = 0; addEventListener('pointerdown', (e) => { if (this.page || !this.playing || id !== null || (e.target.closest && e.target.closest('button, .stick'))) return; id = e.pointerId; x = e.clientX; y = e.clientY; }); addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; if (this.host.look && !this.page && !this.lock.on) this.host.look((e.clientX - x) * this.set.look, (e.clientY - y) * this.set.look * (this.set.invertY ? -1 : 1), 0.0032); x = e.clientX; y = e.clientY; }); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => { if (e.pointerId === id) id = null; }); }
  _touch() {
    const T = this.input.touch, knob = h('i'), base = h('div.st-b', knob), stick = h('div.stick', base), btn = (c, label, ic, on, off) => { const b = h('button.' + c.split(' ').join('.'), { type: 'button', 'aria-label': label }, ic ? icon(ic) : label); b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('dn'); on(); }); for (const n of ['pointerup', 'pointercancel']) b.addEventListener(n, () => { if (b.classList.contains('dn')) { b.classList.remove('dn'); if (off) off(); } }); return b; }; let id = null, ox = 0, oy = 0;
    stick.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; stick.setPointerCapture(id); const r = stick.getBoundingClientRect(), m = 62; ox = clamp(e.clientX, r.left + m, r.right - m); oy = clamp(e.clientY, r.top + m, r.bottom - m); base.style.transform = `translate(${ox - r.left}px, ${oy - r.top}px)`; stick.classList.add('dn'); T.on = true; mv(e); }); const mv = (e) => { let x = (e.clientX - ox) / 52, y = (e.clientY - oy) / 52; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } T.x = Math.abs(x) < 0.1 ? 0 : x; T.y = Math.abs(y) < 0.3 ? 0 : -(y - Math.sign(y) * 0.3) / 0.7; knob.style.transform = `translate(${x * 40}px, ${y * 40}px)`; }; stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) mv(e); }); const up = (e) => { if (e.pointerId !== id) return; id = null; T.on = false; T.x = T.y = 0; stick.classList.remove('dn'); base.style.transform = knob.style.transform = ''; }; stick.addEventListener('pointerup', up); stick.addEventListener('pointercancel', up);
    return h('div.touch', stick, h('div.tb', btn('jp', '跳跃', null, () => { T.jump = true; this.skHeld = true; }, () => { T.jump = false; this.skHeld = false; }), (this.bQ = btn('ab q', '', null, () => this.act('act1'))), (this.bE = btn('ab e', '', null, () => this.act('act2'))), (this.bF = btn('ab f', '', null, () => this.act('walk')))), h('div.tt2', btn('ib', '倒带', 'rewind', () => { this.rwHeld = true; }, () => { this.rwHeld = false; }), btn('ib', '地图', 'map', () => {}, () => this.act('map')), btn('ib', '暂停', 'pause', () => {}, () => this.act('pause'))));
  }

  /* ---------- 每帧 ---------- */
  /* 整套推进一帧。host.events(sim 事件, 玩法事件, 探索事件) 在清空前调用，给音效和粒子用 */
  step(dt) {
    const A = this.adv, S = A.sim, inp = this.begin(dt); if (inp) { S.step(dt, inp); A.game.update(dt); A.update(dt, inp); } this.after(dt); if (this.host.events) this.host.events(S.events, A.game.events, A.events); S.events.length = A.game.events.length = A.events.length = 0; return inp;
  }
  /* 读输入。返回 null 表示这一帧物理不走（暂停、换地方、倒带中） */
  begin(dt) {
    const I = this.input, A = this.adv, pad = I.poll(), P = this.page && this.pages[this.page]; if (P) { if (this.page === 'map') { const k = (c) => +I.keys.has(c), fr = !this.nav.cur, dx = k('KeyD') - k('KeyA') + (fr ? k('ArrowRight') - k('ArrowLeft') : 0) + (I.pad ? I.pad.ax[0] : 0), dy = k('KeyS') - k('KeyW') + (fr ? k('ArrowDown') - k('ArrowUp') : 0) + (I.pad ? I.pad.ax[1] : 0); P.drive(dx, dy, I.pad ? I.pad.b[6] - I.pad.b[7] : 0, dt); if (pad && I.pad) { const n = { up: I.pad.b[12] > 0.4, down: I.pad.b[13] > 0.4, left: I.pad.b[14] > 0.4, right: I.pad.b[15] > 0.4 }; this.nav.pad(n, dt); } } else if (pad) this.nav.pad(P.wantsPad ? { up: I.pad.b[12] > 0.4, down: I.pad.b[13] > 0.4, left: I.pad.b[14] > 0.4, right: I.pad.b[15] > 0.4 } : I.nav, dt); if (P.frame) P.frame(dt); this._rwEnd(); return null; }
    if (!this.playing || this.moving) return null; if (this.rwHeld) { if (!this.rewinding) { this.rewinding = true; if (this.host.rewind) this.host.rewind(true); } this.rwLeft = A.rewind(dt); return null; } this._rwEnd(); I.yaw = this.host.yaw ? this.host.yaw() : 0; I.first = this.set.view === 'first'; const o = I.sample(A.sim.state, dt); if (A.sim.state.mode === 'lift') { this.skip = o.jump || this.skHeld ? this.skip + dt / 0.45 : Math.max(0, this.skip - dt * 2); if (this.skip >= 1) { this.skip = 0; this._blink(); A.skipLift(); } o.jump = false; } else this.skip = 0; return o;
  }
  _rwEnd() { if (!this.rewinding) return; this.rewinding = this.rwHeld = false; this.adv.rewindEnd(); this.trail.push(null); if (this.host.rewind) this.host.rewind(false); }
  /* 把这一帧的事件变成界面，再更新 HUD。要在清空事件之前调 */
  after(dt) {
    const A = this.adv, st = A.sim.state, I = this.input; for (const e of A.game.events) if (!['result', 'record', 'turn'].includes(e.type)) this.hud.event(e); for (const e of A.sim.events) { if (['crash', 'stuck', 'bounds', 'rescue'].includes(e.type)) this.hud.event(e); if (e.type === 'land' && !e.minor) I.rumble(0.25 + (e.kind === 'clean' ? 0 : 0.35), 0.4, 130); if (e.type === 'crash') I.rumble(1, 0.8, 320); }
    for (const e of A.events) { this.hud.event(e); if (e.type === 'gear' && this.host.setGear) this.host.setGear(e.outfit); if (e.type === 'arrive' || e.type === 'replace') this.trail.push(null); if (e.type === 'replace' && !this.moving) this._blink(); if (e.type === 'wantLesson') this.lesson(e.id); if (e.type === 'style' && this.host.setStyle) this.host.setStyle(e.id); } if (st.mode === 'ride' && st.slip && Math.abs(st.slip) > 0.4 && st.speed > 6) { this.rm = (this.rm || 0) - dt; if (this.rm <= 0) { this.rm = 0.12; I.rumble(0, 0.12 + 0.2 * Math.min(1, st.speed / 25), 130); } }
    if (this.playing && !this.page && (this.trT -= dt) <= 0) { this.trT = 0.6; const l = this.trail[this.trail.length - 1]; if (!l || Math.hypot(l[0] - st.pos.x, l[1] - st.pos.z) > 5) this.trail.push([st.pos.x, st.pos.z]); if (this.trail.length > 1500) this.trail.splice(0, 200); }
    const live = this.playing && !this.page && !this.moving; this.hud.frame(dt, live); this.touch.classList.toggle('on', live && I.device === 'touch'); if (I.device === 'touch') { this.touch.dataset.mode = st.mode; const of = (q) => shown(st, this.hud.wk._v).find((o) => o.slot === q), can = this.hud.eNow === 'offer' ? t('wk.use') : '', wk = st.mode === 'hike' ? t('wk.board') : ['ride', 'skate'].includes(st.mode) && st.speed < 3 ? t('wk.walk') : ''; if (this.bF._t !== wk) { this.bF._t = wk; this.bF.textContent = wk; this.bF.hidden = !wk; } for (const [b, q] of [[this.bQ, 'Q'], [this.bE, 'E']]) { const o = of(q), s = o ? this.hud.moveName(o.id) : q === 'E' ? can : ''; if (b._t !== s) { b._t = s; b.textContent = s; b.classList.toggle('lit', !!o); b.classList.toggle('dim', !s); b.setAttribute('aria-label', s || t('wk.small')); } } }
  }
  envOk(k, id) { const e = ENV[k].find((q) => q.id === id); return !!e && met(e.need, this.adv.prog()); }
}
