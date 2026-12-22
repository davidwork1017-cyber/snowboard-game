/* ============================================================
 * fx.js —— 雪雾/雪粒喷溅（转弯、高速、落地、摔倒）+ 环境降雪
 * 全部用 Points + 程序化圆形贴图，无外部资源。
 * ============================================================ */
(function () {
  'use strict';
  const C = SB.CFG;

  function makeSoftCircle() {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }

  /* ---------------- 喷溅雪粒池 ---------------- */
  function createSpray(scene) {
    const MAX = C.SPRAY_MAX;
    const positions = new Float32Array(MAX * 3);
    const alphas = new Float32Array(MAX);
    const sizes = new Float32Array(MAX);
    const vel = new Float32Array(MAX * 3);
    const life = new Float32Array(MAX);
    const maxLife = new Float32Array(MAX);
    let cursor = 0;

    for (let i = 0; i < MAX; i++) {
      positions[i * 3 + 1] = -9999;
      sizes[i] = 0.5 + Math.random() * 0.8;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMap: { value: makeSoftCircle() } },
      vertexShader: `
        attribute float aAlpha;
        attribute float aSize;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (260.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uMap;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(0.96, 0.98, 1.0, t.a * vAlpha);
        }`
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);

    function spawn(x, y, z, vx, vy, vz, size, lifeT) {
      const i = cursor;
      cursor = (cursor + 1) % MAX;
      positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z;
      vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      life[i] = maxLife[i] = lifeT;
      alphas[i] = 0.9;
      sizes[i] = size;
    }

    // 从板底向侧后方喷雪
    function emitBoardSpray(P, intensity, steer) {
      const count = Math.min(6, Math.floor(2 + intensity * 5));
      const fx = Math.sin(P.heading), fz = -Math.cos(P.heading);
      const rx = Math.cos(P.heading), rz = Math.sin(P.heading); // 右向
      for (let k = 0; k < count; k++) {
        const side = (steer >= 0 ? 1 : -1) * (0.5 + Math.random() * 0.5);
        const bx = P.x - fx * 0.5 + rx * side * 0.25;
        const bz = P.z - fz * 0.5 + rz * side * 0.25;
        const back = -(3 + P.speed * 0.35);
        spawn(
          bx, P.y + 0.12, bz,
          fx * back + rx * side * (1.5 + Math.random() * 2.5),
          1.2 + Math.random() * 2.4 + intensity * 1.5,
          fz * back + rz * side * (1.5 + Math.random() * 2.5),
          0.5 + Math.random() * 0.9 + intensity * 0.5,
          0.45 + Math.random() * 0.45
        );
      }
    }

    // 落地 / 摔倒大范围雪雾
    function burst(x, y, z, power) {
      const n = Math.floor(18 + power * 14);
      for (let k = 0; k < n; k++) {
        const a = Math.random() * SB.TAU;
        const sp = 2 + Math.random() * 5 * power;
        spawn(x + (Math.random() - 0.5), y + 0.1, z + (Math.random() - 0.5),
          Math.cos(a) * sp, 1.5 + Math.random() * 3.5 * power, Math.sin(a) * sp,
          0.8 + Math.random() * 1.3, 0.6 + Math.random() * 0.6);
      }
    }

    function update(dt) {
      for (let i = 0; i < MAX; i++) {
        if (life[i] <= 0) {
          if (alphas[i] !== 0) alphas[i] = 0;
          continue;
        }
        life[i] -= dt;
        const t = Math.max(0, life[i] / maxLife[i]);
        vel[i * 3 + 1] -= 7.5 * dt;
        positions[i * 3] += vel[i * 3] * dt;
        positions[i * 3 + 1] += vel[i * 3 + 1] * dt;
        positions[i * 3 + 2] += vel[i * 3 + 2] * dt;
        alphas[i] = t * 0.85;
        if (life[i] <= 0) {
          positions[i * 3 + 1] = -9999;
          alphas[i] = 0;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
    }

    return { emitBoardSpray, burst, update };
  }

  /* ---------------- 环境飘雪（跟随玩家的盒子） ---------------- */
  function createSnowfall(scene) {
    const N = C.SNOWFALL_COUNT;
    const positions = new Float32Array(N * 3);
    const speeds = new Float32Array(N);
    const rng = SB.makeRng(31337);
    const BOX_X = 46, BOX_Z = 46, TOP = 34;
    for (let i = 0; i < N; i++) {
      positions[i * 3] = (rng() - 0.5) * BOX_X * 2;
      positions[i * 3 + 1] = rng() * TOP;
      positions[i * 3 + 2] = (rng() - 0.5) * BOX_Z * 2;
      speeds[i] = 1.2 + rng() * 2.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: makeSoftCircle(), size: 0.22, transparent: true, opacity: 0.8,
      depthWrite: false, color: 0xffffff, sizeAttenuation: true
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);

    function update(dt, player) {
      points.position.set(player.x, player.y - 4, player.z);
      const arr = geo.attributes.position.array;
      for (let i = 0; i < N; i++) {
        arr[i * 3 + 1] -= speeds[i] * dt;
        arr[i * 3] += Math.sin(performance.now() * 0.0008 + i) * 0.25 * dt;
        if (arr[i * 3 + 1] < -4) {
          arr[i * 3 + 1] = TOP;
          arr[i * 3] = (Math.random() - 0.5) * BOX_X * 2;
          arr[i * 3 + 2] = (Math.random() - 0.5) * BOX_Z * 2;
        }
      }
      geo.attributes.position.needsUpdate = true;
    }
    return { update };
  }

  SB.FX = { createSpray, createSnowfall };
})();
