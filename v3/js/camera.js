/* 第三人称跟随相机：后上方平滑跟随，转弯滞后加侧倾，速度越快视野越宽。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, T = SB.terrain, C = SB.CFG.CAM;
  SB.ChaseCam = class {
    constructor(cam) { this.cam = cam; this.look = new THREE.Vector3(); this.pos = new THREE.Vector3(); this.reset(); }
    reset() { this.yaw = null; this.roll = 0; this.fov = C.FOV; this.shake = 0; this.y = null; this.dist = C.DIST; }
    base(fov) { // 竖屏时放宽竖直视野，保证左右看得见雪道
      const a = this.cam.aspect; if (a >= 1.25) return fov;
      const hor = 2 * Math.atan(Math.tan(fov * Math.PI / 360) * U.lerp(0.72, 1.25, U.clamp((a - 0.45) / 0.8, 0, 1))); return Math.min(96, 2 * Math.atan(Math.tan(hor / 2) / a) * 180 / Math.PI);
    }
    kick(k) { this.shake = Math.max(this.shake, k); }
    follow(v, dt, time) {
      const cam = this.cam, course = Math.atan(T.centerSlope(-v.z - 12)), vy = v.speed > 2 ? Math.atan2(v.vx, -v.vz) : v.yaw;
      const want = course + U.clamp(U.wrap(vy - course), -1.2, 1.2) * 0.72, first = this.yaw === null;
      this.yaw = first ? want : this.yaw + U.wrap(want - this.yaw) * (1 - Math.exp(-3.6 * dt));
      const k = U.clamp(v.speed / C.SPEED_REF, 0, 1), dist = C.DIST + 0.9 * k + (v.air ? 0.9 : 0) + (v.mode === 'crash' ? 1.4 : 0); this.dist = first ? dist : U.damp(this.dist, dist, 2.6, dt);
      const dx = Math.sin(this.yaw), dz = -Math.cos(this.yaw), x = v.x - dx * this.dist, z = v.z - dz * this.dist;
      const slope = (T.height(v.x - dx * 9, v.z - dz * 9) - T.height(v.x + dx * 9, v.z + dz * 9)) / 18; // 平均坡度，避开跳台等细节
      this.slope = first ? slope : U.damp(this.slope, slope, 3, dt);
      const wy = v.y + C.HEIGHT + this.dist * this.slope * 0.9; this.y = first ? wy : U.damp(this.y - (this.vyAdd || 0), wy, 11, dt); this.y = Math.max(this.y, T.height(x, z) + 1.1);
      this.vyAdd = 0; // 竖直方向紧跟，留一点起伏感
      this.pos.set(x, this.y, z);
      const A = C.AHEAD; this.look.set(v.x + dx * A, v.y + 0.95 - A * this.slope * 0.85, v.z + dz * A);
      this.shake = Math.max(0, this.shake - dt * 1.7); const sh = this.shake * this.shake * 0.35 + (v.speed > 24 && !v.air ? (v.speed - 24) * 0.0012 : 0);
      cam.position.copy(this.pos); cam.position.x += Math.sin(time * 47) * sh; cam.position.y += Math.sin(time * 59 + 1) * sh; cam.up.set(0, 1, 0); cam.lookAt(this.look);
      this.roll = U.damp(this.roll, -v.steer * C.ROLL * (0.3 + 0.7 * k), 3.6, dt); cam.rotateZ(this.roll + Math.sin(time * 41) * sh * 0.06);
      this.fov = U.damp(this.fov, U.lerp(C.FOV, C.FOV_FAST, k * k) + (v.tuck ? 2 : 0), 3, dt); this.apply(this.base(this.fov));
    }
    apply(f) { if (Math.abs(this.cam.fov - f) > 0.01) { this.cam.fov = f; this.cam.updateProjectionMatrix(); } }
    /* 开始界面：玩家侧后方的固定机位，缓慢漂移 */
    menu(v, time) {
      const cam = this.cam, tall = cam.aspect < 1, a = Math.sin(time * 0.16) * 0.12 + 0.62, r = tall ? 6.4 : 6.2, x = v.x + Math.sin(a) * r * 0.82, z = v.z + Math.cos(a) * r;
      cam.position.set(x, Math.max(v.y + 1.9 + Math.sin(time * 0.3) * 0.08, T.height(x, z) + 1), z); cam.up.set(0, 1, 0); this.look.set(v.x - (tall ? 2.2 : 5.2), v.y - (tall ? 2.6 : -1.3), v.z - 7); cam.lookAt(this.look); this.apply(tall ? 70 : 52);
    }
    /* 终点：绕到前侧方看玩家庆祝 */
    finish(v, t, dt) {
      const cam = this.cam, a = this.yaw + 0.5 + Math.min(1, t * 0.3) * 2.15, r = 6.4, x = v.x - Math.sin(a) * r, z = v.z + Math.cos(a) * r, k = 1 - Math.exp(-2.4 * dt);
      this.pos.lerp(this.look2 || (this.look2 = new THREE.Vector3()), 0); this.look2.set(x, Math.max(v.y + 2.1, T.height(x, z) + 1), z); this.pos.lerp(this.look2, k);
      const wide = cam.aspect > 1.1, sh = wide ? (cam.aspect > 1.95 ? 4.3 : 1.7) * U.smooth(1.6, 3.4, t) : 0; // 面板出来后把人让到左侧（竖屏则让到上方）
      this.look2.set(v.x + Math.cos(a) * sh, v.y + (wide ? 1.5 : 1.4 - 2.4 * U.smooth(1.6, 3.4, t)), v.z + Math.sin(a) * sh); this.look.lerp(this.look2, k * 1.4 > 1 ? 1 : k * 1.4); cam.position.copy(this.pos); cam.up.set(0, 1, 0); cam.lookAt(this.look); this.fov = U.damp(this.fov, 54, 2, dt); this.apply(this.base(this.fov));
    }
  };
})();
