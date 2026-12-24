/* 固定步长推进 + 渲染插值。物理每步 1/240 s；渲染取「最后两步」之间的插值，帧时间怎么抖画面都匀速。
   用法：const L = new Stepper(sim); L.advance(dt, input); 渲染端只读 L.view。纯 JS，可在 Node 里测。 */
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ANG = new Set(['yaw', 'heading', 'hikeYaw']), isQ = (o) => 'w' in o && 'x' in o && 'y' in o && 'z' in o;
/* 数字线性插值，角度走近路，四元数归一化插值，其它（字符串、布尔、数组）取新值 */
export function blend(a, b, f, out = {}, key) {
  if (isQ(b)) { const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1; let l = 0; for (const k of ['x', 'y', 'z', 'w']) { out[k] = a[k] * s + (b[k] - a[k] * s) * f; l += out[k] * out[k]; } l = 1 / Math.sqrt(l || 1); out.x *= l; out.y *= l; out.z *= l; out.w *= l; return out; }
  for (const k in out) if (!(k in b)) delete out[k];
  for (const k in b) {
    const v = b[k], u = a ? a[k] : undefined;
    if (typeof v === 'number') { out[k] = typeof u !== 'number' || !Number.isFinite(u) || !Number.isFinite(v) ? v : k === 'phase' && v < u ? v : ANG.has(k) ? v + wrap(u - v) * (1 - f) : u + (v - u) * f; } // phase 是循环量，绕回时不插
    else if (v && typeof v === 'object' && !Array.isArray(v)) { const o = out[k] && typeof out[k] === 'object' ? out[k] : {}; out[k] = blend(u && typeof u === 'object' ? u : v, v, f, o, k); } else out[k] = v;
  }
  return out;
}
export class Stepper {
  constructor(sim, { max = 0.1 } = {}) { this.sim = sim; this.h = sim.P.step; this.max = max; this.view = {}; this.reset(); }
  /* 传送、倒带后调用：不在两个地点之间插值 */
  reset() { this.acc = 0; this.cut = this.sim.state.cut; this.prev = { ...this.sim.state }; this.alpha = 1; blend(this.sim.state, this.sim.state, 1, this.view); }
  /* 返回走了几步。dt 封顶 max 秒（主循环按帧率放宽到 0.25，见 perf.js 的 DtCap） */
  advance(dt, input) {
    const S = this.sim, h = this.h; /* 屏幕比物理快时有的帧一步都不走，一次性按键留给下一帧 */ if (this.late && input) { if (!input.act) input.act = this.late.act; input.walk = input.walk || this.late.walk; this.late = null; } this.acc += Math.min(this.max, Math.max(0, Number.isFinite(dt) ? dt : 0)); const n = Math.floor(this.acc / h + 1e-9);
    if (!n && input && (input.act || input.walk)) this.late = { act: input.act, walk: input.walk };
    if (n > 0) { this.acc = Math.max(0, this.acc - n * h); if (n > 1) { S.step((n - 1) * h, input); if (input) { input.act = 0; input.walk = false; } } this.prev = { ...S.state }; S.step(h, input); }
    /* 物理用 state.cut 计数告知位置不连续（倒带、读档、回安全点、瞬移、跳过缆车）。画面停在原地，由调用方切镜头并 reset()。sim.reset() 不加计数，所以再按距离判断一次 */
    const a = this.view.pos, b = S.state.pos; this.jumped = (S.state.cut !== undefined && S.state.cut !== this.cut) || !!a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1.2 + (S.state.speed + 4) * Math.min(this.max, dt || 0) * 1.6; if (this.jumped) return n;
    this.alpha = Math.min(1, this.acc / h); blend(this.prev, S.state, this.alpha, this.view); return n;
  }
  /* 倒带时物理是一格一格往回跳的，画面平滑地追 */
  glide(f) { this.acc = 0; this.cut = this.sim.state.cut; this.prev = { ...this.sim.state }; blend(this.view, this.sim.state, f, this.view); }
}
