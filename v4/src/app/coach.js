/* 三位教练：同一个人物模型的第二份，走到哪位附近就换上那位的衣服站过去。站姿由一份静止的物理状态给，动作还是人物自己的待机动作。
   进主菜单以后才加载，不拖慢开局；没加载完或加载失败就先不显示，牌子和地图照样能找到。 */
import * as THREE from 'three';
import { loadRider } from '../rider/index.js';
import { riderLit, riderFill } from './rider.js';
import { Sim } from '../sim/index.js';
const LOOK = { park: { jacket: 'j-moss', pants: 'p-ink', helmet: 'h-amber', goggles: 'g-amber', board: 'b-ember' }, carve: { jacket: 'j-ice', pants: 'p-ink', helmet: 'h-bone', goggles: 'g-smoke', board: 'b-summit' }, flat: { jacket: 'j-ink', pants: 'p-sand', helmet: 'h-slate', goggles: 'g-green', board: 'b-birch' } };
const SEE = 170;
export class CoachView {
  constructor({ T, W, renderer, quality, coaches }) { Object.assign(this, { T, W, r: renderer, quality, list: coaches, rider: null, at: null }); this.group = new THREE.Group(); this.group.name = 'coach'; this.env = { terrain: T, wind: { x: 0, y: 0, z: 0 }, snowfall: 0, snowOnBody: 0.04, wet: 0.1, fatigue: 0, cold: 0, look: null }; this.sim = null; }
  async load() {
    if (this.busy) return; this.busy = true; const r = (this.rider = await loadRider({ renderer: this.r, quality: this.quality, stance: 'regular' })); riderLit(r.mat.all, riderFill()); /* 画质跟玩家一致：贴图是共用的，单独调低会把玩家身上的也换成小图；布料材质也才是玩家编过的那种。省面数只靠固定用远景网格 */ r.setLod(2); r.object3D.traverse((o) => { if (o.isMesh) { o.layers.enable(1); o.layers.enable(2); } }); r.object3D.visible = false; this.group.add(r.object3D); r.object3D.updateMatrixWorld(true); this.sim = new Sim({ terrain: this.T }); this.ready = true;
  }
  _stand(c) {
    this.at = c; const S = this.sim, y = c.yaw + Math.PI / 2; S.reset({ x: c.x, z: c.z, heading: y }); S.start(0); for (let i = 0; i < 90; i++) S.step(1 / 60, { steer: 0, crouch: 0, brake: 1 }); S.events.length = 0; this.rider.setGear(LOOK[c.style]); if (this.rider.setStyle) this.rider.setStyle(c.style); this.y0 = y;
  }
  update(dt, t, cam) {
    if (!this.ready) return; const e = cam.position; let b = null, bd = SEE; for (const c of this.list) { const d = Math.hypot(c.x - e.x, c.z - e.z); if (d < bd) { bd = d; b = c; } } const o = this.rider.object3D; if (!b || (this.T.ready && this.T.ready(b.x, b.z, 6) === false)) { o.visible = false; return; } if (this.at !== b) this._stand(b);
    o.visible = true; const st = this.sim.state; st.time = t; /* 有人靠近就看过来 */ const a = Math.atan2(e.x - st.pos.x, -(e.z - st.pos.z)) - (this.sim.state.look ? this.sim.state.look.yaw : st.heading), w = Math.atan2(Math.sin(a), Math.cos(a)), k = bd < 30 ? 1 : 0; this.lw = (this.lw || 0) + (k - (this.lw || 0)) * (1 - Math.exp(-dt * 2)); this.env.look = { yaw: Math.max(-1.2, Math.min(1.2, w)), pitch: 0, w: this.lw }; const q = this.W.w || {}; this.env.wind.x = q.windX || 0; this.env.wind.z = q.windZ || 0; this.env.snowfall = q.snowfall || 0; this.rider.update(Math.min(0.05, Math.max(dt, 1e-3)), st, this.env);
  }
}
