/* 天空、远山、灯光、树石旗门、起终点、缆车。全部程序生成，重复物件用 InstancedMesh。 */
(function () {
  'use strict';
  const SB = window.SB3, U = SB.U, CFG = SB.CFG, T = SB.terrain, COL = CFG.COLOR, L = CFG.COURSE.LENGTH;
  const S = (SB.scenery = {});
  const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC",sans-serif';
  S.sunDir = new THREE.Vector3(-0.72, 0.5, -0.36).normalize();
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), m0 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

  /* ---------- 天空：渐变 + 太阳光晕 + 薄云 ---------- */
  function buildSky(scene) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { top: { value: new THREE.Color(COL.skyTop) }, mid: { value: new THREE.Color(COL.skyMid) }, hor: { value: new THREE.Color(COL.horizon) }, sun: { value: S.sunDir }, t: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*position, 1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 top, mid, hor, sun; uniform float t;
        float h(vec2 p){ p = fract(p*vec2(123.34,345.45)); p += dot(p,p+34.345); return fract(p.x*p.y); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ vec3 v = normalize(d); float e = v.y;
          vec3 c = mix(hor, mid, smoothstep(0.02, .24, e)); c = mix(c, top, smoothstep(.16, .85, e));
          float s = max(dot(v, sun), 0.);
          c += vec3(1.,.78,.5)*(pow(s, 7.)*.20 + pow(s, 90.)*.5) + vec3(1.,.95,.85)*smoothstep(.9994,.9998,s)*3.;
          if (e > .03) { vec2 p = v.xz/(e+.12)*vec2(1.1,2.0) + vec2(t*.004, 0.);
            float f = n(p)*.5 + n(p*2.1+3.)*.27 + n(p*4.3+7.)*.15 + n(p*9.1)*.08;
            c = mix(c, vec3(1.,.97,.93), smoothstep(.5,.82,f)*.62*smoothstep(.03,.2,e)); }
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), mat);
    m.renderOrder = -10; m.frustumCulled = false; scene.add(m); S.sky = mat;
  }

  /* ---------- 远山：一圈极坐标网格，光照直接烘进顶点色，底部融进地平线颜色 ---------- */
  function buildMountains(scene) {
    const NA = 420, NR = 26, R0 = 1500, R1 = 3300, pos = [], idx = [];
    const hAt = (a, r) => {
      const x = Math.cos(a) * r / 760, y = Math.sin(a) * r / 760;
      let v = 0, amp = 0.55, f = 1;
      for (let i = 0; i < 5; i++) { v += amp * (1 - Math.abs(U.noise(x * f + 5, y * f + 9)) * 1.5); amp *= 0.47; f *= 2.05; }
      const t = (r - R0) / (R1 - R0);
      return Math.max(0, v - 0.2) * 1000 * U.smooth(0, 0.62, t) * (0.72 + 0.4 * U.noise(a * 1.6 + 3, 2)) - 90;
    };
    for (let j = 0; j <= NR; j++) for (let i = 0; i < NA; i++) {
      const a = (i + (j % 2) * 0.5) / NA * Math.PI * 2, r = U.lerp(R0, R1, j / NR); pos.push(Math.cos(a) * r, hAt(a, r), Math.sin(a) * r);
    }
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) {
      const a = j * NA + i, b = j * NA + (i + 1) % NA, c = a + NA, d = b + NA; idx.push(a, c, b, b, c, d);
    }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g = g.toNonIndexed(); g.computeVertexNormals();
    const P = g.attributes.position, Nn = g.attributes.normal, col = new Float32Array(P.count * 3);
    const snowL = new THREE.Color(0xfff4e4), snowD = new THREE.Color(0x7ea3db), rockL = new THREE.Color(0x9a98a8), rockD = new THREE.Color(0x4a6298), hz = new THREE.Color(COL.horizon), c = new THREE.Color(), r2 = new THREE.Color();
    for (let i = 0; i < P.count; i += 3) {
      v0.set(Nn.getX(i), Nn.getY(i), Nn.getZ(i)); if (v0.y < 0) v0.negate();
      const lit = U.smooth(-0.1, 0.75, v0.dot(S.sunDir)), y = (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3;
      const rock = 1 - U.smooth(0.5, 0.74, v0.y + (y - 300) / 2600);
      c.copy(snowD).lerp(snowL, lit); r2.copy(rockD).lerp(rockL, lit); c.lerp(r2, rock * 0.85);
      for (let k = 0; k < 3; k++) {
        const yy = P.getY(i + k), rr = Math.hypot(P.getX(i + k), P.getZ(i + k)), hzK = U.clamp(0.12 + 0.24 * (rr - R0) / (R1 - R0) + 0.85 * (1 - U.smooth(-60, 260, yy)), 0, 1);
        r2.copy(c).lerp(hz, hzK); col.set([r2.r, r2.g, r2.b], (i + k) * 3);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, toneMapped: false }));
    m.frustumCulled = false; m.renderOrder = -9; scene.add(m); S.mountains = m;
  }

  function buildLights(scene) {
    scene.fog = new THREE.FogExp2(COL.horizon, CFG.VIEW.FOG);
    scene.add(new THREE.HemisphereLight(COL.hemiSky, COL.hemiGround, 1.5));
    const sun = new THREE.DirectionalLight(COL.sun, 3.9), R = CFG.VIEW.SHADOW;
    sun.castShadow = true; sun.shadow.mapSize.set(CFG.VIEW.SHADOW_MAP, CFG.VIEW.SHADOW_MAP);
    Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 260 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.2;
    scene.add(sun, sun.target); S.sun = sun;
    sun.shadow.camera.up.set(0, 1, 0);
  }
  /* 阴影范围跟着玩家走，并对齐到阴影贴图像素，避免边缘闪动 */
  const ax = new THREE.Vector3(), ay = new THREE.Vector3();
  S.followShadow = function (x, y, z) {
    const R = CFG.VIEW.SHADOW, tex = 2 * R / S.sun.shadow.mapSize.x;
    ax.crossVectors(UP, S.sunDir).normalize(); ay.crossVectors(S.sunDir, ax);
    v0.set(x, y, z - R * 0.62);
    v0.addScaledVector(ax, Math.round(v0.dot(ax) / tex) * tex - v0.dot(ax)).addScaledVector(ay, Math.round(v0.dot(ay) / tex) * tex - v0.dot(ay));
    S.sun.target.position.copy(v0); S.sun.position.copy(v0).addScaledVector(S.sunDir, 130);
    S.sun.target.updateMatrixWorld(); S.sun.updateMatrixWorld();
  };

  /* ---------- 松树：一层层带雪帽的裙摆 ---------- */
  function ring(n, r, y, rnd, jag, droop) {
    const a = [];
    for (let i = 0; i < n; i++) { const t = (i + 0.5 * rnd()) / n * Math.PI * 2, k = r * (i % 2 ? 1 : jag) * (0.9 + 0.2 * rnd()); a.push([Math.cos(t) * k, y - (i % 2 ? droop : 0), Math.sin(t) * k]); }
    return a;
  }
  function fan(tip, ringPts, flip) {
    const p = [];
    for (let i = 0; i < ringPts.length; i++) { const a = ringPts[i], b = ringPts[(i + 1) % ringPts.length]; p.push(...tip, ...(flip ? a : b), ...(flip ? b : a)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
  }
  function treeGeometry(seed, layers, height, radius, snow) {
    const rnd = U.rng(seed), parts = [{ g: new THREE.CylinderGeometry(0.1, 0.2, 1.5, 6), c: 0x5b4334, m: U.mat(0, 0.55, 0) }];
    const g1 = new THREE.Color(0x1f5a4c), g2 = new THREE.Color(0x3f8a5e);
    for (let i = 0; i < layers; i++) {
      const t = i / layers, y = 0.95 + (height - 0.95) * t * 0.92, h = (height - 0.95) / layers * 1.75, r = radius * Math.pow(1 - t, 0.8) + 0.16;
      const top = [(rnd() - 0.5) * 0.08, Math.min(height, y + h), (rnd() - 0.5) * 0.08], skirt = ring(10, r, y, rnd, 0.72, 0.16);
      parts.push({ g: fan(top, skirt), paint: (px, py, pz, nx, ny, nz, c) => c.copy(g1).lerp(g2, U.clamp((py - y) / h + 0.15, 0, 1) * 0.6 + t * 0.4) });
      parts.push({ g: fan([0, y + 0.3, 0], skirt, true), c: 0x163c3c });
      const f = snow * (0.85 + 0.25 * rnd()), cap = skirt.map((p, k) => { const q = f * (k % 2 ? 1.12 : 0.62 + 0.25 * rnd()); return [top[0] + (p[0] - top[0]) * q * 1.05, top[1] + (p[1] - top[1]) * q + 0.07, top[2] + (p[2] - top[2]) * q * 1.05]; });
      parts.push({ g: fan([top[0], top[1] + 0.07, top[2]], cap), c: 0xf3f7ff });
    }
    return U.merge(parts, true);
  }
  function chunked(scene, items, geos, mat, opt) { // 按路段切块的 InstancedMesh，方便剔除
    const CH = opt.chunk, map = new Map();
    for (const it of items) { const key = Math.floor(-it.z / CH) + ':' + it.v; if (!map.has(key)) map.set(key, []); map.get(key).push(it); }
    const c = new THREE.Color();
    for (const [key, list] of map) {
      const im = new THREE.InstancedMesh(geos[+key.split(':')[1]], mat, list.length);
      list.forEach((it, i) => {
        m0.copy(U.mat(it.x, T.height(it.x, it.z) - opt.sink * it.k, it.z, 0, it.r, 0, it.k, it.k * (it.sy || 1), it.k)); im.setMatrixAt(i, m0);
        const b = 0.86 + 0.16 * ((it.r * 7.13) % 1); im.setColorAt(i, c.setRGB(b, b, b));
      });
      im.castShadow = true; im.receiveShadow = opt.receive; im.computeBoundingSphere(); im.computeBoundingBox && im.computeBoundingBox();
      im.userData.s = (Math.floor(-list[0].z / CH) + 0.5) * CH; im.userData.half = CH / 2; scene.add(im); S.chunks.push(im);
    }
  }
  function rockGeometry(seed) {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v0.fromBufferAttribute(p, i);
      const n = 1 + 0.42 * U.noise(v0.x * 1.5 + seed, v0.y * 1.5 + v0.z * 1.9) + 0.12 * U.noise(v0.x * 4 + seed, v0.z * 4 + v0.y * 3);
      p.setXYZ(i, v0.x * n * 1.12, v0.y * n * 0.85, v0.z * n);
    }
    return U.merge([{ g, paint: (x, y, z, nx, ny, nz, c) => { if (ny > 0.62 && y > 0.1) c.set(0xf6f9ff); else c.set(y < 0.1 ? 0x4a4a58 : 0x6a6673).offsetHSL(0, 0, 0.05 * U.noise(x * 3, z * 3 + y)); } }], true);
  }

  /* ---------- 旗门：杆一个网格、旗面一个网格，门号从同一张贴图取 ---------- */
  function buildGates(scene) {
    const poles = [], n = T.gates.length, cols = 8, rows = 4;
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
    const cx = cv.getContext('2d'), w = 128, h = 128;
    const pos = [], uv = [], st = [], sway = [], idx = [], nor = [];
    T.gates.forEach((g, i) => {
      const red = g.color === 'red', c = i % cols, r = Math.floor(i / cols), hex = red ? '#e23b2e' : '#1f62d0', dark = red ? '#a3211a' : '#123f95';
      cx.fillStyle = hex; cx.fillRect(c * w, r * h, w, h); cx.fillStyle = dark; cx.fillRect(c * w, r * h + 100, w, 28);
      cx.fillStyle = '#fff'; cx.font = '800 82px ' + FONT; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(i + 1, c * w + w / 2, r * h + 53);
      g.y = T.height(g.x, g.z);
      for (const sd of [-1, 1]) {
        const at = (o) => { const x = g.x + g.rx * o, z = g.z + g.rz * o; return [x, T.height(x, z), z]; };
        const inner = at(sd * CFG.GATE.HALF), outer = at(sd * (CFG.GATE.HALF + 1.55));
        for (const p of [inner, outer]) {
          poles.push({ g: new THREE.CylinderGeometry(0.045, 0.045, 2.5, 6), c: red ? COL.red : COL.blue, m: U.mat(p[0], p[1] + 1.05, p[2]) });
          poles.push({ g: new THREE.CylinderGeometry(0.05, 0.05, 0.22, 6), c: 0xffffff, m: U.mat(p[0], p[1] + 2.2, p[2]) });
        }
        const a = sd < 0 ? outer : inner, b = sd < 0 ? inner : outer, b0 = pos.length / 3; // a 在左
        for (let k = 0; k <= 6; k++) for (let v = 0; v < 2; v++) {
          const f = k / 6; pos.push(U.lerp(a[0], b[0], f), U.lerp(a[1], b[1], f) + (v ? 2.05 : 0.95), U.lerp(a[2], b[2], f));
          uv.push((c + 0.02 + f * 0.96) / cols, 1 - (r + (v ? 0.02 : 0.98)) / rows); st.push(i); sway.push(Math.sin(f * Math.PI)); nor.push(-g.tx, 0.25, -g.tz);
          if (k && v) { const e = b0 + k * 2; idx.push(e - 2, e, e - 1, e - 1, e, e + 1); }
        }
      }
    });
    const pm = new THREE.Mesh(U.merge(poles), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
    pm.castShadow = true; scene.add(pm);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aGate', new THREE.Float32BufferAttribute(st, 1)); g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1)); g.setIndex(idx);
    const state = new THREE.DataTexture(new Uint8Array(32 * 4), 32, 1); state.needsUpdate = true; // 每道门一个像素：r=已过 g=漏过
    const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.75 });
    S.gateTime = { value: 0 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = S.gateTime; sh.uniforms.tState = { value: state };
      sh.vertexShader = 'uniform float uT; uniform sampler2D tState; attribute float aGate, aSway; varying vec4 vS;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
         vS = texture2D(tState, vec2((aGate+.5)/32., .5));
         transformed += normal*aSway*(.07*sin(uT*7.+aGate*1.7+position.y*3.)+.04+.35*vS.b*sin(uT*30.));`);
      sh.fragmentShader = 'varying vec4 vS;\n' + sh.fragmentShader.replace('#include <map_fragment>',
        `#include <map_fragment>
         float wh = smoothstep(.5,.9,min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b)));
         diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.04,.48,.28), vec3(1.), wh), vS.r);
         diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.33,.36,.42), vec3(.7), wh), vS.g);`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb*.38;'); // 布料透光，背光也看得清门号
    };
    const fm = new THREE.Mesh(g, mat); fm.castShadow = true; scene.add(fm);
    S.setGate = function (i, r, g2, b) { const d = state.image.data; d[i * 4] = r * 255; d[i * 4 + 1] = g2 * 255; d[i * 4 + 2] = b * 255; state.needsUpdate = true; };
    S.resetGates = function () { state.image.data.fill(0); state.needsUpdate = true; };

    // 下一道门的提示：雪面上的引导线 + 悬浮箭头
    const mk = new THREE.Group(), mm = new THREE.MeshBasicMaterial({ color: COL.amber, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
    const sh = new THREE.Shape(); sh.moveTo(0, -0.62); sh.lineTo(0.72, 0.1); sh.lineTo(0.72, 0.5); sh.lineTo(0, -0.2); sh.lineTo(-0.72, 0.5); sh.lineTo(-0.72, 0.1); sh.closePath();
    const a1 = new THREE.Mesh(new THREE.ShapeGeometry(sh), mm), a2 = new THREE.Mesh(a1.geometry, mm); mk.add(a1, a2);
    const strip = new THREE.BufferGeometry(); strip.setAttribute('position', new THREE.BufferAttribute(new Float32Array(17 * 2 * 3), 3));
    const si = []; for (let k = 0; k < 16; k++) if (k % 2 === 0) { const e = k * 2; si.push(e, e + 2, e + 1, e + 1, e + 2, e + 3); } strip.setIndex(si);
    const line = new THREE.Mesh(strip, new THREE.MeshBasicMaterial({ color: COL.amber, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide })); line.frustumCulled = false;
    scene.add(mk, line);
    let cur = -1;
    S.markGate = function (i, t) {
      const g = T.gates[i]; mk.visible = line.visible = !!g; if (!g) { cur = i; return; }
      if (cur !== i) {
        cur = i; const p = strip.attributes.position;
        for (let k = 0; k <= 16; k++) for (let v = 0; v < 2; v++) { const o = (k / 16 * 2 - 1) * (CFG.GATE.HALF - 0.2), f = (v ? 0.16 : -0.16), x = g.x + g.rx * o + g.tx * f, z = g.z + g.rz * o + g.tz * f; p.setXYZ(k * 2 + v, x, T.height(x, z) + 0.05, z); }
        p.needsUpdate = true;
      }
      const b = Math.sin(t * 4) * 0.18; mk.position.set(g.x, g.y + 3.9 + b, g.z); mk.rotation.y = Math.atan2(-g.tx, -g.tz);
      a2.position.y = 0.85; mm.opacity = 0.75 + 0.2 * Math.sin(t * 4);
    };
    S.markGate(0, 0);
  }

  function banner(text, bg, fg, check, w, h) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(1024 * h / w);
    const c = cv.getContext('2d'), H = cv.height; c.fillStyle = bg; c.fillRect(0, 0, 1024, H);
    if (check) { const q = H / 4; for (let y = 0; y < 4; y++) for (let x = 0; x < 1024 / q; x++) if (x * q < 300 || x * q > 724 - q * 0.5) { c.fillStyle = (x + y) % 2 ? '#fff' : '#17203a'; c.fillRect(x * q, y * q, q, q); } }
    c.fillStyle = fg; c.font = '900 ' + H * 0.62 + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
    [...text].forEach((ch, i) => c.fillText(ch, 512 + (i - (text.length - 1) / 2) * H * 0.95, H * 0.53));
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  const bannerMat = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.8, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.38 }); // 背光时也看得清字

  /* ---------- 起点门、终点拱门、木屋、观众、彩旗 ---------- */
  function buildPlaces(scene) {
    const parts = [], box = new THREE.BoxGeometry(1, 1, 1), put = (c, x, y, z, sx, sy, sz, ry, rz) => parts.push({ g: box, c, m: U.mat(x, y, z, 0, ry || 0, rz || 0, sx, sy, sz) });
    // 起点门：木架 + 横幅
    const ys = T.height(0, -5);
    for (const sd of [-1, 1]) {
      const x = sd * 5.4, y = T.height(x, -5);
      put(0x7a4f33, x, y + 2, -5, 0.38, 4.6, 0.38); put(0x5f3d28, x, y + 1.5, -4.1, 0.2, 3.6, 0.2, 0, 0); put(0xffffff, x, y + 4.36, -5, 0.52, 0.14, 0.52);
      for (let k = 0; k < 5; k++) { const z = -4 + k * 2.3, xx = sd * 5.4, yy = T.height(xx, z); put(0x7a4f33, xx, yy + 0.45, z, 0.12, 1.1, 0.12); if (k) put(0xf2542d, xx, yy + 0.8, z - 1.15, 0.05, 0.3, 2.2); }
    }
    put(0x7a4f33, 0, ys + 4.25, -5, 11.8, 0.24, 0.3); put(0xffffff, 0, ys + 4.42, -5, 11.9, 0.12, 0.42);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.25, 0.08), bannerMat(banner('起点', '#f2542d', '#fff8ea', false, 7.2, 1.25)));
    b1.position.set(0, ys + 3.45, -5); b1.castShadow = true; scene.add(b1);
    // 终点拱门：充气拱，红白相间
    const z = -L, y0 = T.height(0, z), R = 14.6, H = 6.4, pts = [[-R, -0.6], [-R, H - 2.2], [-R + 0.7, H - 0.7], [-R + 2.4, H], [R - 2.4, H], [R - 0.7, H - 0.7], [R, H - 2.2], [R, -0.6]].map((p) => new THREE.Vector3(p[0], p[1], 0));
    const path = new THREE.CurvePath(); for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    const tube = new THREE.TubeGeometry(path, 76, 0.72, 14, false).toNonIndexed(), tu = tube.attributes.uv, tubeSeg = [];
    for (let i = 0; i < tu.count; i += 3) tubeSeg.push(Math.floor(Math.min(tu.getX(i), tu.getX(i + 1), tu.getX(i + 2)) * 76 + 0.01));
    const wh = new THREE.Color(0xfdf7ec), rd = new THREE.Color(COL.jacket);
    parts.push({ g: tube, m: U.mat(0, y0, z), paint: (x, y, zz, nx, ny, nz, c, i) => c.copy(Math.floor(tubeSeg[Math.floor(i / 3)] / 4) % 2 ? wh : rd) });
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(13, 1.9, 0.1), bannerMat(banner('终点', '#fdf7ec', '#17203a', true, 13, 1.9)));
    b2.position.set(0, y0 + H - 1.75, z + 0.1); b2.castShadow = true; scene.add(b2);
    for (let k = 0; k < 28; k++) for (let j = 0; j < 2; j++) { // 终点线棋盘格
      const x = -14 + k + 0.5, zz = z + 0.5 - j; put((k + j) % 2 ? 0x1b2440 : 0xffffff, x, T.height(x, zz) + 0.0, zz, 1, 0.06, 1);
    }
    // 木屋
    for (const h of [[-27, L + 20, 0.35, 1.15], [-33, L + 46, 0.7, 0.95], [28, L + 28, -0.45, 1.25], [27, L + 60, -0.7, 0.9], [-13, -22, 0.8, 0.8]]) {
      const [x, s, r, k] = h, y = T.height(x, -s), M = U.mat(x, y, -s, 0, r, 0, k, k, k), add = (g, c, m) => parts.push({ g, c, m: m ? M.clone().multiply(m) : M, flat: true });
      add(box, 0x8a5a3a, U.mat(0, 1.4, 0, 0, 0, 0, 7, 3.4, 5)); add(box, 0x5f3d28, U.mat(0, 0.1, 0, 0, 0, 0, 7.4, 0.9, 5.4));
      for (const sd of [-1, 1]) { add(box, 0x4a3024, U.mat(0, 4.1, sd * 1.62, sd * 0.62, 0, 0, 8.2, 0.18, 4.2)); add(box, 0xf7f9ff, U.mat(0, 4.34, sd * 1.66, sd * 0.62, 0, 0, 8.4, 0.34, 4.3)); }
      for (const sd of [-1, 1]) add(fan([sd * 3.5, 5.0, 0], [[sd * 3.5, 3.05, -2.5], [sd * 3.5, 3.05, 2.5]]), 0x8a5a3a); // 山墙
      for (const wx of [-2, 0, 2]) { add(box, 0xffffff, U.mat(wx, 1.8, 2.52, 0, 0, 0, 1.25, 1.25, 0.06)); add(box, 0xffc765, U.mat(wx, 1.8, 2.55, 0, 0, 0, 1, 1, 0.06)); }
      add(box, 0x6a5a55, U.mat(2.2, 5.2, -0.8, 0, 0, 0, 0.8, 1.8, 0.8)); add(box, 0xf7f9ff, U.mat(2.2, 6.15, -0.8, 0, 0, 0, 0.95, 0.2, 0.95));
    }
    // 彩旗绳
    const flagCol = [COL.red, COL.amber, COL.blue, 0xffffff, COL.scarf], tri = fan([0, -0.55, 0], [[-0.22, 0, 0], [0.22, 0, 0]]);
    for (const sd of [-1, 1]) for (let s = L - 60; s < L + 40; s += 12) {
      const x = sd * (14 + 1.9), xb = x, y = T.height(x, -s), yb = T.height(xb, -(s + 12)); put(0x7a4f33, x, y + 1.1, -s, 0.12, 2.6, 0.12);
      for (let k = 0; k < 14; k++) { const f = (k + 0.5) / 14; parts.push({ g: tri, c: flagCol[k % 5], m: U.mat(x, U.lerp(y, yb, f) + 2.3 - 0.5 * Math.sin(Math.PI * f), -(s + 12 * f), 0, Math.PI / 2, 0) }); }
    }
    const pm = new THREE.Mesh(U.merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide }));
    pm.castShadow = pm.receiveShadow = true; scene.add(pm);
    // 跳台蓝线与边旗
    const kp = [];
    for (const k of T.kickers) {
      const l = Math.hypot(1, k.slope), HW = CFG.KICKER.HALF_WIDTH;
      const line = (s, w) => { const p = []; for (let i = 0; i < 12; i++) { const c = (o, ds) => { const ss = s + ds, x = k.x + (ss - k.lip) * k.slope + o; return [x, T.height(x, -ss) + 0.045, -ss]; }, a = -HW + i / 12 * 2 * HW, b = -HW + (i + 1) / 12 * 2 * HW; p.push(...c(a, 0), ...c(b, 0), ...c(a, w), ...c(a, w), ...c(b, 0), ...c(b, w)); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g; };
      kp.push({ g: line(k.lip - 0.75, 0.6), c: 0x2468d8 }, { g: line(k.lip - 4.2, 0.35), c: 0x5b93ea }, { g: line(k.lip - 7.2, 0.35), c: 0x5b93ea });
      for (const sd of [-1, 1]) { const x = k.x + sd * (HW + 0.5) * (1 / l), zz = -k.lip + 0.4, y = T.height(x, zz); kp.push({ g: new THREE.CylinderGeometry(0.05, 0.05, 2, 6), c: 0x26335c, m: U.mat(x, y + 0.9, zz) }, { g: fan([0.75, 0, 0], [[0, 0.3, 0], [0, -0.3, 0]]), c: COL.amber, m: U.mat(x, y + 1.6, zz) }); }
    }
    const km = new THREE.Mesh(U.merge(kp), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })); km.receiveShadow = true; km.castShadow = true; scene.add(km);
    // 观众
    const person = U.merge([
      { g: new THREE.CylinderGeometry(0.2, 0.27, 0.72, 7), c: 0xffffff, m: U.mat(0, 1.08, 0) }, { g: new THREE.BoxGeometry(0.36, 0.75, 0.24), c: 0x2b3350, m: U.mat(0, 0.36, 0) },
      { g: new THREE.SphereGeometry(0.17, 8, 6), c: 0xe9b48f, m: U.mat(0, 1.6, 0) }, { g: new THREE.SphereGeometry(0.19, 8, 5, 0, 6.3, 0, 1.6), c: 0xffffff, m: U.mat(0, 1.64, 0) },
      { g: new THREE.CylinderGeometry(0.06, 0.06, 0.62, 5), c: 0xffffff, m: U.mat(-0.32, 1.45, 0, 0, 0, 0.5) }, { g: new THREE.CylinderGeometry(0.06, 0.06, 0.62, 5), c: 0xffffff, m: U.mat(0.32, 1.45, 0, 0, 0, -0.5) },
    ]);
    const rnd = U.rng(99), NP = 54, im = new THREE.InstancedMesh(person, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), NP), pc = [0xf2542d, 0x19a7a0, 0xffb020, 0x3d6fe0, 0xe85d9a, 0x8a5cd6, 0xf4f1e8], cc = new THREE.Color();
    S.crowd = [];
    for (let i = 0; i < NP; i++) { const sd = i % 2 ? 1 : -1, s = L - 46 + rnd() * 74, x = sd * (17 + rnd() * 3.4); S.crowd.push({ x, z: -s, y: T.height(x, -s), r: -sd * Math.PI / 2 + (rnd() - 0.5), p: rnd() * 6.28, k: 0.95 + rnd() * 0.2 }); im.setColorAt(i, cc.set(pc[Math.floor(rnd() * pc.length)])); }
    im.castShadow = true; im.frustumCulled = false; scene.add(im); S.crowdMesh = im;
  }
  function moveCrowd(t) {
    S.crowd.forEach((c, i) => { m0.copy(U.mat(c.x, c.y + Math.max(0, Math.sin(t * 6 + c.p)) * 0.28, c.z, 0, c.r, 0, c.k)); S.crowdMesh.setMatrixAt(i, m0); });
    S.crowdMesh.instanceMatrix.needsUpdate = true;
  }

  /* ---------- 缆车 ---------- */
  function buildLift(scene) {
    const parts = [], tops = [], u = T.liftU;
    for (let s = -90; s <= L + 130; s += 88) {
      const x = T.centerX(s) + u, y = T.height(x, -s);
      parts.push({ g: new THREE.CylinderGeometry(0.22, 0.36, 12, 8), c: 0x5c6a86, m: U.mat(x, y + 5.6, -s) }, { g: new THREE.BoxGeometry(5.6, 0.28, 0.34), c: 0x46536f, m: U.mat(x, y + 11.4, -s) });
      for (const sd of [-1, 1]) parts.push({ g: new THREE.BoxGeometry(0.2, 0.3, 1.5), c: COL.amber, m: U.mat(x + sd * 2.4, y + 11.7, -s) });
      tops.push(new THREE.Vector3(x, y + 11.85, -s));
    }
    const pm = new THREE.Mesh(U.merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); pm.castShadow = true; scene.add(pm);
    const at = (f, sd, out) => { const i = Math.min(tops.length - 2, Math.floor(f)), t = f - i; out.lerpVectors(tops[i], tops[i + 1], t); out.x += sd * 2.4; out.y -= Math.sin(Math.PI * t) * 1.6; return out; };
    const lp = []; for (const sd of [-1, 1]) for (let k = 0; k < (tops.length - 1) * 12; k++) { at(k / 12, sd, v0); lp.push(v0.x, v0.y, v0.z); at((k + 1) / 12 - 1e-6, sd, v0); lp.push(v0.x, v0.y, v0.z); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x3a4562 })));
    const chair = U.merge([
      { g: new THREE.CylinderGeometry(0.04, 0.04, 2.2, 5), c: 0x46536f, m: U.mat(0, -1.1, 0) }, { g: new THREE.BoxGeometry(1.9, 0.12, 0.6), c: 0x2b3350, m: U.mat(0, -2.35, 0) },
      { g: new THREE.BoxGeometry(1.9, 0.7, 0.1), c: COL.jacket, m: U.mat(0, -1.95, 0.3) }, { g: new THREE.BoxGeometry(2, 0.06, 0.06), c: COL.amber, m: U.mat(0, -1.8, -0.4) },
    ]);
    const NC = 76, im = new THREE.InstancedMesh(chair, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), NC); im.frustumCulled = false; im.castShadow = true; scene.add(im);
    S.moveLift = function (t) {
      const n = tops.length - 1;
      for (let i = 0; i < NC; i++) { const up = i % 2, f = (((i >> 1) / (NC / 2) * n + (up ? -1 : 1) * t * 0.03) % n + n) % n; at(f, up ? 1 : -1, v1); m0.copy(U.mat(v1.x, v1.y, v1.z, 0, up ? Math.PI : 0, 0)); im.setMatrixAt(i, m0); }
      im.instanceMatrix.needsUpdate = true;
    };
  }

  S.build = function (scene) {
    S.chunks = [];
    buildSky(scene); buildMountains(scene); buildLights(scene); T.buildMeshes(scene);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: false });
    chunked(scene, T.trees, [treeGeometry(5, 5, 7.6, 1.75, 0.78), treeGeometry(21, 6, 9.4, 1.8, 0.68), treeGeometry(37, 4, 5.8, 1.65, 0.86)], mat, { chunk: 80, sink: 0.12, receive: true });
    chunked(scene, T.rocks, [rockGeometry(3.7), rockGeometry(11.2)], mat, { chunk: 240, sink: 0.12, receive: true });
    // 雪堆
    const mg = new THREE.IcosahedronGeometry(1, 2), mp = mg.attributes.position;
    for (let i = 0; i < mp.count; i++) { v0.fromBufferAttribute(mp, i); const n = 1 + 0.2 * U.noise(v0.x * 1.7 + 4, v0.z * 1.7 + v0.y); mp.setXYZ(i, v0.x * n * 1.35, v0.y * n * 0.55, v0.z * n); }
    mg.computeVertexNormals();
    for (let i = 0; i < mp.count; i++) { v0.fromBufferAttribute(mp, i); v1.set(v0.x / 1.8, v0.y / 0.3, v0.z).normalize(); mg.attributes.normal.setXYZ(i, v1.x, v1.y, v1.z); }
    T.mounds.forEach((m) => (m.v = 0));
    chunked(scene, T.mounds, [mg], new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.9 }), { chunk: 240, sink: 0.15, receive: true });
    // 道边标杆：左蓝右橙，一眼看出边界
    const mk = (c) => U.merge([{ g: new THREE.CylinderGeometry(0.05, 0.05, 1.7, 6), c: 0x2b3350, m: U.mat(0, 0.7, 0) }, { g: new THREE.CylinderGeometry(0.075, 0.075, 0.5, 6), c, m: U.mat(0, 1.4, 0) }, { g: new THREE.CylinderGeometry(0.078, 0.078, 0.1, 6), c: 0xffffff, m: U.mat(0, 1.4, 0) }]);
    chunked(scene, T.posts.map((p) => ({ x: p.x, z: p.z, k: 1, r: 0, v: p.sd > 0 ? 1 : 0 })), [mk(COL.blue), mk(COL.jacket)], mat, { chunk: 400, sink: 0, receive: false });
    buildGates(scene); buildPlaces(scene); buildLift(scene); moveCrowd(0);
  };
  S.update = function (cam, s, t, back) { // back：镜头会回头看时，多保留身后的物件
    S.sky.uniforms.t.value = t; S.gateTime.value = t;
    S.mountains.position.set(cam.x, cam.y - 60, cam.z);
    const D = CFG.VIEW.DRAW;
    const cs = -cam.z - (back ? 420 : 0);
    for (const c of S.chunks) c.visible = c.userData.s + c.userData.half > cs - 40 && c.userData.s - c.userData.half < cs + D + (back ? 200 : 0);
    for (const c of T.group.children) c.visible = c.userData.s > cs - 80 && c.userData.s < cs + D + 60 + (back ? 200 : 0);
    S.moveLift(t);
    if (s > L - 320) moveCrowd(t);
  };
})();
