/* 坐缆车：物理只管沿线走，这里把人放到最近那把吊椅的座位上，跟着吊椅一起晃。 */
import * as THREE from 'three';
const V = new THREE.Vector3(), E = new THREE.Euler(0, 0, 0, 'YXZ'), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
export class LiftSeat {
  constructor(resort) {
    this.R = resort; this.i = -1; this.out = {}; if (!resort || !resort.chairs) this.R = null;
  }
  /* 不在缆车上原样返回；在的话返回一份换了位置和座位的状态 */
  view(st, t, d) {
    if (st.mode !== 'lift' || !this.R || !Number.isFinite(d)) { this.i = -1; return st; } const R = this.R, L = R.len; if (this.i < 0) { let b = 1e9; for (let i = 0; i < R.nCh; i++) { const u = (((i * 17 + t * R.speed) % L) + L) % L; if (u > L - 30) continue; const e = Math.abs(u - Math.max(d, 4)); if (e < b) { b = e; this.i = i; } } }
    const i = this.i, u = (((i * 17 + t * R.speed) % L) + L) % L, a = R.pt(u), yaw = R.yaw; E.set(Math.sin(t * 0.8 + i * 2.1) * 0.015, -yaw, 0); Q.setFromEuler(E); V.set(0.28, -3.43, 0.18).applyQuaternion(Q); const x = a[0] + R.rx * R.half + V.x, y = a[1] + 0.05 + V.y, z = a[2] + R.rz * R.half + V.z, fx = Math.sin(yaw), fz = -Math.cos(yaw), o = Object.assign(this.out, st);
    Q.setFromAxisAngle(UP, -yaw); o.pos = { x: x + fx * 0.42, y: y - 0.40, z: z + fz * 0.42 }; o.quat = { x: Q.x, y: Q.y, z: Q.z, w: Q.w }; o.heading = yaw; o.com = { x: x + fx * 0.05, y: y + 0.35, z: z + fz * 0.05 }; o.vel = { x: fx * R.speed, y: 0, z: fz * R.speed }; o.lift = { ...(st.lift || {}), seat: { x, y, z, yaw, bar: true } }; return o;
  }
}
