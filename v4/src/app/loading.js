/* 启动进度：下载部分按真实字节数，编译部分按完成的步数。只在启动期间包住 fetch，结束后还原。 */
import { steady, steadyImages } from './net.js';
import { L } from '../i18n/index.js';
export const BOOT_BYTES = 21.3e6; // 首次可玩前的素材字节数（test/app 会核对），代码另算
export class Loading {
  constructor(el, ImageLoader) { this.el = el; this.bar = el.querySelector('i'); this.txt = el.querySelector('p'); this.pct = el.querySelector('span'); this.got = 0; this.shown = 0; this.steps = 0; this.of = 1; this.marks = [['开始', performance.now()]]; this.files = []; this.again = 0; const me = this, on = (i) => { me.again = i; me.hint(L('网络不太稳，正在重试（{i}/3）', { i })); };
    this.f0 = window.fetch; this.f1 = window.fetch = steady((a, b) => me.f0.call(window, a, b), { onRetry: on, onBytes: (n, name) => { me.got += n; let q = me.files.find((f) => f.url === name); if (!q) me.files.push((q = { url: name, bytes: 0 })); q.bytes += n; if (n > 0 && me.again) { me.again = 0; me.hint(''); } me.draw(); } }); if (ImageLoader) this.f2 = steadyImages(ImageLoader, { onRetry: on }); }
  /* 重试时盖住当前那句话，恢复下载后换回来 */
  hint(s) { this.txt.textContent = s || this.now || ''; }
  say(s) { this.now = L(s); this.txt.textContent = this.now; if (this.txt.firstChild) this.txt.firstChild.zh = s; /* 换语言时照原文重写 */ this.marks.push([s, performance.now()]); this.draw(); }
  work(done, of) { this.steps = done; this.of = of; this.draw(); }
  draw() { const v = 0.8 * Math.min(1, this.got / BOOT_BYTES) + 0.2 * (this.steps / this.of); this.shown = Math.max(this.shown, Math.min(1, v)); if (this.bar) this.bar.style.transform = `scaleX(${this.shown.toFixed(4)})`; if (this.pct) this.pct.textContent = Math.floor(this.shown * 100) + '%'; }
  /* 收尾：淡出后移除，返回各阶段毫秒数 */
  done(now) { if (window.fetch === this.f1) window.fetch = this.f0; if (this.f2) this.f2(); this.shown = 1; this.draw(); if (now) this.el.hidden = true; else { this.el.classList.add('out'); setTimeout(() => { this.el.hidden = true; }, 900); } this.marks.push(['完成', performance.now()]); return this.times = this.marks.slice(0, -1).map(([n, t], i) => ({ 阶段: n, 毫秒: Math.round(this.marks[i + 1][1] - t) })); }
}
