/* 看哪儿：鼠标、右摇杆、触屏拖动都走这里，限制和回正只有这一份。纯数学，可在 Node 里测。
   yaw 0 = 镜头本来的方向，向右为正；pitch 向上为正，弧度。
   第一人称按人的身体限：以前进方向为中线左右各 80°，相对躯干上抬 45°、下看 65°；越接近极限阻力越大，到头是软停。
   第三人称水平绕整圈，机位俯仰 -10°～60°。
   鼠标还在动就绝不回正；停手 1.2 秒后才慢慢转回去，速度越快回得越快，站着不动不回。 */
const D = Math.PI / 180, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const LIMIT = { yaw: 80 * D, up: 45 * D, down: 65 * D, roll: 12 * D, orbitLo: -10 * D, orbitHi: 60 * D, soft: 0.42, wait: 1.2 };
/* 朝极限走时还剩几成力：离极限 soft 以外不受影响，越近越推不动 */
const give = (v, d, lo, hi) => { const left = d > 0 ? hi - v : v - lo, k = clamp(left / Math.min(LIMIT.soft, (hi - lo) / 2), 0, 1); return k * (2 - k); };
export class LookCtl {
  constructor() { this.auto = true; this.reset(); this.lo = -LIMIT.yaw; this.hi = LIMIT.yaw; this.plo = -LIMIT.down; this.phi = LIMIT.up; this.free = false; this.gain = 1; }
  reset() { this.yaw = this.pitch = this.vy = this.vp = 0; this.since = 99; this.use = this.moved = 0; }
  /* 这一帧的限制。free：水平不限（第三人称） */
  bounds(o) { Object.assign(this, o); }
  add(dy, dp) {
    if (!Number.isFinite(dy) || !Number.isFinite(dp)) return; this.since = 0; this.vy = this.vp = 0; this.moved = Math.min(0.12, this.moved + Math.abs(dy) + Math.abs(dp)); dy *= this.gain; dp *= this.gain;
    /* 甩得再猛也拆成小步走，阻力才一直有效，不会一步冲过头 */
    const n = Math.min(400, Math.max(1, Math.ceil(Math.max(Math.abs(dy), Math.abs(dp)) / 0.03))); dy /= n; dp /= n; for (let i = 0; i < n; i++) { if (dy) this.yaw = this.free ? wrap(this.yaw + dy) : clamp(this.yaw + dy * give(this.yaw, dy, this.lo, this.hi), Math.min(this.yaw, this.lo), Math.max(this.yaw, this.hi)); if (dp) this.pitch = clamp(this.pitch + dp * give(this.pitch, dp, this.plo, this.phi), Math.min(this.pitch, this.plo), Math.max(this.pitch, this.phi)); }
  }
  /* speed 当前速度；hold 为真时不回正（缆车上、暂停） */
  step(dt, speed, hold = false) {
    /* use：玩家正拿着视角的程度 0..1。转过两三度才算数，手碰一下不算；停手 0.8 秒后平滑放开，自动跟随再接回来 */
    this.since += dt; const to = this.since < 0.8 ? sm(0.02, 0.09, this.moved) : 0; this.use += (to - this.use) * (1 - Math.exp(-dt * (to > this.use ? 14 : 2.6))); if (this.since > 0.8) this.moved = 0; if (this.use < 1e-3) this.use = 0;
    const k = 1 - Math.exp(-dt * 9); // 中线自己挪了（换脚、转弯），越界的部分平滑收回来
    if (!this.free) { if (this.yaw > this.hi) this.yaw += (this.hi - this.yaw) * k; if (this.yaw < this.lo) this.yaw += (this.lo - this.yaw) * k; } if (this.pitch > this.phi) this.pitch += (this.phi - this.pitch) * k; if (this.pitch < this.plo) this.pitch += (this.plo - this.pitch) * k;
    if (!this.auto || hold || this.since < LIMIT.wait || speed < 0.6) { this.vy = this.vp = 0; return; }
    const w = 1.1 + 2.3 * sm(1, 18, speed), f = (x, v) => { const e = Math.exp(-w * dt), q = (v + w * x) * dt; return [(x + q) * e, (v - w * q) * e]; }; [this.yaw, this.vy] = f(this.yaw, this.vy); [this.pitch, this.vp] = f(this.pitch, this.vp); if (Math.abs(this.yaw) < 1e-4 && Math.abs(this.vy) < 1e-4) this.yaw = this.vy = 0; if (Math.abs(this.pitch) < 1e-4 && Math.abs(this.vp) < 1e-4) this.pitch = this.vp = 0;
  }
  /* 玩家正在自己看：镜头的自动动作（发现地点、抓板绕机位）都让开 */
  get mine() { return this.since < LIMIT.wait || Math.abs(this.yaw) > 0.05 || Math.abs(this.pitch) > 0.05; }
  /* 给人物的头：yaw / pitch 相对前进方向，w 影响大小。镜头绕到身后时头不跟着拧 */
  head(rel = 0) { const a = this.free ? this.yaw : this.yaw + rel, k = Math.abs(wrap(a)); return { yaw: clamp(wrap(a), -LIMIT.yaw, LIMIT.yaw), pitch: clamp(this.pitch, -LIMIT.down, LIMIT.up), w: sm(0.02, 0.2, Math.hypot(this.yaw, this.pitch)) * (this.free ? 1 - sm(LIMIT.yaw, 2.3, k) : 1) }; }
}
