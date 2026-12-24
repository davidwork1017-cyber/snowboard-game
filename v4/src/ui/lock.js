/* 鼠标锁定。进游戏就锁，移动即转视角；开菜单、地图、拍照时放开。
   浏览器不给锁（没有手势、刚按过 Esc 要等一会、嵌在别的页面里）就退回按住拖动，之后每次按键或点击再试一次。
   Esc 由浏览器先收走：锁定时按 Esc 页面只会收到「锁没了」，所以在玩的时候丢锁就当作按了暂停。 */
export class MouseLock {
  /* el 锁在哪个元素上；want() 现在该不该锁；look(dx, dy)；lost() 玩的时候锁被收走 */
  constructor({ el, want, look, lost, change }) {
    Object.assign(this, { el, want, look, lost, change }); this.on = false; this.mine = false; this.fails = 0; this.asking = false; this.skip = 0; const D = document;
    D.addEventListener('pointerlockchange', () => { const on = D.pointerLockElement === this.el; this.asking = false; if (on === this.on) return; this.on = on; if (on) { this.fails = 0; this.skip = 2; if (!this.want()) { this.release(); return; } } const byUs = this.mine; this.mine = false; if (this.change) this.change(on); if (!on && !byUs && this.want()) this.lost(); });
    D.addEventListener('pointerlockerror', () => { this._no(); });
    D.addEventListener('mousemove', (e) => { if (!this.on) return; if (this.skip > 0) { this.skip--; return; } /* 刚锁上时有的浏览器会报一次很大的位移 */ const c = (v) => (Number.isFinite(v) ? Math.max(-400, Math.min(400, v)) : 0); this.look(c(e.movementX), c(e.movementY)); });
    for (const n of ['pointerdown', 'keydown']) addEventListener(n, (e) => { if (e.pointerType === 'touch' || e.code === 'Escape') return; this.ask(); });
  }
  _no() { if (this.asking) { this.asking = false; this.fails++; } }
  ask() {
    if (this.on || this.asking || !this.want() || !this.el.requestPointerLock) return; this.asking = true; try { const p = this.el.requestPointerLock(); if (p && p.catch) p.catch(() => this._no()); } catch { this._no(); } setTimeout(() => { if (this.asking) this._no(); }, 1500);
  }
  release() { if (!this.on && !this.asking) return; this.mine = this.on; try { document.exitPointerLock(); } catch { /* 没锁上 */ } }
  /* 界面状态变了就调：该锁就试着锁，不该锁就放开 */
  sync() { if (this.want()) this.ask(); else this.release(); }
}
