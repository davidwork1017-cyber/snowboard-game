/* 演示：依次去八个区，自动驾驶顺坡滑一段，隔一阵换一次视角。滑不动、摔住、选不到路都会直接去下一处，不会停在原地。 */
import { Autopilot } from '../sim/index.js';
import { settle } from './spawns.js';
export const TOUR = [['resort', 'resort'], ['summit', 'summit'], ['bowl', 'bowl'], ['glacier', 'glacier'], ['cliffs', 'cliffs'], ['forest', 'forest'], ['canyon', 'canyon'], ['lake', 'lake']];
/* 从 (x,z) 顺着能滑的最大落差走一条折线：避开过陡、上坡、密树，转折不急 */
export function descent(T, x, z, { n = 26, R = 28 } = {}) {
  const P = []; let h = T.height(x, z), pa = null; for (let k = 0; k < n; k++) { let b = null; for (let a = 0; a < 32; a++) { const an = a / 32 * Math.PI * 2, turn = pa === null ? 0 : Math.abs(Math.atan2(Math.sin(an - pa), Math.cos(an - pa))); if (turn > 1.1) continue; const dx = Math.sin(an), dz = -Math.cos(an), x1 = x + dx * R, z1 = z + dz * R, h1 = T.height(x1, z1), g = (h - h1) / R; if (g < 0.05) continue; let st = 0, up = 0, y = h; for (let i = 1; i <= 7; i++) { const q = T.height(x + dx * R * i / 7, z + dz * R * i / 7); st = Math.max(st, (y - q) / (R / 7)); up = Math.max(up, q - y); y = q; } if (st > 0.95 || up > 0.35) continue; const t = T.collidersNear ? T.collidersNear(x1, z1, 6).length + T.collidersNear(x + dx * R / 2, z + dz * R / 2, 4).length : 0, rock = T.surface(x1, z1).type === 'rock' ? 0.2 : 0, v = Math.min(g, 0.42) - turn * 0.08 - t * 0.06 - rock; if (!b || v > b.v) b = { v, an, x: x1, z: z1, h: h1 }; } if (!b) break; x = b.x; z = b.z; h = b.h; pa = b.an; P.push({ x, z }); } return P;
}
/* 某个地点附近能滑得够长的起点和路线；就近选不出时往四周找 */
export function route(T, p) {
  const s = settle(T, p); let path = descent(T, s.x, s.z), b = { s, path }; for (let k = 1; k < 40 && b.path.length < 14; k++) { const d = 420 * Math.sqrt(k / 40), a = k * 2.39996, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (T.fall(x, z).slope < 0.12 || T.surface(x, z).type === 'lake' || (T.collidersNear && T.collidersNear(x, z, 5).length)) continue; path = descent(T, x, z); if (path.length > b.path.length) b = { s: { ...p, x, z, slope: T.fall(x, z).slope }, path }; } return b;
}
export class Demo {
  /* go(点, 速度) 负责传送并返回 Promise；view(v) 切视角 */
  constructor({ sim, T, go, view, dress, hold = 48 }) { Object.assign(this, { sim, T, go, view, dress, hold, n: -1, t: 0, vt: 0, pilot: null, busy: false, first: false, log: [] }); }
  async next(why = '') {
    if (this.busy) return; this.busy = true; this.pilot = null; if (this.n >= 0) this.log.push({ region: this.id, secs: +this.t.toFixed(1), dist: Math.round(this.sim.state.odometer - this.o0), why }); try { for (let k = 0; k < TOUR.length; k++) { // 选不到路就跳过这一处
      this.n = (this.n + 1) % TOUR.length; const [id, poi] = TOUR[this.n], p = this.T.pois.find((q) => q.id === poi); if (!p) continue; this.id = id; if (this.T.load) await this.T.load(p.x, p.z, 1100); const { s, path } = route(this.T, p); if (path.length < 5) continue; if (this.dress) this.dress(this.n); await this.go({ ...s, yaw: Math.atan2(path[0].x - s.x, s.z - path[0].z) }, 5); this.pilot = new Autopilot(this.sim, { speed: 15 }); this.pilot.setRoute(path); break; } } catch (e) { console.warn('演示换点失败', e.message); }
    this.t = 0; this.vt = 0; this.slow = 0; this.o0 = this.sim.state.odometer; this.busy = false; if (!this.pilot) this.t = this.hold - 3; // 没有路线时三秒后再试下一处
  }
  /* 每帧一次，返回输入 */
  input(dt) {
    const st = this.sim.state; if (!this.pilot && !this.busy && this.n < 0) this.next(); if (this.busy || !this.pilot) { this.t += dt; if (!this.busy && this.t > this.hold) this.next('没有路线'); return { brake: 1 }; }
    this.t += dt; this.vt += dt; this.slow = st.speed < 0.8 || st.mode === 'hike' ? this.slow + dt : Math.max(0, this.slow - dt * 2); if (this.vt > 12) { this.vt = 0; this.first = !this.first; this.view(this.first ? 'first' : 'third'); }
    if (this.pilot.arrived || this.pilot.failed || this.t > this.hold || this.slow > 7) this.next(this.pilot.arrived ? '到了' : this.pilot.failed ? '路线失败' : this.slow > 7 ? '滑不动' : '时间到'); return this.pilot ? this.pilot.input() : { brake: 1 };
  }
}
