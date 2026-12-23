/* 启动进度：下载部分按真实字节数，编译部分按完成的步数。只在启动期间包住 fetch，结束后还原。 */
export const BOOT_BYTES = 21.3e6; // 首次可玩前的素材字节数（test/app 会核对），代码另算
export class Loading {
  constructor(el) { this.el = el; this.bar = el.querySelector('i'); this.txt = el.querySelector('p'); this.pct = el.querySelector('span'); this.got = 0; this.shown = 0; this.steps = 0; this.of = 1; this.marks = [['开始', performance.now()]]; this.files = []; const f = (this.f0 = window.fetch), me = this;
    this.f1 = window.fetch = async function (...a) { const r = await f.apply(window, a); if (!r.ok || !r.body || !/^http/.test(r.url)) return r; const rd = r.body.getReader(), q = { url: r.url.split('/').pop(), bytes: 0 }; me.files.push(q); const b = new ReadableStream({ async pull(c) { const { done, value } = await rd.read(); if (done) { c.close(); return; } q.bytes += value.byteLength; me.got += value.byteLength; me.draw(); c.enqueue(value); }, cancel(e) { return rd.cancel(e); } }); const o = new Response(b, { status: r.status, statusText: r.statusText, headers: r.headers }); Object.defineProperty(o, 'url', { value: r.url }); return o; }; }
  say(s) { this.txt.textContent = s; this.marks.push([s, performance.now()]); this.draw(); }
  work(done, of) { this.steps = done; this.of = of; this.draw(); }
  draw() { const v = 0.8 * Math.min(1, this.got / BOOT_BYTES) + 0.2 * (this.steps / this.of); this.shown = Math.max(this.shown, Math.min(1, v)); if (this.bar) this.bar.style.transform = `scaleX(${this.shown.toFixed(4)})`; if (this.pct) this.pct.textContent = Math.floor(this.shown * 100) + '%'; }
  /* 收尾：淡出后移除，返回各阶段毫秒数 */
  done(now) { if (window.fetch === this.f1) window.fetch = this.f0; this.shown = 1; this.draw(); if (now) this.el.hidden = true; else { this.el.classList.add('out'); setTimeout(() => { this.el.hidden = true; }, 900); } this.marks.push(['完成', performance.now()]); return this.times = this.marks.slice(0, -1).map(([n, t], i) => ({ 阶段: n, 毫秒: Math.round(this.marks[i + 1][1] - t) })); }
}
