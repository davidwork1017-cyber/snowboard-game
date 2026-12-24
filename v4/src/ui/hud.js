/* 滑行时的界面。平时只有速度和指南针，站着不动就淡掉；其余都是用得上才出现，过一会自己走。
   每帧只改变化了的内容，避免无谓的重排。 */
import { h, put, swap, icon, diff, medal, clock, delta, speed, UNITS, dist, int, ago } from './dom.js';
import { REGION_NAMES } from '../game/explore.js';
import { KIND, ACT, DIFF } from '../game/content.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), DEG = 180 / Math.PI;
const txt = (e, s) => { if (e._t !== s) { e._t = s; e.textContent = s; } }, vis = (e, on) => { if (e._v !== on) { e._v = on; e.classList.toggle('on', on); } };
const SPAN = 100; // 指南针一眼能看到的角度

export class Hud {
  constructor(ui) {
    this.ui = ui; this.idle = 0; this.q = []; this.feed = []; const T = (this.el = h('div.hud'));
    this.spd = h('b', '0'); this.unit = h('span'); this.sub = h('div.sub'); this.speedo = h('div.speed', h('div.v', this.spd, this.unit), this.sub);
    this.strip = h('div.cp-s'); this.marks = h('div.cp-m'); this.goal = h('div.cp-g'); this.comp = h('div.compass', h('div.cp-w', this.strip, this.marks), h('i.cp-c'), this.goal); this._strip();
    this.run = h('div.run'); this.tip = h('div.tip', { role: 'status' }); this.wk = h('div.wk'); this.offer = h('button.offer', { type: 'button', onclick: () => ui.act('interact') }); this.big = h('div.big', { role: 'status' }); this.trick = h('div.trick'); this.side = h('div.feed', { role: 'status' }); this.lift = h('div.lift'); this.rw = h('div.rw'); this.fall = h('div.fall'); this.res = h('div.res', { role: 'status' }); put(T, [h('i.scrim.a'), h('i.scrim.b'), this.speedo, this.comp, this.run, this.res, this.big, this.trick, this.side, h('div.low', this.tip, this.wk, this.offer, this.lift, this.fall, this.rw)]); this.pool = [];
  }
  _strip() { const N = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'], o = []; for (let k = -1; k <= 1; k++) for (let a = 0; a < 360; a += 15) { const n = a % 45 === 0; o.push(h('i' + (n ? (a % 90 ? '.n.s' : '.n') : ''), { style: { left: `${(a + k * 360) / SPAN * 100}%` } }, n ? N[a / 45] : '')); } swap(this.strip, o); }
  /* 按键名的写法统一：{动作} → 键帽 */
  keys(s) { const out = []; for (const p of s.split(/(\{\w+\})/)) { const m = /^\{(\w+)\}$/.exec(p); if (!m) out.push(p.trim()); else { const l = this.ui.input.label(m[1]); out.push(...(this.ui.input.device === 'key' && ['steer', 'grab'].includes(m[1]) ? l.split(' ') : [l]).map((k) => h('kbd', k))); } } return out.filter((x) => x !== ''); }

  /* 可点的东西前面的键帽：触屏上按钮自己就能点，不写 */
  cap(a) { return this.ui.input.device === 'touch' ? '' : this.keys(`{${a}}`); }

  /* ---------- 事件 → 界面 ---------- */
  event(e) {
    const ui = this.ui, A = ui.adv; switch (e.type) {
      case 'discover': this.title({ kind: h('p.k', icon(e.poi.kind), e.first ? '' : KIND[e.poi.kind], h('i'), `${REGION_NAMES[e.poi.region]} ${e.region.have} / ${e.region.of}`), name: e.poi.name, note: e.poi.note, more: e.clues.length ? [h('b', '附近'), e.clues[0].hint] : null, t: 7.5 }); break;
      case 'region': if (e.first) this.title({ name: e.name, t: 3.6, region: true }); else this.sub0 = { t: e.name, left: 4 }; break;
      case 'unlock': this.push(e.type, h('span', '拿到'), h('b', e.type === 'unlock' && e.slotName ? `${e.slotName} · ${e.name}` : e.name)); break;
      case 'lineOn': this.lineFlash = 3; break;
      case 'lineDone': this.result({ glyph: diff(e.line.diff), kind: DIFF[e.line.diff].name, name: e.name, grade: e.valid ? e.grade : 0, main: clock(e.time, 1), best: e.best && !e.first, prev: e.prev ? delta(e.time - e.prev.time) + ' 秒' : null, better: e.prev && e.time < e.prev.time, note: e.valid ? null : '倒带过，不计入最佳', rows: [['最高速度', `${speed(e.top, ui.units)} ${UNITS[ui.units][0]}`], ['最长滞空', e.air.toFixed(1) + ' 秒'], ['得分', int(e.score)]], retry: () => ui.travel(() => A.toLine(e.id), e.name) }); break;
      case 'result': { const t = e.kind === 'gates' || e.kind === 'trees', k = t ? 'time' : 'score', p = e.prev; const rows = []; if (e.missed !== undefined) rows.push(['漏门', e.missed ? `${e.missed} 个，加 ${(e.time - e.raw).toFixed(0)} 秒` : '没有']); if (e.kind === 'trees') rows.push(['贴树', int(e.score)]); if (e.drop) rows.push(['落差', e.drop.toFixed(1) + ' 米']); if (e.jumps) for (const j of e.jumps.slice(0, 3)) rows.push([j.name, int(j.pts)]); if (e.crashes) rows.push(['摔倒', e.crashes + ' 次']); const v = t ? clock(e.time, 1) : int(e.score); this.result({ glyph: icon(e.kind), kind: e.kindName, name: e.name, grade: e.grade, main: v, unit: t ? '' : '分', best: e.best && !!p, prev: p && p[k] !== undefined ? (t ? delta(e.time - p.time) + ' 秒' : (e.score >= p.score ? '+' : '−') + int(Math.abs(e.score - p.score)) + ' 分') : null, better: p && (t ? e.time < p.time : e.score > p.score), note: e.valid === false ? '倒带过，不计入最佳' : null, rows, retry: () => ui.retry() }); break; }
      case 'ready': this.flash = null; break;
      case 'go': this.cp('出发'); break;
      case 'gate': break;
      case 'miss': this.cp(`漏门 +${e.penalty} 秒`, 'bad'); break;
      case 'near': this.cp(`贴树 +${e.pts}`, 'good'); break;
      case 'drop': this.cp(e.pts ? `落差 ${e.drop.toFixed(1)} 米` : '没站住', e.pts ? 'good' : 'bad'); break;
      case 'lineCp': if (e.delta !== undefined) this.cp(delta(e.delta), e.delta <= 0 ? 'good' : 'bad'); break;
      case 'abort': this.push('abort', h('span', e.why === '主动退出' ? '已退出活动' : e.why)); break;
      case 'trick': if (e.score >= 60) { this.tk = { t: 2.6 }; swap(this.trick, h('p.n', e.name), h('p.s', int(e.score), e.mult > 1 ? h('em', '×' + e.mult.toFixed(1)) : null)); this._re(this.trick); } break;
      case 'comboBank': if (e.combo > 1) { this.tk = { t: 2.4 }; swap(this.trick, h('p.n', `连击 ${e.combo} 个`), h('p.s', int(e.score))); this._re(this.trick); } break;
      case 'coach': if (ui.set.tips && !A.hud.lesson && A.sim.state.mode !== 'crash') this.coach = { s: e.text, t: 5 }; break;
      case 'crash': this.fallT = 0; this.fell = true; break;
      case 'hike': if (e.on) A.data.stats.walk++; break;
      case 'stuck': this.coach = { s: '卡住了？按 {safe} 回安全点', t: 5 }; break;
      case 'bounds': this.push('b', h('span', '再往外就下山了，已经送你回来')); break;
      case 'rescue': this.push('b', h('span', '送你回到了安全点')); break;
    }
  }
  _re(e) { e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); }
  title(o) { this.q.push(o); if (this.q.length > 3) this.q.splice(1, 1); }
  push(k, ...c) { this.feed.push({ c, t: 4.6 }); if (this.feed.length > 5) this.feed.shift(); }
  cp(s, c = '') { this.flash = { s, c, t: 1.7 }; }
  result(o) { this.rs = { ...o, t: 11 }; swap(this.res, h('p.k', o.glyph, o.kind), h('p.n', o.name), h('div.m', h('b', o.main), o.unit ? h('span', o.unit) : null, medal(o.grade)), o.best || o.prev ? h('p.d' + (o.better || o.best ? '.up' : ''), o.best ? '新纪录 ' : '比最佳 ', o.prev || '') : null, h('dl', o.rows.map((r) => h('div', h('dt', r[0]), h('dd', r[1])))), o.note ? h('p.nt', o.note) : null, o.retry ? h('button.rt', { type: 'button', onclick: () => { this.rs = null; o.retry(); } }, this.cap('retry'), '再来一次') : null); this._re(this.res); }
  retry() { const r = this.rs; if (!r || !r.retry) return false; this.rs = null; r.retry(); return true; }

