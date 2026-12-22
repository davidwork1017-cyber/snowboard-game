/* 玩家模型：基础几何体 + 双骨 IK。脚固定在板上，骨盆、躯干、手由姿态参数驱动，所有姿态连续过渡。
   局部坐标：板头朝 -z（前进方向），脸和脚尖朝 +x，+y 向上。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, COL = SB.CFG.COLOR;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const Y = V(0, 1, 0), t0 = V(), t1 = V(), t2 = V(), t3 = V(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), m0 = new THREE.Matrix4();

  function capsule(r0, r1) { // 单位长度的锥形胶囊，沿 +y；两端半球由球面片补
    return U.merge([
      { g: new THREE.CylinderGeometry(r1, r0, 1, 12, 1, true), m: U.mat(0, 0.5, 0) },
    ]);
  }
  function boardGeometry() { // 放样：两端圆头翘起，中段收腰
    const n = 26, L = 0.8, pos = [], idx = [], col = [], c = new THREE.Color();
    const top = new THREE.Color(COL.board), str = new THREE.Color(0x1c2550), acc = new THREE.Color(COL.jacket), base = new THREE.Color(0x27305a);
    const rowsW = [-1, -0.45, 0.45, 1];
    for (let i = 0; i <= n; i++) {
      const f = i / n * 2 - 1, z = f * L, a = Math.abs(f);
      let w = 0.135 + 0.022 * U.smooth(0, 0.7, a);
      if (a > 0.76) w *= Math.sqrt(Math.max(0.02, 1 - Math.pow((a - 0.76) / 0.245, 2)));
      const y = 0.16 * Math.pow(Math.max(0, a - 0.68) / 0.32, 1.8) + 0.025;
      for (const layer of [0, 1]) for (const k of rowsW) {
        pos.push(k * w, y + (layer ? 0 : 0.022), z);
        const stripe = !layer && (Math.abs(k) < 0.5 ? (a < 0.2 || (a > 0.62 && a < 0.74)) : false);
        c.copy(layer ? base : stripe ? str : a > 0.78 ? acc : top); col.push(c.r, c.g, c.b);
      }
    }
    const R = 8;
    for (let i = 0; i < n; i++) {
      const a = i * R, b = a + R;
      for (let k = 0; k < 3; k++) idx.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1, a + 4 + k, a + 5 + k, b + 4 + k, a + 5 + k, b + 5 + k, b + 4 + k);
      idx.push(a, a + 4, b, b, a + 4, b + 4, a + 3, b + 3, a + 7, a + 7, b + 3, b + 7);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const ng = g.toNonIndexed(); ng.computeVertexNormals(); return ng;
  }

  class Rider {
    constructor(scene) {
      const mat = (this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }));
      const gloss = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.15, side: THREE.DoubleSide });
      this.root = new THREE.Group(); this.flipG = new THREE.Group(); this.spinG = new THREE.Group(); this.leanG = new THREE.Group();
      this.root.add(this.flipG); this.flipG.add(this.spinG); this.spinG.add(this.leanG); scene.add(this.root);
      const add = (geo, m) => { const o = new THREE.Mesh(geo, m || mat); o.castShadow = true; o.receiveShadow = true; this.leanG.add(o); return o; };
      const P = (g, c, m, paint) => ({ g, c, m, paint });
      const box = (x, y, z) => new THREE.BoxGeometry(x, y, z), sph = (r, a, b) => new THREE.SphereGeometry(r, a || 14, b || 10);
      const jk = COL.jacket, jd = COL.jacketDark, pn = COL.pants;

      this.board = add(boardGeometry(), gloss);
      // 靴子 + 固定器，和板一起动
      const boots = [];
      for (const z of [-0.27, 0.27]) {
        const r = z < 0 ? 0.26 : -0.1;
        const M = U.mat(0, 0.045, z, 0, r, 0), b = (g, c, x, y, zz, rz) => boots.push(P(g, c, M.clone().multiply(U.mat(x, y, zz, 0, 0, rz || 0))));
        b(box(0.27, 0.02, 0.13), 0x1c2238, 0, 0.012, 0); b(box(0.27, 0.075, 0.105), 0xe9ecf2, 0.012, 0.06, 0); b(box(0.09, 0.05, 0.1), 0xc9cfdb, 0.12, 0.052, 0);
        b(new THREE.CylinderGeometry(0.062, 0.066, 0.17, 10), 0xe9ecf2, -0.045, 0.165, 0, 0.12); b(box(0.04, 0.24, 0.13), 0x1c2238, -0.125, 0.13, 0, 0.14);
        b(box(0.05, 0.03, 0.135), COL.amber, 0.03, 0.1, 0); b(box(0.13, 0.03, 0.14), COL.amber, -0.04, 0.17, 0);
      }
      this.boots = add(U.merge(boots));
      // 躯干：下宽上窄的外套，背小包（局部 +x 是胸前）
      const torsoShape = new THREE.CylinderGeometry(0.155, 0.175, 0.44, 14, 5); const tp = torsoShape.attributes.position;
      for (let i = 0; i < tp.count; i++) { const y = tp.getY(i) / 0.44 + 0.5, k = 1 + 0.12 * Math.sin(y * Math.PI); tp.setXYZ(i, tp.getX(i) * 0.86 * k, tp.getY(i), tp.getZ(i) * (1.04 + 0.22 * y) * k); }
      torsoShape.computeVertexNormals();
      this.torso = add(U.merge([
        P(torsoShape, jk, U.mat(0, 0.24, 0), (x, y, z, nx, ny, nz, c) => { if (y < 0.075) c.set(jd); else if (y > 0.27 && y < 0.325) c.set(0xfff3df); else if (y >= 0.325) c.set(COL.scarf).lerp(new THREE.Color(0x0e4e5a), 0.35); }),
        P(sph(0.16, 14, 8), COL.scarf, U.mat(0, 0.44, 0, 0, 0, 0, 0.92, 0.5, 1.22), (x, y, z, a, b, d, c) => c.lerp(new THREE.Color(0x0e4e5a), 0.35)),
        P(box(0.12, 0.3, 0.24), 0x27305a, U.mat(-0.2, 0.27, 0, 0, 0, 0.05)), P(box(0.05, 0.13, 0.18), COL.amber, U.mat(-0.275, 0.21, 0, 0, 0, 0.05)), P(box(0.14, 0.05, 0.25), 0x3b478a, U.mat(-0.2, 0.43, 0)),
        P(box(0.03, 0.4, 0.035), 0x27305a, U.mat(0.15, 0.27, -0.11, 0, 0, 0.06)), P(box(0.03, 0.4, 0.035), 0x27305a, U.mat(0.15, 0.27, 0.11, 0, 0, 0.06)),
      ]));
      this.pelvis = add(U.merge([P(sph(0.165), pn, U.mat(0, 0, 0, 0, 0, 0, 0.92, 0.82, 1.12))]));
      // 头：头盔 + 护目镜 + 围脖（局部 +x 是脸）
      this.head = add(U.merge([
        P(sph(0.135, 18, 12), 0xeab38c, U.mat(0.01, 0.13, 0)),
        P(new THREE.SphereGeometry(0.168, 20, 12, 0, Math.PI * 2, 0, 1.9), COL.helmet, U.mat(-0.012, 0.165, 0, 0, 0, 0.22, 1.06, 1, 0.98), (x, y, z, nx, ny, nz, c) => { if (Math.abs(z) < 0.034) c.set(jk); }),
        P(new THREE.TorusGeometry(0.163, 0.016, 6, 24), 0x27305a, U.mat(-0.005, 0.135, 0, Math.PI / 2, 0.16, 0)),
        P(new THREE.CylinderGeometry(0.105, 0.13, 0.12, 12), COL.scarf, U.mat(0, 0.02, 0)),
        P(sph(0.052, 10, 8), 0x27305a, U.mat(0, 0.12, 0.155, 0, 0, 0, 1, 1.2, 0.5)), P(sph(0.052, 10, 8), 0x27305a, U.mat(0, 0.12, -0.155, 0, 0, 0, 1, 1.2, 0.5)),
      ]));
      const gog = new THREE.Mesh(U.merge([
        P(new THREE.CylinderGeometry(0.158, 0.158, 0.1, 18, 1, true, Math.PI / 2 - 0.95, 1.9), COL.goggle, U.mat(0.012, 0.15, 0), (x, y, z, nx, ny, nz, c) => c.lerp(new THREE.Color(0xff9a3c), U.clamp((0.19 - y) * 8, 0, 0.75))),
        P(new THREE.CylinderGeometry(0.152, 0.152, 0.13, 18, 1, true, Math.PI / 2 - 1.05, 2.1), 0x1c2238, U.mat(0.012, 0.15, 0)),
      ]), gloss); gog.castShadow = false; this.head.add(gog);
      // 四肢
      const limb = (r0, r1, c) => { const g = capsule(r0, r1), a = g.attributes.color, k = new THREE.Color(c); for (let i = 0; i < a.count; i++) a.setXYZ(i, k.r, k.g, k.b); return add(g); };
      const ball = (r, c) => add(U.merge([P(sph(r, 12, 8), c)]));
      this.legs = [0, 1].map(() => ({ up: limb(0.112, 0.094, pn), lo: limb(0.098, 0.084, pn), knee: ball(0.099, 0x35407a) }));
      this.arms = [0, 1].map(() => ({ up: limb(0.075, 0.062, jk), lo: limb(0.064, 0.054, jk), el: ball(0.066, jk), sh: ball(0.084, jk), hand: add(U.merge([P(sph(0.068, 10, 8), 0x27305a, U.mat(0, 0.03, 0, 0, 0, 0, 0.9, 1.15, 0.8)), P(new THREE.CylinderGeometry(0.068, 0.062, 0.06, 10), COL.amber, U.mat(0, -0.035, 0))])) }));
      // 飘带围巾：世界坐标里的一串点
      const n = (this.sn = 8), sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
      const si = []; for (let i = 0; i < n - 1; i++) si.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); sg.setIndex(si);
      this.scarf = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: COL.scarf, side: THREE.DoubleSide, roughness: 0.85 })); this.scarf.frustumCulled = false; this.scarf.castShadow = true; scene.add(this.scarf);
      this.sp = Array.from({ length: n }, () => V());
      this.reset();
    }
    reset() {
      this.p = { crouch: 0.35, tuck: 0, lean: 0, air: 0, grab: 0, brake: 0, skid: 0, lay: 0, comp: 0, push: 0, cheer: 0, spread: 0 };
      this.up = V(0, 1, 0); this.scarfInit = false; this.compV = 0;
    }
    limb(mesh, a, b) { // 让单位胶囊从 a 连到 b
      t3.subVectors(b, a); const l = t3.length() || 1e-4; mesh.position.copy(a); mesh.quaternion.setFromUnitVectors(Y, t3.divideScalar(l)); mesh.scale.set(1, l, 1);
    }
    ik(a, b, l1, l2, pole, out) { // 两段骨骼的关节位置
      t0.subVectors(b, a); let d = t0.length(); const m = (l1 + l2) * 0.995;
      if (d > m) { b.copy(a).addScaledVector(t0, m / d); d = m; t0.subVectors(b, a); }
      t0.divideScalar(d || 1); const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
      t1.copy(pole).addScaledVector(t0, -pole.dot(t0)).normalize();
      return out.copy(a).addScaledVector(t0, x).addScaledVector(t1, h);
    }
    /* v: 插值后的视图状态 {x,y,z,yaw,spin,flip,nx,ny,nz,speed,steer,tuck,brake,air,mode,modeT,airT,crashRoll,...} */
    update(v, dt, time) {
      const p = this.p, D = (k, to, r) => { p[k] = U.damp(p[k], to, r, dt); };
      const crash = v.mode === 'crash', up = v.mode === 'getup', air = v.air && !crash;
      const sw = Math.cos(v.spin) < 0 ? -1 : 1, k01 = U.clamp(v.speed / 26, 0, 1);
      if (v.landHit) { this.compV -= Math.min(7, 2 + v.landHit * 0.55); }
      this.compV += (-p.comp * 190 - this.compV * 17) * dt; p.comp = U.clamp(p.comp + this.compV * dt, -0.3, 0.12); // 落地压缩弹簧
      const getK = up ? U.smooth(0.05, 0.62, v.modeT) : 0;
      D('lay', crash ? U.smooth(0, 0.28, v.modeT) : up ? 1 - getK : 0, crash ? 16 : 11);
      D('tuck', v.tuck && !air ? 1 : 0, 8); D('brake', v.brake && !air ? 1 : 0, 9);
      D('air', air ? 1 : 0, air ? 9 : 14); D('grab', air && (Math.abs(v.spinV) > 2.4 || Math.abs(v.flipV) > 2) ? 1 : 0, 8);
      D('spread', crash ? 1 : 0, 9); D('cheer', v.mode === 'finish' && v.speed < 3 ? 1 : 0, 5);
      D('lean', air || crash ? 0 : U.clamp(v.steer * (0.35 + 0.65 * k01), -1, 1), 8);
      D('skid', (v.brake && !air) ? 1 : 0, 7);
      D('crouch', air ? 0.75 + 0.2 * p.grab : v.tuck ? 1 : v.brake ? 0.62 : up ? 0.9 - 0.4 * getK : 0.3 + 0.3 * Math.abs(p.lean) + 0.1 * k01, 9);
      const crouch = U.clamp(p.crouch, 0, 1), lean = p.lean, lay = p.lay;

      // 整体朝向：坡面法线 → 前进方向 → 空翻 → 转体 → 压弯
      t2.set(v.nx, v.ny, v.nz); if (air) t2.lerp(Y, 0.35); t2.lerp(Y, 0.25).normalize();
      this.up.lerp(t2, 1 - Math.exp(-(air ? 3 : 14) * dt)).normalize();
      this.root.position.set(v.x, v.y + 0.015, v.z);
      this.root.quaternion.setFromUnitVectors(Y, this.up).multiply(q0.setFromAxisAngle(Y, -v.yaw));
      const piv = U.lerp(0.62, 0.3, lay), tumble = v.crashRoll || 0;
      this.flipG.position.y = piv; this.flipG.rotation.set(-(v.flip + tumble), 0, 0, 'XYZ');
      this.spinG.position.y = -piv + lay * 0.06;
      const skidDir = v.steer > 0.1 ? 1 : v.steer < -0.1 ? -1 : -sw;
      this.skidDir = p.skid < 0.05 || !this.skidDir ? skidDir : this.skidDir;
      this.spinG.rotation.y = -(v.spin + this.skidDir * p.skid * 1.15);
      // 压弯：整个人连板向弯内倒；刹车时向后坐住板刃
      const skidLean = -this.skidDir * p.skid * -0.34 * Math.sign(1);
      const roll = lean * sw * 0.66;
      this.leanG.rotation.z = -(roll + skidLean * 0) - lay * 1.35 + (p.skid > 0.01 ? 0.3 * p.skid * this.skidDir * -1 : 0);
      this.leanG.position.set(Math.sin(this.leanG.rotation.z) * -0.03, Math.abs(Math.sin(this.leanG.rotation.z)) * 0.1 * (1 - lay), 0);

      // 关节位置
      const tuck = p.tuck, airK = p.air, L = 0.43, spread = p.spread, bob = Math.sin(time * 9) * 0.008 * k01;
      const hipY = U.lerp(0.93, 0.56, crouch) + p.comp * 0.8 + bob - airK * 0.04 + spread * 0.18;
      const hipX = -0.05 - 0.15 * crouch + lean * sw * 0.05 + spread * 0.1, hipZ = -0.02 - 0.03 * tuck + 0.05 * airK;
      const P0 = this.P0 || (this.P0 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(() => V()));
      const [pel, chest, hF, hB, aF, aB, kn, sF, sB, haF, haB, fw] = P0;
      pel.set(hipX, hipY, hipZ);
      const bend = 0.2 + 0.62 * crouch * (1 - 0.35 * airK) + 0.22 * tuck - lean * sw * 0.22 - spread * 0.5, toFront = 0.08 + 0.24 * tuck + 0.05 * k01 - airK * 0.1; // 前倾
      this.pelvis.position.copy(pel); this.pelvis.rotation.set(0, 0, -bend * 0.5);
      t0.set(Math.sin(bend), Math.cos(bend), -toFront).normalize();
      const twist = 0.42 + 0.35 * tuck + lean * 0.22 * sw; // 肩膀转向前进方向
      q0.setFromUnitVectors(Y, t0); q1.setFromAxisAngle(Y, twist * (sw)); this.torso.quaternion.copy(q0).multiply(q1);
      this.torso.position.copy(pel).addScaledVector(t0, 0.04);
      chest.copy(pel).addScaledVector(t0, 0.44);
      // 头：始终看向前进方向
      const lookYaw = Math.PI / 2 * 0.86 * sw * (1 - spread) + (air ? U.clamp(v.spinV * 0.08, -0.4, 0.4) * -1 : 0) + p.skid * this.skidDir * -0.9;
      this.lookYaw = this.lookYaw === undefined ? lookYaw : U.damp(this.lookYaw, U.clamp(lookYaw, -1.75, 1.75), 9, dt);
      this.head.position.copy(chest).addScaledVector(t0, 0.09); this.head.quaternion.setFromAxisAngle(Y, this.lookYaw);
      this.head.quaternion.multiply(q1.setFromAxisAngle(t1.set(0, 0, 1), -0.12 - 0.12 * tuck));
      // 腿
      for (let i = 0; i < 2; i++) {
        const z = i ? 0.27 : -0.27, h = i ? hB : hF, a = i ? aB : aF, g = this.legs[i];
        h.set(pel.x + 0.01, pel.y - 0.04, pel.z + (i ? 0.1 : -0.1)); a.set(-0.05, 0.27, z);
        t2.set(1, 0.15, (i ? 0.32 : -0.42)); this.ik(h, a, L, L * 0.9, t2, kn);
        this.limb(g.up, h, kn); this.limb(g.lo, kn, a); g.knee.position.copy(kn);
      }
      // 手臂：肩 → 目标手位
      const flap = Math.sin(time * 5.2) * 0.03;
      for (let i = 0; i < 2; i++) {
        const g = this.arms[i], sh = i ? sB : sF, ha = i ? haB : haF, d = i ? 1 : -1;
        sh.set(0, 0.36, d * 0.215).applyQuaternion(this.torso.quaternion).add(this.torso.position);
        if (!i) ha.set(sh.x + 0.2, sh.y - 0.2 + flap + 0.12 * Math.abs(lean), sh.z - 0.38); else ha.set(sh.x + 0.02, sh.y - 0.16 - flap + 0.14 * Math.abs(lean), sh.z + 0.42);
        t2.set(i ? 0.16 : 0.34, -0.2, i ? 0.4 : -0.42).add(sh); ha.lerp(t2, tuck); // 蹲伏：前手指路、后手收尾
        if (!i) { t2.set(0.16, 0.13, -0.05); ha.lerp(t2, p.grab * airK); } else { t2.set(sh.x - 0.2, sh.y + 0.34, sh.z + 0.36); ha.lerp(t2, airK * (0.45 + 0.55 * p.grab)); }
        if (!i) { t2.set(sh.x + 0.1, sh.y + 0.12, sh.z - 0.46); ha.lerp(t2, airK * (1 - p.grab) * 0.8); }
        t2.set(sh.x - 0.1 + 0.25 * i, sh.y + 0.3, sh.z + d * 0.4); ha.lerp(t2, spread);
        t2.set(sh.x + 0.05, sh.y + 0.5 + Math.sin(time * 9 + i) * 0.05, sh.z + d * 0.18); ha.lerp(t2, p.cheer);
        t2.set(-0.5, -0.8, d * 0.35); this.ik(sh, ha, 0.265, 0.25, t2, kn);
        this.limb(g.up, sh, kn); this.limb(g.lo, kn, ha); g.el.position.copy(kn); g.sh.position.copy(sh);
        g.hand.position.copy(ha); g.hand.quaternion.copy(g.lo.quaternion);
      }
      this.root.updateMatrixWorld(true); this.updateScarf(v, dt, time);
    }
    updateScarf(v, dt, time) {
      const s = this.sp, n = this.sn, seg = 0.105; t0.set(-0.1, 0.05, 0.02).applyMatrix4(this.head.matrixWorld);
      if (!this.scarfInit || t0.distanceTo(s[0]) > 6) { for (let i = 0; i < n; i++) s[i].copy(t0).add(t1.set(0, -i * 0.05, i * seg)); this.scarfInit = true; }
      s[0].copy(t0);
      const l = Math.hypot(v.vx, v.vz) || 1, w = U.clamp(v.speed / 9, 0, 1), dx = -v.vx / l * w, dz = -v.vz / l * w;
      for (let i = 1; i < n; i++) { // 每节朝风向摆，再约束长度
        const f = Math.sin(time * 13 - i * 0.95) * 0.32 * w * (i / n);
        t1.set(dx - dz * f, -0.95 * (1 - w) - 0.18 + Math.sin(time * 9.5 - i * 0.8) * 0.22 * w, dz + dx * f + 0.1 * (1 - w)).normalize().multiplyScalar(seg).add(s[i - 1]);
        s[i].lerp(t1, 1 - Math.exp(-(26 - i * 1.5) * dt)); t2.subVectors(s[i], s[i - 1]).setLength(seg); s[i].copy(s[i - 1]).add(t2);
      }
      const a = this.scarf.geometry.attributes.position;
      for (let i = 0; i < n; i++) { const h = 0.045 + 0.035 * (i / n), tw = Math.sin(time * 11 - i * 0.7) * 0.03 * w; a.setXYZ(i * 2, s[i].x + tw, s[i].y + h, s[i].z); a.setXYZ(i * 2 + 1, s[i].x - tw, s[i].y - h, s[i].z); }
      a.needsUpdate = true; this.scarf.geometry.computeVertexNormals();
    }
  }
  SB.Rider = Rider;
})();
