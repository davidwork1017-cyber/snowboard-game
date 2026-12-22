/* 雪粒、雪雾、滑行痕迹、空气流线 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, T = SB.terrain;
  const NP = 2400, NT = 620, NF = 260;
  class Fx {
    constructor(scene) {
      // 雪粒：一个 Points，环形复用
      const g = new THREE.BufferGeometry(); this.pos = new Float32Array(NP * 3); this.dat = new Float32Array(NP * 3); // dat: 大小、不透明度、柔度
      g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aD', new THREE.BufferAttribute(this.dat, 3));
      this.vel = new Float32Array(NP * 3); this.life = new Float32Array(NP); this.max = new Float32Array(NP); this.sz = new Float32Array(NP); this.kind = new Uint8Array(NP); this.head = 0;
      this.pm = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { uH: { value: 720 } },
        vertexShader: 'attribute vec3 aD; varying vec2 vD; uniform float uH; void main(){ vD = aD.yz; vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_PointSize = aD.y <= 0. ? 0. : clamp(aD.x*uH/-p.z, 1., 160.); }',
        fragmentShader: `varying vec2 vD; void main(){ vec2 q = gl_PointCoord*2.-1.; float r = dot(q,q); if (r > 1.) discard;
          float a = mix(smoothstep(1.,.55,r), exp(-r*3.)*(1.-r), vD.y)*vD.x; vec3 c = mix(vec3(.80,.87,.98), vec3(1.,.985,.95), clamp(.55 - q.y*.45 - q.x*.3, 0., 1.));
          gl_FragColor = vec4(c, a); }`,
      });
      this.points = new THREE.Points(g, this.pm); this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
      // 滑行痕迹：贴地条带
      const tg = new THREE.BufferGeometry(); this.tp = new Float32Array(NT * 6); this.tc = new Float32Array(NT * 8);
      tg.setAttribute('position', new THREE.BufferAttribute(this.tp, 3)); tg.setAttribute('color', new THREE.BufferAttribute(this.tc, 4));
      const idx = []; for (let i = 0; i < NT; i++) { const a = i * 2, b = ((i + 1) % NT) * 2; idx.push(a, a + 1, b, a + 1, b + 1, b); } tg.setIndex(idx);
      this.trail = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide }));
      this.trail.frustumCulled = false; this.trail.renderOrder = 1; scene.add(this.trail);
      // 空气里的雪：速度越快拉得越长
      const fg = new THREE.BufferGeometry(); this.fp = new Float32Array(NF * 6); this.fs = new Float32Array(NF * 3); fg.setAttribute('position', new THREE.BufferAttribute(this.fp, 3));
      const fc = new Float32Array(NF * 8); for (let i = 0; i < NF; i++) { fc.set([1, 1, 1, 0.75, 1, 1, 1, 0.05], i * 8); this.fs.set([Math.random() * 44, Math.random() * 22, Math.random() * 60], i * 3); }
      fg.setAttribute('color', new THREE.BufferAttribute(fc, 4));
      this.flakeMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false });
      this.flakes = new THREE.LineSegments(fg, this.flakeMat); this.flakes.frustumCulled = false; this.flakes.renderOrder = 6; scene.add(this.flakes);
      this.reset();
    }
    reset() { this.life.fill(0); this.dat.fill(0); this.tc.fill(0); this.th = 0; this.lastT = null; this.acc = 0; this.dirty = true; }
    spawn(x, y, z, vx, vy, vz, size, life, soft) {
      const i = this.head; this.head = (i + 1) % NP; this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.life[i] = this.max[i] = life; this.sz[i] = size; this.kind[i] = soft ? 1 : 0;
    }
    burst(x, y, z, n, sp, vx, vz) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.random() * sp, soft = i % 3 === 0; this.spawn(x + Math.cos(a) * 0.3, y + 0.08, z + Math.sin(a) * 0.3, vx * 0.45 + Math.cos(a) * r, 0.6 + Math.random() * sp * 0.6, vz * 0.45 + Math.sin(a) * r, soft ? 0.5 + Math.random() * 0.6 : 0.018 + Math.random() * 0.04, 0.5 + Math.random() * 0.6, soft); }
    }
    /* 每个物理步调用一次，帧率低时痕迹和雪粒也不断 */
    step(sim, dt) {
      const ground = !sim.air && (sim.mode === 'ride' || sim.mode === 'finish' || sim.mode === 'crash'), sp = sim.speed;
      if (!ground || sp < 0.4) { this.lastT = null; return; }
      const crash = sim.mode === 'crash', br = sim.brake ? 1 : 0, slip = Math.min(sim.slip, 14), yaw = sim.yaw + sim.spin;
      const bx = Math.sin(yaw), bz = -Math.cos(yaw), vx = sim.vx / sp, vz = sim.vz / sp;
      const lt = this.lastT;
      if (!lt || Math.hypot(sim.x - lt[0], sim.z - lt[1]) > 0.42) {
        const w = crash ? 0.45 : 0.13 + Math.min(0.5, Math.abs(bx * vz - bz * vx) * 0.75 + br * 0.42), i = this.th; this.th = (i + 1) % NT; this.lastT = [sim.x, sim.z];
        for (const sd of [0, 1]) { const x = sim.x + (sd ? 1 : -1) * -vz * w, z = sim.z + (sd ? 1 : -1) * vx * w, k = i * 6 + sd * 3; this.tp[k] = x; this.tp[k + 1] = T.height(x, z) + 0.035; this.tp[k + 2] = z; this.tc.set([0.36, 0.5, 0.74, lt ? 0.3 + 0.13 * Math.abs(sim.steer) : 0], i * 8 + sd * 4); }
        const nx = this.th * 8; this.tc[nx + 3] = this.tc[nx + 7] = 0; this.tc[((this.th + 1) % NT) * 8 + 3] = this.tc[((this.th + 1) % NT) * 8 + 7] = 0; this.dirty = true;
      }
      // 板刃甩雪：往弯道外侧和后方
      const pw = U.clamp(sim.offside / 3, 0, 1);
      const rate = crash ? 130 : (Math.abs(sim.steer) * 170 + slip * 60) * U.clamp(sp / 12, 0, 1.4) + br * sp * 24 + U.clamp(sp - 12, 0, 20) * 2.6 + pw * sp * 9 + (sim.lift > 0.1 ? sp * 14 : 0);
      this.acc += rate * dt;
      while (this.acc > 1) {
        this.acc--; const e = (Math.random() * 2 - 1) * 0.75, soft = Math.random() < 0.36, dir = Math.abs(sim.steer) > 0.08 ? -Math.sign(sim.steer) : Math.random() < 0.5 ? 1 : -1;
        const out = (0.8 + Math.random() * 2.6) * (0.4 + 0.6 * Math.abs(sim.steer)) + slip * 0.22, k = 0.35 + Math.random() * 0.25 + br * 0.3;
        this.spawn(sim.x + bx * e, sim.y + sim.lift + 0.05, sim.z + bz * e, sim.vx * k - vz * dir * out, sim.vy * k + 0.7 + Math.random() * (1.5 + slip * 0.25 + br * 1.6), sim.vz * k + vx * dir * out, soft ? 0.3 + Math.random() * 0.5 : 0.014 + Math.random() * 0.03, 0.35 + Math.random() * 0.5, soft);
      }
    }
    update(dt, cam, v, h) {
      const P = this.pos, V = this.vel, D = this.dat;
      for (let i = 0; i < NP; i++) {
        if (this.life[i] <= 0) continue;
        const j = i * 3, soft = this.kind[i], l = (this.life[i] -= dt); if (l <= 0) { D[j + 1] = 0; continue; }
        const k = Math.exp(-(soft ? 2.6 : 0.7) * dt); V[j] *= k; V[j + 2] *= k; V[j + 1] = V[j + 1] * k - (soft ? 1.2 : 8) * dt; P[j] += V[j] * dt; P[j + 1] += V[j + 1] * dt; P[j + 2] += V[j + 2] * dt;
        const f = l / this.max[i]; D[j] = this.sz[i] * (soft ? 1.6 - f * 0.9 : 1); D[j + 1] = soft ? 0.4 * f : Math.min(1, f * 2.2) * 0.95; D[j + 2] = soft;
      }
      const a = this.points.geometry.attributes; a.position.needsUpdate = a.aD.needsUpdate = true; this.pm.uniforms.uH.value = h;
      if (this.dirty) { const t = this.trail.geometry.attributes; t.position.needsUpdate = t.color.needsUpdate = true; this.dirty = false; }
      const F = this.fs, Q = this.fp, st = 0.012 + U.clamp((v.speed - 8) / 22, 0, 1) * 0.026, m = (x, n) => ((x % n) + n) % n;
      for (let i = 0; i < NF; i++) {
        const j = i * 3, q = i * 6; F[j] += Math.sin(i + v.time) * 0.3 * dt + 0.5 * dt; F[j + 1] -= (0.8 + (i % 5) * 0.15) * dt;
        const x = cam.x - 22 + m(F[j] - cam.x, 44), y = cam.y - 9 + m(F[j + 1] - cam.y, 22), z = cam.z - 56 + m(F[j + 2] - cam.z, 60);
        Q[q] = x; Q[q + 1] = y; Q[q + 2] = z; Q[q + 3] = x + v.vx * st; Q[q + 4] = y + v.vy * st + 0.025; Q[q + 5] = z + v.vz * st;
      }
      this.flakes.geometry.attributes.position.needsUpdate = true; this.flakeMat.opacity = 0.42 + 0.3 * U.clamp(v.speed / 28, 0, 1);
    }
  }
  SB.Fx = Fx;
})();