  /* 「F 步行」「F 上板」：慢于 1.5 m/s 超过 1.5 秒、按着 W 也走不动，或者走到了能滑的下坡。用过三次以后晚一点、淡一点。爬了 10 秒没上去，提示回安全点 */
  _walk(dt, st, inp) {
    if (st.hint === 'safe') return 'safe'; const hike = st.mode === 'hike', n = this.ui.adv.data.stats.walk || 0, still = !hike && ['ride', 'skate'].includes(st.mode) && st.speed < 1.5; this.wkT = still ? (this.wkT || 0) + dt * (inp && inp.crouch > 0.5 && st.speed < 0.6 ? 2 : 1) : 0; this.wbT = hike && st.hint === 'board' ? (this.wbT || 0) + dt : 0;
    return hike ? (this.wbT > (n > 3 ? 2.5 : 0.6) && (n <= 3 || this.wbT < 7) ? 'board' : '') : st.hint === 'walk' || this.wkT > (n > 3 ? 5 : 1.5) ? (n > 3 && this.wkT > 10 ? '' : 'walk') : '';
  }

  /* ---------- 每帧 ---------- */
  frame(dt, live) {
    const ui = this.ui, A = ui.adv, H = A.hud, st = A.sim.state, S = ui.set, full = S.hud === 'full', off = S.hud === 'off', touch = ui.input.device === 'touch'; this.idle = st.speed < 0.7 && !['air', 'lift'].includes(st.mode) ? this.idle + dt : 0; const calm = this.idle > 3 && !full;
    vis(this.el, live); if (!live) return; const L = H.lift, busy = !!H.act || !!H.line;
    /* 速度：静止淡出；徒步和坐缆车时不显示 */
    vis(this.speedo, !off && (full || (!calm && !L && st.mode !== 'hike'))); txt(this.spd, String(speed(st.speed, ui.units))); txt(this.unit, UNITS[ui.units][0]); if (this.sub0 && (this.sub0.left -= dt) <= 0) this.sub0 = null; txt(this.sub, full ? `海拔 ${int(st.pos.y)} 米  ${H.region}` : this.sub0 ? this.sub0.t : '');
    this._compass(dt, H, st, off || (calm && this.idle > 7 && !A.data.marker) || ui.rewinding);
    /* 正在进行的活动或线路 */
    vis(this.run, !off && busy && !this.rs); if (busy) this._run(H, dt);
    if (this.rs && ((this.rs.t -= dt) <= 0 || (H.act && this.rs.t < 10))) this.rs = null; vis(this.res, !!this.rs && !off);
    /* 大标题：一次一个 */
    if (!this.now && !this.tk && this.q.length && st.mode !== 'air') { const o = (this.now = this.q.shift()); this.big.classList.toggle('rg', !!o.region); swap(this.big, o.kind || null, h('h2', o.name), o.note ? h('p.t', o.note) : null, o.more ? h('p.c', o.more) : null); this._re(this.big); } if (this.now && !this.tk && (this.now.t -= dt * (this.q.length ? 1.6 : 1)) <= 0) this.now = null;
    if (this.tk) { this.tk.t -= dt; if (this.tk.t <= 0) this.tk = null; } vis(this.trick, !!this.tk && !off); vis(this.big, !!this.now && !this.tk && !ui.rewinding);
    if (this.feed.length && !this.fd) { this.fd = this.feed.shift(); swap(this.side, this.fd.c); this._re(this.side); } if (this.fd && (this.fd.t -= dt * (this.feed.length ? 1.8 : 1)) <= 0) this.fd = null; vis(this.side, !!this.fd);
    /* 下方一条：倒带 > 摔倒 > 缆车 > 可做的事 > 上手提示 */
    if (st.mode === 'crash' || st.mode === 'getup') this.fallT = (this.fallT || 0) + dt; else if (this.fell) { this.fell = false; } const rw = ui.rewinding, fall = !rw && this.fell && this.fallT > 1.1, of = !rw && !fall && !L && !H.moving && H.offer; vis(this.rw, rw); if (rw) this._rw(); vis(this.fall, !!fall && !off); if (fall && this.fk !== ui.input.device) { this.fk = ui.input.device; swap(this.fall, h('button', { type: 'button', 'data-hold': 'rewind' }, this.cap('rewind'), '按住倒带'), h('button', { type: 'button', onclick: () => ui.act('safe') }, this.cap('safe'), '回安全点')); }
    vis(this.lift, !rw && !!L); if (L) this._lift(L, touch); const ok = of ? (of.type === 'lift' ? 'l' + of.lift.id : 'a' + of.act.id) + ui.input.device : ''; if (ok && ok !== this.ok) swap(this.offer, this.cap('interact'), of.type === 'lift' ? h('span', h('b', '乘' + of.lift.name)) : h('span', h('b', of.act.name), h('em', ACT[of.act.kind], h('i'), of.best ? '最佳 ' + ui.actBest(of.act, of.best) : of.act.note))); if (ok) this.ok = ok; vis(this.offer, !!ok);
    if (this.coach && (this.coach.t -= dt) <= 0) this.coach = null; const ls = H.lesson && H.lesson.id !== 'lift' ? H.lesson.text : this.coach ? this.coach.s : '', tk = ls + ui.input.device, on = !!ls && !rw && !fall && !ok && !(L && H.lesson && H.lesson.id !== 'liftlook'); if (ls && tk !== this.tk0) { this.tk0 = tk; swap(this.tip, this.keys(ls)); } vis(this.tip, on);
    const wm = this._walk(dt, st, ui.input.out), safe = wm === 'safe', wo = !!wm && !off && (safe || !on) && !ok && !rw && !fall && !L && (safe || !touch); const wq = wo ? wm + ui.input.device + ui.input.label(safe ? 'safe' : 'walk') : ''; if (wo && this.wk0 !== wq) { this.wk0 = wq; swap(this.wk, safe ? h('button', { type: 'button', onclick: () => ui.act('safe') }, this.cap('safe'), '回安全点') : [this.cap('walk'), h('span', wm === 'walk' ? '步行' : '上板')]); this.wk.classList.toggle('dim', !safe && (A.data.stats.walk || 0) > 3); } vis(this.wk, wo); if (wo && safe) vis(this.tip, false);
  }
  _run(H, dt) {
    const a = H.act, l = H.line, key = a ? 'a' + a.id + a.phase : 'l' + l.id; if (key !== this.rk) { this.rk = key; const t = (this.rt = h('b')), n = (this.rn = h('span.g')), f = (this.rf = h('span.f')); swap(this.run, a ? h('p.k', icon(a.kind), a.name) : h('p.k', diff(l.diff), l.name), h('div.m', t, f), n, (this.rb = h('i.pb'))); }
    if (a) { const go = a.phase !== 'armed', big = a.kind === 'bigair', n = big ? Math.min(3, a.gates) : a.gates, i = big ? a.jumps : a.gate; txt(this.rt, !go ? '准备' : a.kind === 'freestyle' ? clock(a.left, 1) : a.kind === 'gates' || a.kind === 'trees' ? clock(a.time, 1) : int(a.score)); txt(this.rn, !go ? ['gates', 'trees', 'freestyle'].includes(a.kind) ? '往下滑就开始计时' : '往下滑就开始' : a.kind === 'freestyle' ? int(a.score) + ' 分' : big ? `第 ${Math.min(i + 1, n)} 跳，共 ${n} 跳` : a.kind === 'cliff' ? '找到边缘，跳下去' : `${Math.min(i, n)} / ${n}` + (a.kind === 'trees' && a.score ? `  贴树 ${int(a.score)}` : '')); this.rb.style.setProperty('--k', go && n ? i / n : 0); } else { txt(this.rt, clock(l.t, 1)); txt(this.rn, l.valid ? '' : '倒带过，这趟不计最佳'); this.rb.style.setProperty('--k', l.k); }
    if (this.flash) { this.flash.t -= dt; txt(this.rf, this.flash.s); this.rf.className = 'f on ' + this.flash.c; if (this.flash.t <= 0) { this.flash = null; this.rf.className = 'f'; } } else if (this.rf.className !== 'f') this.rf.className = 'f';
  }
  _lift(L, touch) { if (!this.lk || this.lk !== this.ui.input.device) { this.lk = this.ui.input.device; const l = this.ui.adv.C.lifts.find((q) => q.id === this.ui.adv.sim.S.lift.id) || {}; swap(this.lift, h('p', h('b', l.name || '缆车'), (this.lt = h('span'))), h('div.ln', (this.lb = h('i'))), h('button', { type: 'button', 'data-hold': 'jump' }, this.cap('jump'), '按住直接到顶')); } this.lb.style.width = L.k * 100 + '%'; txt(this.lt, '还有' + ago(L.left / 60)); this.lift.style.setProperty('--h', this.ui.skip || 0); }
  _rw() { const u = this.ui, g = (u.adv.rewinding || 0).toFixed(1), left = u.rwLeft / 12; if (!this.rwb) swap(this.rw, h('p', icon('rewind'), (this.rwt = h('b'))), h('div.ln', (this.rwb = h('i')))); txt(this.rwt, `−${g} 秒`); this.rwb.style.width = clamp(left, 0, 1) * 100 + '%'; vis(this.rwb, left > 0.02); }

