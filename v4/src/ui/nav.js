/* 焦点导航：方向键、手柄十字键和摇杆在页面里走，按几何位置找下一个。鼠标悬停也移动焦点，样式只写一套 */
export class Nav {
  constructor() { this.root = null; this.hold = {}; }
  set(root, first) { this.root = root; const f = first || ['[data-first]', '[aria-current]', '[aria-pressed=true]', '[aria-selected=true]'].map((q) => root && root.querySelector(q)).find(Boolean) || this.list().find((e) => !e.matches('.bk')); if (f) f.focus({ preventScroll: true }); }
  list() { return this.root ? [...this.root.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]')].filter((e) => e.offsetParent !== null && !e.closest('[inert]')) : []; }
  get cur() { const a = document.activeElement; return this.root && this.root.contains(a) ? a : null; }
  move(dx, dy) {
    const l = this.list(), c = this.cur; if (!l.length) return; if (!c || !l.includes(c)) { l[0].focus(); return; } if (dx && c.type === 'range') { const s = +c.step || 1; c.value = +c.value + dx * s * (c.dataset.jump || 1); c.dispatchEvent(new Event('input', { bubbles: true })); return; }
    const a = c.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let b = null, bs = Infinity; for (const e of l) { if (e === c) continue; const r = e.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay, f = dx ? x * dx : y * dy; if (f < 3) continue; const gap = dx ? Math.max(0, dx > 0 ? r.left - a.right : a.left - r.right) : Math.max(0, dy > 0 ? r.top - a.bottom : a.top - r.bottom), side = dx ? Math.max(0, Math.abs(y) - (a.height + r.height) / 2) : Math.max(0, Math.abs(x) - (a.width + r.width) / 2), s = gap + f * 0.15 + side * (dx ? 5 : 2.2); if (s < bs) { bs = s; b = e; } }
    if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
  press() { const c = this.cur; if (c && c.type !== 'range') c.click(); }
  /* 手柄：按住连发 */
  pad(nav, dt) { for (const [k, dx, dy] of [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]]) { if (!nav[k]) { this.hold[k] = 0; continue; } const t = this.hold[k] || 0; if (!t || t > 0.42) { this.move(dx, dy); if (t) this.hold[k] = 0.32; } this.hold[k] = (this.hold[k] || 0) + dt; } }
}
