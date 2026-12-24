/* 输入：键盘、手柄、触屏合成一份给 sim 的输入，外加一次性动作（地图、倒带……）。
   动作名 → 键位可改；手柄按标准映射。device 记住最近用的是哪种，提示文字跟着换。 */
export const BIND = { left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], crouch: ['KeyW', 'ArrowUp'], brake: ['KeyS', 'ArrowDown'], jump: ['Space'], grab1: ['KeyJ'], grab2: ['KeyK'], grab3: ['KeyL'], interact: ['KeyE'], walk: ['KeyF'], rewind: ['KeyR'], safe: ['KeyT'], retry: ['KeyG'], view: ['KeyC'], map: ['KeyM', 'Tab'], photo: ['KeyP'], hud: ['KeyH'], pause: ['Escape'] };
export const BIND_NAME = { left: '左转', right: '右转', crouch: '压低 / 蹬行', brake: '刹车', jump: '起跳', grab1: '抓板头', grab2: '抓板尾', grab3: '抓板腰', interact: '互动', walk: '步行 / 上板', rewind: '倒带', safe: '回安全点', retry: '重来', view: '切换视角', map: '地图', photo: '拍照', hud: '显示 / 隐藏界面', pause: '暂停' };
/* 新默认键要是已经被玩家绑给了别的动作，就往后挑一个空着的，不抢玩家自己设的 */
const SPARE = { walk: ['KeyF', 'KeyG', 'KeyB', 'KeyN'], retry: ['KeyG', 'KeyB', 'KeyN', 'KeyV'] };
/* 标准映射：0 A 1 B 2 X 3 Y 4 LB 5 RB 6 LT 7 RT 8 选择 9 开始 10 左摇杆 11 右摇杆 12–15 上下左右 */
const PAD = { jump: 0, interact: 1, grab2: 2, view: 3, grab1: 4, grab3: 5, brake: 6, crouch: 7, map: 8, pause: 9, photo: 12, safe: 13, rewind: 14, retry: 15, walk: 10, hud: 11 };
const PADN = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', '视图键', '菜单键', '按下左摇杆', '按下右摇杆', '上', '下', '左', '右'];
const KEYN = { Space: '空格', Escape: 'Esc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', AltLeft: '左 Alt', AltRight: '右 Alt', Enter: '回车', Tab: 'Tab', Backspace: '退格', Comma: '，', Period: '。', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`', Minus: '-', Equal: '=' };
export const keyName = (c) => KEYN[c] || c.replace(/^Key|^Digit/, '').replace(/^Numpad/, '小键盘 ');
const dead = (v, d = 0.14) => (Math.abs(v) < d ? 0 : Math.sign(v) * (Math.abs(v) - d) / (1 - d)), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Input {
  /* on(动作, 按下?)：一次性动作；look(dx, dy)：转视角的像素量 */
  constructor({ settings, on, look, target = window }) {
    this.set = settings; this.on = on; this.look = look; this.keys = new Set(); this.touch = { x: 0, y: 0, jump: false, grab: 0, on: false }; this.pad = null; this.padPrev = []; this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'key'; this.enabled = false; this.capture = null; this.steer = 0; this.out = { steer: 0, crouch: 0, brake: 0, jump: false, spin: 0, flip: 0, grab: 0, push: 0, interact: false, walk: false, move: null, face: null }; this.mv = { x: 0, z: 0 }; this.yaw = 0; this.first = false; this.walkQ = false; this.drag = null;
    const L = (t, e, f, o) => t.addEventListener(e, f, o); L(target, 'keydown', (e) => this._down(e)); L(target, 'keyup', (e) => { this.keys.delete(e.code); const a = this.action(e.code); if (a) this.on(a, false, e); }); L(target, 'blur', () => this.release());
    L(target, 'gamepaddisconnected', () => { this.pad = null; if (this.device === 'pad') this._dev('key'); }); L(target, 'pointerdown', (e) => { if (e.pointerType === 'touch') this._dev('touch'); else if (this.device === 'touch') this._dev('key'); }, true);
  }
  _dev(d) { if (this.device !== d) { this.device = d; if (this.onDevice) this.onDevice(d); } }
  binds(a) {
    const B = this.set().bind, b = B[a]; if (b && b.length) return b; if (!SPARE[a]) return BIND[a] || [];
    const used = new Set(a === 'retry' ? this.binds('walk') : []); for (const k in BIND) if (k !== a && B[k]) for (const c of B[k]) used.add(c); const c = SPARE[a].find((q) => !used.has(q)); return c ? [c] : [];
  }
  action(code) { for (const a in BIND) if (this.binds(a).includes(code)) return a; return null; }
  /* 改键：同一个键从别的动作上拿走 */
  rebind(a, code) { const b = this.set().bind; for (const k in BIND) if (k !== a && this.binds(k).includes(code)) b[k] = this.binds(k).filter((c) => c !== code); b[a] = [code, ...this.binds(a).filter((c) => c !== code).slice(1)]; }
  release() { this.keys.clear(); this.walkQ = false; Object.assign(this.touch, { x: 0, y: 0, jump: false, grab: 0 }); this.on('rewind', false); }
  _down(e) {
    if (this.capture) { e.preventDefault(); e.stopPropagation(); const f = this.capture; this.capture = null; f(e.code); return; } if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return; if (e.ctrlKey || e.metaKey) return; this._dev('key'); const a = this.action(e.code);
    if (this.enabled && a) e.preventDefault(); if (e.repeat) return; if (a) this.keys.add(e.code); this.on(a, true, e);
  }
  held(a) { return this.binds(a).some((c) => this.keys.has(c)) || (this.pad && this.pad.b[PAD[a]] > 0.4); }
  /* 每帧读一次手柄；返回 false 表示没有 */
  poll() {
    let g = null; try { for (const p of (navigator.getGamepads && navigator.getGamepads()) || []) if (p && p.connected && p.mapping === 'standard') { g = p; break; } } catch { /* 不支持就当没有 */ } if (!g) { this.pad = null; return false; }
    const b = g.buttons.map((q) => q.value || +q.pressed), ax = g.axes.map((v) => dead(v)); if (b.some((v) => v > 0.4) || ax.some((v) => Math.abs(v) > 0.3)) this._dev('pad'); this.pad = { raw: g, b, ax }; for (const a in PAD) { const now = b[PAD[a]] > 0.4, was = this.padPrev[PAD[a]] > 0.4; if (now !== was) this.on(a, now, null, true); } const nav = [['up', 12, 1, -1], ['down', 13, 1, 1], ['left', 14, 0, -1], ['right', 15, 0, 1]]; this.nav = {}; for (const [k, i, ai, s] of nav) this.nav[k] = b[i] > 0.4 || ax[ai] * s > 0.55; this.padPrev = b; return true;
  }
  rumble(strong, weak, ms) { if (!this.set().rumble || !this.pad || this.device !== 'pad') return; const v = this.pad.raw.vibrationActuator; if (v && v.playEffect) try { v.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }).catch(() => {}); } catch { /* 有的手柄没马达 */ } }
  /* 合成 sim 输入。方向键在地上转弯、空中转体；前后在空中是翻转 */
  sample(st, dt) {
    const o = this.out, p = this.pad, t = this.touch, air = st.mode === 'air'; let x = +this.held('right') - +this.held('left'), y = 0; const up = this.held('crouch'), dn = this.held('brake');
    if (p) { if (p.ax[0]) x = p.ax[0]; y = -(p.ax[1] || 0); } if (t.on) { x = t.x; y = t.y; } x = clamp(x, -1, 1); const an = p && p.ax[0] ? 1 : t.on ? 1 : 0; // 键盘直接给 0 或 ±1，按住逐渐加力由物理做；手柄和触屏标成模拟量
    this.steer += clamp(x - this.steer, -dt * (an ? 14 : x ? 4.2 : 7), dt * (an ? 14 : x ? 4.2 : 7)); const pb = p ? p.b[6] : 0, pc = p ? p.b[7] : 0; o.steer = an ? this.steer : x; o.analog = !!an; o.crouch = air ? 0 : Math.max(+up && !(p && !this.binds('crouch').some((c) => this.keys.has(c))) ? 1 : 0, pc, t.on ? Math.max(0, y) : 0); o.brake = air ? 0 : Math.max(this.binds('brake').some((c) => this.keys.has(c)) ? 1 : 0, pb, t.on ? Math.max(0, -y) : 0);
    o.jump = this.held('jump') || t.jump; o.spin = air || o.jump ? x : 0; o.flip = air ? clamp((up ? 1 : 0) - (dn ? 1 : 0) + (Math.abs(y) > 0.45 ? y : 0), -1, 1) : 0; o.grab = air ? (this.held('grab1') ? 1 : this.held('grab2') ? 2 : this.held('grab3') ? 3 : t.grab) : 0; o.push = !air && (st.mode === 'hike' || st.speed < 4) ? Math.max(o.crouch, p && y > 0.4 ? y : 0) : 0; if (st.mode === 'hike' && p && y < -0.4) o.brake = 1; o.interact = false;
    /* 步行：四个方向相对镜头，换成世界方向交给物理；转弯、刹车、蹬都归零。第一人称时身体跟着视线转（face） */
    const wk = st.mode === 'hike'; o.walk = this.walkQ; this.walkQ = false; o.move = null; o.face = null; if (wk) { let f = +this.keyed('crouch') - +this.keyed('brake'), s = x; if (Math.abs(y) > 0.12) f = y; const l = Math.max(1, Math.hypot(s, f)), S = Math.sin(this.yaw), C = Math.cos(this.yaw); s /= l; f /= l; this.mv.x = S * f + C * s; this.mv.z = -C * f + S * s; o.move = this.mv; o.face = this.first ? this.yaw : null; o.steer = o.crouch = o.brake = o.push = o.spin = 0; }
    if (p && (p.ax[2] || p.ax[3])) this.look(p.ax[2] * 900 * dt * this.set().look, p.ax[3] * 600 * dt * this.set().look * (this.set().invertY ? -1 : 1)); return o;
  }
  keyed(a) { return this.binds(a).some((c) => this.keys.has(c)); }
  walk() { this.walkQ = true; } // F：下板、上板，只送一次
  /* 当前设备上某个动作叫什么 */
  label(a) {
    if (this.device === 'pad') return { steer: '左摇杆', look: '右摇杆', grab: 'X / LB / RB', push: 'RT' }[a] || PADN[PAD[a]] || a; if (this.device === 'touch') return { steer: '左侧摇杆', look: '拖动画面', brake: '摇杆往下', crouch: '摇杆往上', push: '摇杆往上', jump: '跳跃', grab: '抓板', interact: '提示按钮', walk: '步行按钮', rewind: '倒带', map: '地图', view: '暂停里的视角', retry: '重来', safe: '暂停里的安全点', pause: '暂停' }[a] || a;
    const k = (q) => keyName(this.binds(q)[0] || '未设'); return { steer: k('left') + ' ' + k('right'), look: '拖动鼠标', grab: [1, 2, 3].map((i) => k('grab' + i)).join(' '), push: k('crouch') }[a] || k(a);
  }
}