  /* 指南针：一条刻度，标记按方位排开；远的淡、近的实，出了视野贴边 */
  _compass(dt, H, st, hide) {
    vis(this.comp, !hide); if (hide) return; const yaw = this.ui.host.yaw ? this.ui.host.yaw() : H.heading || 0, W = this.cw || (this.cw = this.comp.offsetWidth || 400), deg = ((yaw * DEG) % 360 + 360) % 360; this.strip.style.transform = `translateX(${(-deg / SPAN + 0.5) * W}px)`; const A = this.ui.adv, ex = []; if (H.gateMark) { const g = H.gateMark, dx = g.x - st.pos.x, dz = g.z - st.pos.z; ex.push({ ...g, dist: Math.hypot(dx, dz), yaw: Math.atan2(dx, -dz) }); }
    if ((this.mt = (this.mt || 0) - dt) <= 0) { this.mt = 0.2; this.ml = A.explorer.marks(st.pos, H.act ? [] : []).slice(0, 9); } const list = [...ex, ...(H.act ? [] : this.ml || [])].map((m) => ({ ...m, yaw: Math.atan2(m.x - st.pos.x, -(m.z - st.pos.z)), dist: Math.hypot(m.x - st.pos.x, m.z - st.pos.z) })); let c = null, cd = 9; const seen = new Set();
    list.forEach((m, i) => { let e = this.pool[i]; if (!e) { e = this.pool[i] = h('span.mk'); this.marks.append(e); } const k = m.kind + (m.type || '') + (m.id || ''); if (e._k !== k) { e._k = k; e.className = 'mk ' + m.kind; swap(e, m.kind === 'poi' ? icon(m.type) : m.kind === 'lift' ? icon('lift') : m.kind === 'marker' ? icon('pin') : m.kind === 'gate' ? h('i.gt') : '?'); } const d = wrap(m.yaw - yaw) * DEG, big = m.kind === 'gate' || m.kind === 'marker', lim = big ? 0.4 : 0.485, x = clamp(d / SPAN, -lim, lim), edge = Math.abs(d / SPAN) > 0.485; e.style.transform = `translateX(${(x + 0.5) * W}px)`; const o = big ? 1 : edge ? 0 : clamp(1.25 - m.dist / 1300, 0.35, 1) * clamp((0.485 - Math.abs(d / SPAN)) * 12, 0, 1); e.style.opacity = o.toFixed(2); e.hidden = false; seen.add(i); const w = Math.abs(d) - (m.kind === 'marker' || m.kind === 'gate' ? 6 : 0); if (!edge && w < cd) { cd = w; c = m; } }); for (let i = list.length; i < this.pool.length; i++) this.pool[i].hidden = true;
    txt(this.goal, c ? (c.kind === 'gate' ? '' : (c.kind === 'clue' ? '没去过的地方 ' : c.name + ' ')) + dist(c.dist) : ''); vis(this.goal, !!c);
  }
  resize() { this.cw = 0; }
}
