/* 帧时间相关的三件事，纯 JS，可在 Node 里测：动态分辨率、一帧最多补多少物理时间、首次运行按实测挑画质。 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/* 动态分辨率。k 是相对满档的比例。
   降：平均帧时间超过 19.5 ms 就降一格。
   升：60 Hz 的屏幕帧时间最低就是 16.7 ms，看不出还有没有余量，只能试：稳稳跑满 5 秒就升一格，盯 3 秒，又卡就退回，
   并把那一格记成顶；过 60 秒再试，每失败一次等的时间翻倍，最多 10 分钟。best 会存进存档，下次开局直接用。 */
export const DYN = { slow: 19.5, ok: 17.6, down: 0.9, up: 1.09, calm: 5, watch: 3, hold: 60, holdMax: 600 };
export class DynRes {
  constructor(min, start = 1) { this.min = min; this.k = clamp(start, min, 1); this.ema = 16.7; this.good = 0; this.since = 0; this.trial = null; this.cap = 1; this.hold = DYN.hold; this.wait = 0; }
  /* ms 这一帧的真实间隔；返回 true 表示 k 变了，要改尺寸 */
  frame(ms) {
    if (!(ms > 0) || ms > 250) return false; const s = ms / 1000, D = DYN; this.ema += (ms - this.ema) * (1 - Math.exp(-s / 0.35)); this.since += s; if (this.wait > 0 && (this.wait -= s) <= 0) this.cap = 1; if (this.since < 1) return false;
    if (this.ema > D.slow) { this.good = 0; const was = this.k; if (this.trial !== null) { this.k = this.trial; this.cap = this.trial; this.wait = this.hold; this.hold = Math.min(D.holdMax, this.hold * 2); this.trial = null; } else this.k = Math.max(this.min, this.k * D.down); this.since = 0; this.ema = 16.7; return this.k !== was; }
    if (this.trial !== null && this.since > D.watch) this.trial = null; this.good = this.ema < D.ok ? this.good + s : 0;
    if (this.trial === null && this.good > D.calm && this.k < this.cap - 1e-6) { this.trial = this.k; this.k = Math.min(1, this.cap, this.k * D.up); if (this.k > 0.985) this.k = 1; this.good = 0; this.since = 0; return true; } return false;
  }
}
/* 一帧最多补多少秒。平时 0.1：偶尔卡一下宁可慢一拍，不让人瞬间往前冲好几米。
   一直低于 10 帧时放宽，最多 0.25，也就是 4 帧以上都按真实速度走；再低才会变慢。 */
export class DtCap { constructor() { this.avg = 1 / 60; } take(s) { if (!(s > 0)) return 0.001; const cap = clamp(this.avg * 1.6, 0.1, 0.25); this.avg += (Math.min(s, 0.4) - this.avg) * 0.15; return clamp(s, 0.001, cap); } }
/* 首次运行：在 at 档实测一帧要 ms 毫秒（等显卡画完），推算别的档，挑 12.5 ms 以内最好的。极高只由玩家自己选。
   COST 是各档一帧相对「中」的开销 */
export const COST = { low: 0.45, mid: 1, high: 2.1, ultra: 3.4 }, FRAME = 12.5;
export function pickTier(at, ms) { if (!(ms > 0)) return at; const mid = ms / COST[at]; for (const k of ['high', 'mid']) if (mid * COST[k] <= FRAME) return k; return 'low'; }
/* 反复画同一帧，最多 sec 秒；draw 要等显卡画完才返回。去掉开头几帧，取中位数 */
export function measure(draw, sec = 2, now = () => performance.now()) { const t0 = now(), a = []; while (a.length < 90 && now() - t0 < sec * 1000) { const t = now(); draw(); a.push(now() - t); } const b = a.slice(Math.min(6, a.length >> 2)).sort((x, y) => x - y); return b[b.length >> 1]; }
