/* 幽灵：最佳成绩的半透明人影。第一次用到才加载，固定用远景网格，不投影。 */
import * as THREE from 'three';
import { loadRider } from '../rider/index.js';
export class GhostView {
  constructor(renderer, scene, T, quality = 'high') { Object.assign(this, { r: renderer, scene, T, quality }); this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }); this.rider = null; this.loading = false; this.k = 0; this.last = null; this.st = { pos: {}, vel: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, com: {}, mode: 'ride', speed: 0 }; }
  /* 幽灵用到时才下载，材质先借玩家自己的模型编好 */
  warm(rider) { return rider.lods[2].map((m) => { const o = m.clone(false); o.material = this.mat; o.castShadow = o.receiveShadow = false; return o; }); }
  /* 画质跟玩家一致，贴图也不释放：人物贴图可能是全场共用的，单独调低或释放会动到玩家身上那份。幽灵自己的材质不用贴图，不会多占显存 */
  async _load() { this.loading = true; try { const r = await loadRider({ renderer: this.r, quality: this.quality, outfit: 'tide' }), m = this.mat; r.setLod(2); r.lods.flat().forEach((o) => { o.material = m; o.castShadow = o.receiveShadow = false; o.renderOrder = 6; }); this.rider = r; this.scene.add(r.object3D); r.object3D.visible = false; } catch (e) { console.warn('幽灵没加载出来', e.message); } }
  update(dt, g, exposure, eye) {
    const on = !!(g && g.on && !g.pose.done && Number.isFinite(g.pose.x)); if (on && !this.rider) { if (!this.loading) this._load(); return; } if (!this.rider) return; this.k += ((on ? 1 : 0) - this.k) * (1 - Math.exp(-dt * 3)); const O = this.rider.object3D; O.visible = this.k > 0.02; if (!O.visible) { this.last = null; return; } if (!on) { this.mat.opacity = this.k * 0.3; return; }
    const p = g.pose, s = this.st, d = Math.max(dt, 1e-3), L = this.last, y = p.mode === 'air' ? p.y : Math.max(p.y, this.T.height(p.x, p.z) - 0.05), v = L ? { x: (p.x - L.x) / d, y: (y - L.y) / d, z: (p.z - L.z) / d } : { x: 0, y: 0, z: 0 }, dy = L ? Math.atan2(Math.sin(p.yaw - L.yaw), Math.cos(p.yaw - L.yaw)) / d : 0; this.last = { x: p.x, y, z: p.z, yaw: p.yaw };
    const n = { x: 0, y: 1, z: 0 }; if (this.T.normal && p.mode !== 'air') { const q = this.T.normal(p.x, p.z, {}); if (q && Number.isFinite(q.x)) Object.assign(n, q); } const sp = Math.min(40, Math.hypot(v.x, v.y, v.z)), lean = Math.max(-0.85, Math.min(0.85, Math.atan(sp * dy / 9.8))); this.lean = (this.lean || 0) + (lean - (this.lean || 0)) * (1 - Math.exp(-dt * 6));
    const F = new THREE.Vector3(Math.sin(p.yaw), 0, -Math.cos(p.yaw)), N = new THREE.Vector3(n.x, n.y, n.z), R = new THREE.Vector3().crossVectors(F, N).normalize(); F.crossVectors(N, R); const Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(R, N, F.clone().negate())).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -this.lean * 0.8));
    s.pos = { x: p.x, y, z: p.z }; s.vel = v; s.speed = sp; s.mode = p.mode; s.heading = p.yaw; s.quat = { x: Q.x, y: Q.y, z: Q.z, w: Q.w }; s.edge = -this.lean; s.normal = n; const u = new THREE.Vector3(0, 0.92, 0).applyAxisAngle(F, -this.lean); s.com = { x: p.x + u.x, y: y + u.y, z: p.z + u.z }; this.rider.update(dt, s, { terrain: this.T }); const e = Math.hypot(p.x - eye.x, p.z - eye.z); this.mat.opacity = this.k * 0.34 * Math.min(1, Math.max(0, (e - 2.5) / 4)); this.mat.color.setRGB(0.55, 0.75, 1).multiplyScalar(0.5 / Math.max(exposure, 1e-3));
  }
}
