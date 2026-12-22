/* 雪道：中线、宽度、唯一的高度函数 height(x,z)，旗门 / 跳台 / 障碍布局，以及地形网格。
   坐标约定：下坡方向是 -z，进度 s = -z；u = x - centerX(s) 是相对中线的横向偏移。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, CFG = SB.CFG, C = CFG.COURSE;
  const T = (SB.terrain = {});
  const S0 = -C.BACK, S1 = C.LENGTH + C.RUNOUT;

  /* ---------- 中线与宽度 ---------- */
  function fade(s) { return U.smooth(10, 150, s) * (1 - U.smooth(C.LENGTH - 190, C.LENGTH - 20, s)); }
  T.centerX = function (s) {
    let x = 0;
    for (const w of C.CURVES) x += w[0] * Math.sin(s / w[1] + w[2]);
    return x * fade(s);
  };
  T.centerSlope = (s) => (T.centerX(s + 0.5) - T.centerX(s - 0.5));
  T.halfWidth = function (s) {
    const w = C.HALF_WIDTH + 2.2 * Math.sin(s / 83) + 0.9 * Math.sin(s / 31 + 2);
    return U.lerp(U.lerp(12, w, U.smooth(10, 90, s)), 14, U.smooth(C.LENGTH - 90, C.LENGTH - 20, s));
  };

  /* ---------- 纵向坡面：坡度函数积分成表，Hermite 插值 ---------- */
  function grade(s) {
    let g = C.GRADE + 0.055 * Math.sin(s / 118 + 0.4) + 0.03 * Math.sin(s / 47);
    g = U.lerp(0.05, g, U.smooth(-6, 30, s)); // 起点平台
    g = U.lerp(g, 0.035, U.smooth(C.LENGTH - 30, C.LENGTH + 60, s)); // 终点缓冲区
    return U.lerp(g, 0.16, U.smooth(C.LENGTH + 170, C.LENGTH + 260, s)); // 再往后继续下沉进雾里
  }
  const N = S1 - S0 + 3, baseTab = new Float64Array(N), gradeTab = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    gradeTab[i] = grade(S0 + i);
    if (i) baseTab[i] = baseTab[i - 1] - (gradeTab[i - 1] + 4 * grade(S0 + i - 0.5) + gradeTab[i]) / 6;
  }
  const off = baseTab[C.BACK];
  for (let i = 0; i < N; i++) baseTab[i] -= off;
  function base(s) {
    const f = U.clamp(s - S0, 0, N - 2), i = Math.floor(f), t = f - i, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * baseTab[i] - (t3 - 2 * t2 + t) * gradeTab[i]
      + (3 * t2 - 2 * t3) * baseTab[i + 1] - (t3 - t2) * gradeTab[i + 1];
  }

  /* ---------- 旗门与跳台（顺着推荐线摆） ---------- */
  const G = CFG.GATE, K = CFG.KICKER;
  const gates = (T.gates = []), kickers = (T.kickers = []);
  (function layoutGates() {
    const rnd = U.rng(CFG.SEED);
    let side = 1, forced = null;
    for (let i = 0; i < G.COUNT; i++) {
      const s = G.FIRST + i * G.GAP;
      const lim = T.halfWidth(s) - G.HALF - 2.2;
      let x, slope = T.centerSlope(s);
      if (forced) { x = forced.x; slope = forced.slope; forced = null; } else {
        x = T.centerX(s) + side * U.clamp(2.2 + rnd() * 5.6, 0, lim);
      }
      side = x > T.centerX(s) ? -1 : 1;
      const g = { i, s, x, slope, color: i % 2 ? 'blue' : 'red' };
      gates.push(g);
      if (K.AFTER_GATE.includes(i)) { // 跳台后的下一道门放在直线飞行方向上
        const lipS = s + K.OFFSET, dir = T.centerSlope(lipS + 8);
        g.slope = dir; g.x = U.clamp(T.centerX(lipS) - dir * K.OFFSET, T.centerX(s) - lim, T.centerX(s) + lim);
        forced = { x: g.x + dir * G.GAP, slope: dir };
        kickers.push({ lip: lipS, gate: i, slope: dir, x: g.x + dir * K.OFFSET, start: lipS - K.LEN });
      }
    }
    for (const g of gates) {
      const l = Math.hypot(1, g.slope);
      g.tx = g.slope / l; g.tz = -1 / l; // 门的朝向（前进方向）
      g.rx = 1 / l; g.rz = g.slope / l; // 门的右侧方向
      g.z = -g.s;
    }
  })();
  /* 推荐滑行线（自动演示用，障碍也避开它） */
  const nodes = [{ s: 0, x: 0, slope: 0 }].concat(gates, [{ s: C.LENGTH, x: 0, slope: 0 }, { s: S1, x: 0, slope: 0 }]);
  T.pathX = function (s) {
    if (s <= 0) return 0;
    let i = 0;
    while (i < nodes.length - 2 && nodes[i + 1].s <= s) i++;
    const a = nodes[i], b = nodes[i + 1], L = b.s - a.s, t = (s - a.s) / L, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a.x + (t3 - 2 * t2 + t) * L * a.slope + (3 * t2 - 2 * t3) * b.x + (t3 - t2) * L * b.slope;
  };

  function kickerHeight(s, x) {
    for (const k of kickers) {
      if (s < k.start || s > k.lip + K.DROP) continue;
      const lat = Math.abs(x - (k.x + (s - k.lip) * k.slope));
      const m = 1 - U.smooth(K.HALF_WIDTH, K.HALF_WIDTH + 1.6, lat);
      if (m <= 0) return 0;
      const d = (s - k.start) / K.LEN;
      return m * K.HEIGHT * (s <= k.lip ? d * d : 1 - U.smooth(k.lip, k.lip + K.DROP, s));
    }
    return 0;
  }

  /* ---------- 唯一的高度函数：物理、网格、摆件、相机都用它 ---------- */
  T.height = function (x, z) {
    const s = -z, cx = T.centerX(s), u = x - cx, W = T.halfWidth(s), au = Math.abs(u), d = au - W;
    let h = base(s);
    const curv = T.centerX(s + 4) - 2 * cx + T.centerX(s - 4);
    h -= U.clamp(u, -W, W) * (curv / 16) * C.BANK; // 弯道外侧抬高
    const near = 1 - U.smooth(4, 22, d);
    if (near > 0) for (const r of C.ROLLERS) {
      const q = Math.abs(s - r[0]) / (r[1] / 2);
      if (q < 1) h += near * r[2] * 0.5 * (1 + Math.cos(Math.PI * q));
    }
    h += kickerHeight(s, x);
    h += 0.05 * U.noise(x / 9, z / 9);
    if (d > -2) {
      const side = u > 0 ? 7.3 : 0;
      const rise = 0.15 + 0.13 * U.noise(s / 170 + side, side);
      h += 0.75 * U.smooth(-1.5, 2.5, d); // 道边雪埂
      if (d > 2) {
        const e = d - 2;
        h += rise * (e < 95 ? e : 95 - (e - 95) * 0.55);
        h += U.fbm(x / 38 + 11, z / 38, 3) * 7 * U.smooth(4, 60, e) + U.noise(x / 6, z / 6) * 0.28 * U.smooth(0, 8, e);
      }
    }
    return h;
  };
  T.normal = function (x, z, out) {
    const e = 0.35;
    const dx = (T.height(x + e, z) - T.height(x - e, z)) / (2 * e), dz = (T.height(x, z + e) - T.height(x, z - e)) / (2 * e);
    const l = 1 / Math.sqrt(dx * dx + dz * dz + 1);
    return out.set(-dx * l, l, -dz * l);
  };

  /* ---------- 障碍与装饰布局（固定种子） ---------- */
  T.trees = []; T.rocks = []; T.mounds = []; T.posts = [];
  (function layoutProps() {
    const rnd = U.rng(CFG.SEED + 7);
    const LIFT = -36;
    T.liftU = LIFT;
    // 道内障碍：避开推荐线、旗门和跳台落地区
    let tries = 0, placed = [];
    while (placed.length < 36 && tries++ < 4000) {
      const s = 130 + rnd() * (C.LENGTH - 210), cx = T.centerX(s), W = T.halfWidth(s), x = cx + (rnd() * 2 - 1) * (W - 0.8);
      const inKick = kickers.some((k) => s > k.start - 12 && s < k.lip + 58);
      if (Math.abs(x - T.pathX(s)) < (inKick ? 7.5 : 5)) continue;
      if (gates.some((g) => Math.abs(g.s - s) < 7 && Math.abs(g.x - x) < G.HALF + 3.5)) continue;
      if (placed.some((p) => Math.hypot(p.s - s, p.x - x) < 17)) continue;
      const o = { s, x, z: -s }; placed.push(o);
      if (rnd() < 0.62) T.rocks.push({ x, z: -s, k: 0.95 + rnd() * 0.75, r: rnd() * 6.28, v: rnd() < 0.5 ? 0 : 1, on: true });
      else T.trees.push({ x, z: -s, k: 0.5 + rnd() * 0.22, r: rnd() * 6.28, v: Math.floor(rnd() * 3), on: true });
    }
    // 树林：越靠雪道越密
    for (let i = 0; i < CFG.VIEW.TREES; i++) {
      const s = -110 + rnd() * (C.LENGTH + 540), sd = rnd() < 0.5 ? -1 : 1, q = rnd();
      const d = 5 + 120 * Math.pow(q, 1.75) + rnd() * 3, u = sd * (T.halfWidth(s) + d);
      const x = T.centerX(s) + u;
      if (Math.abs(u - LIFT) < 6) continue; // 缆车走廊
      if (s > -14 && s < 12 && d < 13) continue;
      if (s > C.LENGTH - 12 && s < C.LENGTH + 120 && d < 26) continue; // 终点广场
      if (U.noise(x / 26, s / 26) < -0.35 && d < 60) continue; // 林间空地
      T.trees.push({ x, z: -s, k: 0.72 + rnd() * 0.75 + d * 0.003, r: rnd() * 6.28, v: Math.floor(rnd() * 3) });
    }
    for (let i = 0; i < 130; i++) {
      const s = rnd() * C.LENGTH, sd = rnd() < 0.5 ? -1 : 1, d = 2.5 + rnd() * 45;
      const x = T.centerX(s) + sd * (T.halfWidth(s) + d);
      if (Math.abs(sd * (T.halfWidth(s) + d) - LIFT) < 4) continue;
      T.rocks.push({ x, z: -s, k: 0.7 + rnd() * 1.7, r: rnd() * 6.28, v: rnd() < 0.5 ? 0 : 1 });
    }
    for (let i = 0; i < 230; i++) { // 道边雪堆
      const s = -20 + rnd() * (C.LENGTH + 40), sd = rnd() < 0.5 ? -1 : 1, d = 0.9 + rnd() * rnd() * 9;
      T.mounds.push({ x: T.centerX(s) + sd * (T.halfWidth(s) + d), z: -s, k: 0.7 + rnd() * 1.3, r: rnd() * 6.28 });
    }
    for (let s = 14; s < C.LENGTH; s += 22) for (const sd of [-1, 1])
      T.posts.push({ x: T.centerX(s) + sd * (T.halfWidth(s) + 0.4), z: -s, sd });
  })();

  /* 碰撞体按 z 分桶；{x,z,r,top,kind} */
  const BIN = 12, bins = new Map();
  T.addCollider = function (o) {
    const b = Math.floor(o.z / BIN);
    if (!bins.has(b)) bins.set(b, []);
    bins.get(b).push(o);
  };
  T.colliders = [];
  for (const t of T.trees) T.colliders.push({ x: t.x, z: t.z, r: CFG.HIT.TREE * Math.max(0.8, t.k), h: 5 * t.k, kind: 'tree' });
  for (const r of T.rocks) T.colliders.push({ x: r.x, z: r.z, r: CFG.HIT.ROCK * r.k, h: 0.85 * r.k, kind: 'rock' });
  for (const sd of [-1, 1]) T.colliders.push({ x: sd * 14.6, z: -C.LENGTH, r: CFG.HIT.POST + 0.3, h: 7, kind: 'post' });
  for (const c of T.colliders) { c.top = T.height(c.x, c.z) + c.h; T.addCollider(c); }
  const near = [];
  T.near = function (z, ahead) { // 返回共用数组，用完即弃；ahead：再往下坡方向多看多远
    near.length = 0;
    const b = Math.floor(z / BIN);
    for (let i = Math.floor((z - (ahead || 0)) / BIN) - 1; i <= b + 1; i++) { const a = bins.get(i); if (a) for (const o of a) near.push(o); }
    return near;
  };

  /* 道边雪堆：可以骑上去的软包。返回该点高出地面多少 */
  const mbins = new Map();
  for (const m of T.mounds) { const b = Math.floor(m.z / BIN); if (!mbins.has(b)) mbins.set(b, []); mbins.get(b).push(m); }
  T.moundLift = function (x, z) {
    let h = 0; const b = Math.floor(z / BIN);
    for (let i = b - 1; i <= b + 1; i++) for (const m of mbins.get(i) || []) {
      const dx = x - m.x, dz = z - m.z; if (dx * dx + dz * dz > 9) continue;
      const c = Math.cos(m.r), s = Math.sin(m.r), q = Math.pow((dx * c - dz * s) / (1.35 * m.k), 2) + Math.pow((dx * s + dz * c) / m.k, 2);
      if (q < 1) h = Math.max(h, (0.55 * Math.sqrt(1 - q) - 0.15) * m.k);
    }
    return h;
  };

  /* ---------- 雪面材质 ---------- */
  function normalTexture(size, fn) { // 由高度场生成可平铺法线贴图
    const h = new Float32Array(size * size), d = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = fn(x / size, y / size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x, l = h[y * size + ((x + size - 1) % size)], r = h[y * size + ((x + 1) % size)];
      const t = h[((y + size - 1) % size) * size + x], b = h[((y + 1) % size) * size + x];
      d[i * 4] = U.clamp(128 + (l - r) * 127, 0, 255); d[i * 4 + 1] = U.clamp(128 + (t - b) * 127, 0, 255);
      d[i * 4 + 2] = U.clamp(128 + h[i] * 100, 0, 255); d[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(d, size, size);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
    return tex;
  }
  T.snowMaterial = function () {
    const powder = normalTexture(256, (x, y) => U.fbm(x * 8, y * 8, 5, 8) * 2.4);
    const groom = normalTexture(256, (x, y) => { // 压雪车留下的细棱
      const w = x * 8 + 0.10 * U.noise(x * 8, y * 6, 8);
      return Math.pow(Math.abs(Math.sin(w * Math.PI)), 0.7) * 1.7 * (0.8 + 0.35 * U.fbm(x * 8, y * 16, 3, 8)) + U.fbm(x * 16, y * 16, 3, 16) * 0.8;
    });
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0, vertexColors: true });
    m.onBeforeCompile = function (sh) {
      sh.uniforms.tPowder = { value: powder }; sh.uniforms.tGroom = { value: groom };
      sh.vertexShader = 'attribute vec3 aSnow; varying vec3 vSnow; varying vec3 vW;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSnow = aSnow; vW = position;');
      sh.fragmentShader = 'uniform sampler2D tPowder; uniform sampler2D tGroom; varying vec3 vSnow; varying vec3 vW;\n'
        + 'float h31(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }\n'
        + sh.fragmentShader
        .replace('#include <normal_fragment_maps>', `
          float gm = vSnow.z;
          vec3 pa = texture2D(tPowder, vW.xz/2.7).xyz*2.-1., pb = texture2D(tPowder, vW.zx/13.).xyz*2.-1.;
          vec3 gr = texture2D(tGroom, vec2(vSnow.x/1.75, vSnow.y/3.5)).xyz*2.-1.;
          vec2 nn = mix(pa.xy*.75, gr.xy*.62 + pa.xy*.16, gm) + pb.xy*.5;
          normal = normalize(normal + (viewMatrix*vec4(nn.x, 0., nn.y, 0.)).xyz*.62);`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float mac = texture2D(tPowder, vW.xz/47.).z*.6 + texture2D(tPowder, vW.xz/11.).z*.4;
          diffuseColor.rgb *= mix(vec3(.86,.915,.99), vec3(1.), smoothstep(.36,.64,mac));`)
        .replace('#include <emissivemap_fragment>', `
          { float dc = length(vViewPosition); // 近处雪粒闪光
            vec3 cell = floor(vec3(vW.x*70., vW.z*70., 0.));
            float sp = h31(cell), tw = h31(cell + floor((cameraPosition.xzy + vW.xzy)*vec3(1.7)));
            totalEmissiveRadiance += vec3(1.,.96,.88)*step(.985,sp)*step(.7,tw)*smoothstep(16.,4.,dc)*.5; }`);
    };
    return m;
  };

  /* ---------- 地形网格：跟着中线走，道内 1 m 一格，越远越稀；按 60 m 一块方便视锥剔除 ---------- */
  T.buildMeshes = function (scene) {
    const outer = [23, 25, 28, 32, 37, 43, 51, 61, 73, 88, 106, 130, 165], cols = [];
    for (let i = outer.length - 1; i >= 0; i--) cols.push(-outer[i]);
    for (let u = -21; u <= 21; u++) cols.push(u);
    for (const u of outer) cols.push(u);
    const nc = cols.length, nr = S1 - S0 + 1;
    const P = new Float32Array(nr * nc * 3), Nn = new Float32Array(nr * nc * 3);
    for (let r = 0; r < nr; r++) {
      const s = S0 + r, cx = T.centerX(s);
      for (let c = 0; c < nc; c++) { const i = (r * nc + c) * 3, x = cx + cols[c]; P[i] = x; P[i + 1] = T.height(x, -s); P[i + 2] = -s; }
    }
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      const i = (r * nc + c) * 3, a = (r * nc + Math.max(0, c - 1)) * 3, b = (r * nc + Math.min(nc - 1, c + 1)) * 3;
      const p = (Math.max(0, r - 1) * nc + c) * 3, q = (Math.min(nr - 1, r + 1) * nc + c) * 3;
      const ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], bx = P[p] - P[q], by = P[p + 1] - P[q + 1], bz = P[p + 2] - P[q + 2];
      const nx = -ay * bz, ny = ax * bz, nz = ay * bx - ax * by; // 横向差分在 z 上无分量，叉积可化简
      const l = Math.hypot(nx, ny, nz) || 1; Nn[i] = nx / l; Nn[i + 1] = ny / l; Nn[i + 2] = nz / l;
    }
    const mat = T.snowMaterial(), CH = 60, group = new THREE.Group(), tint = new THREE.Color();
    for (let r0 = 0; r0 < nr - 1; r0 += CH) {
      const rows = Math.min(CH, nr - 1 - r0) + 1, n = rows * nc;
      const g = new THREE.BufferGeometry(), sn = new Float32Array(n * 3), col = new Float32Array(n * 3), idx = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < nc; c++) {
        const i = r * nc + c, s = S0 + r0 + r, u = cols[c], d = Math.abs(u) - T.halfWidth(s), k = kickerHeight(s, P[((r0 + r) * nc + c) * 3]);
        sn[i * 3] = u; sn[i * 3 + 1] = s % 700; sn[i * 3 + 2] = (1 - U.smooth(-1.4, 0.6, d)) * U.smooth(-60, -40, s);
        tint.setRGB(1, 1, 1);
        const f = U.smooth(1, 16, d) * 0.16; tint.setRGB(1 - f, 1 - f * 0.72, 1 - f * 0.3); // 林下偏冷
        if (k > 0) { const q = Math.min(1, k / CFG.KICKER.HEIGHT) * 0.2; tint.r -= q; tint.g -= q * 0.45; }
        col[i * 3] = tint.r; col[i * 3 + 1] = tint.g; col[i * 3 + 2] = tint.b;
        if (r < rows - 1 && c < nc - 1) idx.push(i, i + 1, i + nc, i + 1, i + nc + 1, i + nc);
      }
      g.setAttribute('position', new THREE.BufferAttribute(P.slice(r0 * nc * 3, (r0 * nc + n) * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(Nn.slice(r0 * nc * 3, (r0 * nc + n) * 3), 3));
      g.setAttribute('aSnow', new THREE.BufferAttribute(sn, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setIndex(idx);
      const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.castShadow = true;
      mesh.userData.s = S0 + r0 + CH / 2; group.add(mesh);
    }
    scene.add(group); T.group = group; T.material = mat;
  };
})();
