/* ============================================================
 * world.js —— 程序化雪道地形、旗门、树林、岩石、拱门、远山
 * 地形高度统一走 SB.heightAt(d, u)，物理与网格共用同一函数，
 * 保证玩家永远贴合地形。d=下坡里程（米），u=相对中心线横向偏移。
 * ============================================================ */
(function () {
  'use strict';
  const C = SB.CFG;
  const TAU = SB.TAU;

  /* ---------------- 中心线（轻微弯道） ---------------- */
  SB.centerX = function (d) {
    return C.CURVE_A1 * Math.sin(d / C.CURVE_L1 * TAU + C.CURVE_P1)
         + C.CURVE_A2 * Math.sin(d / C.CURVE_L2 * TAU + C.CURVE_P2);
  };
  // 中心线切线方向对应的 yaw（前进方向为 -Z，yaw=atan2(dx,1)）
  SB.centerYaw = function (d) {
    const e = 1.0;
    const dx = (SB.centerX(d + e) - SB.centerX(d - e)) / (2 * e);
    return Math.atan2(dx, 1);
  };

  /* ---------------- 跳台（高度函数的一部分） ---------------- */
  // 固定布置的跳台：lipD 为起跳沿里程，u 为横向位置
  SB.RAMPS = [
    { lipD: 255, u: -2.5, h: 2.3, run: 13, land: 16, width: 4.6 },
    { lipD: 420, u: 3.2,  h: 2.6, run: 14, land: 17, width: 4.8 },
    { lipD: 585, u: -1.0, h: 2.2, run: 12, land: 15, width: 4.4 },
    { lipD: 760, u: 4.0,  h: 2.8, run: 15, land: 18, width: 5.0 },
    { lipD: 930, u: -3.4, h: 2.4, run: 13, land: 16, width: 4.7 },
    { lipD: 1105, u: 1.6, h: 2.6, run: 14, land: 17, width: 4.8 },
    { lipD: 1265, u: -2.0, h: 2.2, run: 12, land: 15, width: 4.5 }
  ];

  function smooth01(t) { return t * t * (3 - 2 * t); }

  // 单个跳台对高度的贡献
  function rampHeight(d, u) {
    let add = 0;
    for (let i = 0; i < SB.RAMPS.length; i++) {
      const r = SB.RAMPS[i];
      let profile = 0;
      if (d < r.lipD) {
        const t = SB.clamp((d - (r.lipD - r.run)) / r.run, 0, 1);
        profile = Math.pow(t, 1.7);           // 越接近起跳沿越陡
      } else {
        const t = SB.clamp((d - r.lipD) / r.land, 0, 1);
        profile = 1 - smooth01(t);             // 落地侧平滑回落
      }
      if (profile <= 0) continue;
      const du = (u - r.u) / r.width;
      const lateral = Math.pow(Math.cos(SB.clamp(du, -1, 1) * Math.PI / 2), 2);
      add += r.h * profile * lateral;
    }
    return add;
  }

  /* ---------------- 统一地形高度函数 ---------------- */
  SB.heightAt = function (d, u) {
    // 基础下坡
    let h = -C.BASE_GRADE * d;
    // 连续 roller 起伏（两组叠加，避免机械感）
    h += C.ROLLER_AMP * Math.sin(d / C.ROLLER_WAVELEN * TAU + 0.6);
    h += C.ROLLER2_AMP * Math.sin(d / C.ROLLER2_WAVELEN * TAU + 2.2);
    // 横向细微起伏（雪面质感）
    h += 0.32 * Math.sin(u * 0.12 + d * 0.045);
    h += 0.16 * Math.sin(u * 0.31 - d * 0.09 + 1.0);
    // 跳台
    h += rampHeight(d, u);
    // 雪道外两侧略微抬高，形成雪堆/林带地势
    const edge = Math.max(0, Math.abs(u) - C.TRACK_HALF_WIDTH);
    h += edge * 0.055;
    return h;
  };

  // 世界坐标 (x,z) -> 地形高度（z=-d）
  SB.groundHeight = function (x, z) {
    const d = -z;
    return SB.heightAt(d, x - SB.centerX(d));
  };

  /* ---------------- 程序化雪面纹理（Canvas） ---------------- */
  function makeSnowTextures(renderer) {
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');

    // 底色
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, '#fbfdff');
    g.addColorStop(1, '#eef5fb');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // 细噪声颗粒
    const rng = SB.makeRng(99173);
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = (rng() - 0.5) * 14;
      data[i] = SB.clamp(data[i] + n, 0, 255);
      data[i + 1] = SB.clamp(data[i + 1] + n, 0, 255);
      data[i + 2] = SB.clamp(data[i + 2] + n * 0.8, 0, 255);
    }
    ctx.putImageData(img, 0, 0);

    // 压雪机条纹（沿下坡方向的梳齿纹）
    ctx.strokeStyle = 'rgba(150,178,205,0.20)';
    ctx.lineWidth = 1.4;
    for (let x = 0; x < size; x += 7) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, size);
      ctx.stroke();
    }
    // 少量雪晶亮点
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 260; i++) {
      const x = rng() * size, y = rng() * size;
      ctx.fillRect(x, y, 1.4, 1.4);
    }

    const map = new THREE.CanvasTexture(cv);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const bump = new THREE.CanvasTexture(cv);
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    bump.anisotropy = map.anisotropy;
    return { map, bump };
  }

  /* ---------------- 天空穹顶（渐变 + 太阳光晕） ---------------- */
  function buildSky(scene) {
    const geo = new THREE.SphereGeometry(1200, 32, 18);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x2f6fc0) },
        midColor: { value: new THREE.Color(0x9cc8ec) },
        horizonColor: { value: new THREE.Color(0xeaf4fb) },
        sunDir: { value: new THREE.Vector3(0.42, 0.5, 0.42).normalize() }
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 topColor; uniform vec3 midColor; uniform vec3 horizonColor;
        uniform vec3 sunDir;
        void main() {
          float h = clamp(vDir.y, -0.1, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.35, h));
          col = mix(col, topColor, smoothstep(0.25, 0.85, h));
          float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
          col += vec3(1.0, 0.93, 0.78) * pow(s, 420.0) * 1.1;   // 太阳圆盘
          col += vec3(1.0, 0.92, 0.75) * pow(s, 10.0) * 0.16;    // 光晕
          gl_FragColor = vec4(col, 1.0);
        }`
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.frustumCulled = false;
    scene.add(sky);
    return sky;
  }

  /* ---------------- 远景雪山 ---------------- */
  function buildMountains(scene, rng) {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd7e6f2, roughness: 1, metalness: 0, flatShading: true
    });
    const matFar = new THREE.MeshStandardMaterial({
      color: 0xb9d0e4, roughness: 1, metalness: 0, flatShading: true
    });
    // 沿雪道两侧布置多排锥状山峰（离雪道足够远，避免山体压到赛道上）
    for (let d = -120; d <= C.COURSE_LENGTH + 220; d += 105) {
      for (const side of [-1, 1]) {
        if (rng() < 0.3) continue;
        const u = side * (250 + rng() * 230);
        const x = SB.centerX(d) + u;
        const z = -d + (rng() - 0.5) * 70;
        const h = 120 + rng() * 130;
        const r = 80 + rng() * 80;
        const geo = new THREE.ConeGeometry(r, h, 5 + Math.floor(rng() * 3));
        const m = new THREE.Mesh(geo, rng() < 0.5 ? mat : matFar);
        const baseY = SB.heightAt(d, SB.clamp(u, -C.TERRAIN_HALF_WIDTH, C.TERRAIN_HALF_WIDTH)) - 25;
        m.position.set(x, baseY + h / 2, z);
        m.rotation.y = rng() * TAU;
        group.add(m);
        // 雪顶
        if (rng() < 0.7) {
          const capH = h * 0.32;
          const cap = new THREE.Mesh(
            new THREE.ConeGeometry(r * 0.34, capH, 5),
            new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true })
          );
          cap.position.set(x, baseY + h - capH / 2 + 1, z);
          cap.rotation.y = m.rotation.y;
          group.add(cap);
        }
      }
    }
    scene.add(group);
  }

  /* ---------------- 云朵（精灵贴片） ---------------- */
  function buildClouds(scene, rng) {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 128;
    const ctx = cv.getContext('2d');
    const blobs = [[70, 78, 46], [120, 64, 56], [175, 80, 44], [110, 88, 52]];
    for (const [x, y, r] of blobs) {
      const g = ctx.createRadialGradient(x, y, 4, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false });
    for (let i = 0; i < 14; i++) {
      const d = rng() * (C.COURSE_LENGTH + 300) - 100;
      const s = new THREE.Sprite(mat);
      s.position.set(SB.centerX(d) + (rng() - 0.5) * 500, 150 + rng() * 90, -d);
      const scale = 90 + rng() * 110;
      s.scale.set(scale, scale * 0.45, 1);
      scene.add(s);
    }
  }

  /* ---------------- 地形网格 ---------------- */
  function buildTerrain(scene, renderer) {
    const { map, bump } = makeSnowTextures(renderer);
    const dMin = -110, dMax = C.COURSE_LENGTH + 150;
    const dStep = 4;
    const uMin = -C.TERRAIN_HALF_WIDTH, uMax = C.TERRAIN_HALF_WIDTH;
    const uStep = 5;
    const rows = Math.floor((dMax - dMin) / dStep) + 1;
    const cols = Math.floor((uMax - uMin) / uStep) + 1;

    const positions = new Float32Array(rows * cols * 3);
    const colors = new Float32Array(rows * cols * 3);
    const uvs = new Float32Array(rows * cols * 2);
    const indices = [];

    const cTrack = new THREE.Color(0xffffff);
    const cOffA = new THREE.Color(0xe6f0f8);
    const cOffB = new THREE.Color(0xd8e7f3);
    const tmp = new THREE.Color();
    const rng = SB.makeRng(4242);

    let p = 0, cp = 0, up = 0;
    for (let r = 0; r < rows; r++) {
      const d = dMin + r * dStep;
      const cx = SB.centerX(d);
      for (let c = 0; c < cols; c++) {
        const u = uMin + c * uStep;
        const x = cx + u;
        const z = -d;
        const y = SB.heightAt(d, u);
        positions[p++] = x; positions[p++] = y; positions[p++] = z;

        // 顶点色：雪道内纯白，道外偏冷蓝并带随机变化
        if (Math.abs(u) <= C.TRACK_HALF_WIDTH) {
          tmp.copy(cTrack).multiplyScalar(0.965 + rng() * 0.035);
        } else {
          const t = SB.clamp((Math.abs(u) - C.TRACK_HALF_WIDTH) / 60, 0, 1);
          tmp.copy(cOffA).lerp(cOffB, t).multiplyScalar(0.94 + rng() * 0.05);
        }
        colors[cp++] = tmp.r; colors[cp++] = tmp.g; colors[cp++] = tmp.b;

        uvs[up++] = u / 5;
        uvs[up++] = d / 5;
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const cc = a + cols;
        const dd = cc + 1;
        // 注意绕序：d 增大 => z 减小，需保证正面朝上（+Y）
        indices.push(a, b, cc, b, dd, cc);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map, bumpMap: bump, bumpScale: 0.18,
      vertexColors: true, roughness: 0.93, metalness: 0.0
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }

  /* ---------------- 旗门 ---------------- */
  function gateNumberTexture(num, bg) {
    const cv = document.createElement('canvas');
    cv.width = 160; cv.height = 110;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 160, 110);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, 0, 160, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 62px "Noto Sans CJK SC", "Arial", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), 80, 60);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function buildGates(scene) {
    const gates = [];
    const rng = SB.makeRng(77123);
    const poleGeo = new THREE.CylinderGeometry(0.075, 0.095, 2.0, 8);
    const poleMatRed = new THREE.MeshStandardMaterial({ color: 0xe02b45, roughness: 0.55 });
    const poleMatBlue = new THREE.MeshStandardMaterial({ color: 0x1f6fe0, roughness: 0.55 });
    const flagGeo = new THREE.PlaneGeometry(0.95, 0.66);

    for (let i = 0; i < C.GATE_COUNT; i++) {
      const d = C.GATE_FIRST_D + i * C.GATE_SPACING;
      // 旗门中心在雪道内左右分布，保证不贴近边界
      const u = 6.8 * Math.sin(i * 1.31 + 0.6) + 2.2 * Math.sin(i * 0.57 + 1.7);
      const isRed = i % 2 === 0;
      const colorHex = isRed ? 0xef3e57 : 0x2f7de1;
      const colorCss = isRed ? '#e02b45' : '#1f6fe0';
      const cx = SB.centerX(d);
      const z = -d;

      const group = new THREE.Group();
      const gate = {
        index: i, d, u, color: isRed ? 'red' : 'blue',
        passed: false, missed: false, group,
        poleL: null, poleR: null
      };

      for (const side of [-1, 1]) {
        const pu = u + side * C.GATE_HALF_WIDTH;
        const px = cx + pu;
        const py = SB.heightAt(d, pu);
        const pole = new THREE.Mesh(poleGeo, isRed ? poleMatRed : poleMatBlue);
        pole.position.set(px, py + 1.0, z);
        pole.castShadow = true;
        group.add(pole);
        if (side === -1) gate.poleL = pole; else gate.poleR = pole;

        // 门旗：带门号，朝外展开，不遮挡通行开口
        const tex = gateNumberTexture(i + 1, colorCss);
        const flagMat = new THREE.MeshStandardMaterial({
          map: tex,
          side: THREE.DoubleSide, roughness: 0.7,
          emissive: new THREE.Color(colorHex), emissiveIntensity: 0.12
        });
        const flag = new THREE.Mesh(flagGeo, flagMat);
        flag.position.set(px + side * 0.42, py + 1.55, z);
        flag.rotation.y = side * 0.12;
        flag.castShadow = true;
        flag.userData.normalTex = tex;
        flag.userData.normalEmissive = colorHex;
        group.add(flag);
        gate['flag' + (side < 0 ? 'L' : 'R')] = flag;
      }
      scene.add(group);
      gates.push(gate);
    }
    return gates;
  }

  /* ---------------- 起点 / 终点拱门 ---------------- */
  function bannerTexture(text, sub, bg1, bg2) {
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 220;
    const ctx = cv.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 1024, 0);
    g.addColorStop(0, bg1); g.addColorStop(1, bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 220);
    // 格子装饰边
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (let x = 0; x < 1024; x += 44) {
      ctx.fillRect(x, 0, 22, 18);
      ctx.fillRect(x + 22, 202, 22, 18);
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 104px "Noto Sans CJK SC", "Arial Black", sans-serif';
    ctx.fillText(text, 512, 96);
    ctx.font = '700 40px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(sub, 512, 172);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function buildArch(scene, d, text, sub, bg1, bg2) {
    const group = new THREE.Group();
    const cx = SB.centerX(d);
    const z = -d;
    const halfSpan = 11.5;
    const poleH = 6.0;
    const poleGeo = new THREE.CylinderGeometry(0.22, 0.28, poleH, 10);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x16324f, roughness: 0.5 });
    for (const side of [-1, 1]) {
      const pu = side * halfSpan;
      const py = SB.heightAt(d, pu);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(cx + pu, py + poleH / 2, z);
      pole.castShadow = true;
      group.add(pole);
    }
    const bannerW = halfSpan * 2 + 1.2;
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(bannerW, 2.5),
      new THREE.MeshStandardMaterial({
        map: bannerTexture(text, sub, bg1, bg2),
        side: THREE.DoubleSide, roughness: 0.65
      })
    );
    const by = SB.heightAt(d, 0) + poleH - 1.1;
    banner.position.set(cx, by, z);
    banner.castShadow = true;
    group.add(banner);
    scene.add(group);
    return group;
  }

  /* ---------------- 树林 / 岩石 / 雪堆 / 边界杆（InstancedMesh） ---------------- */
  function buildScenery(scene) {
    const rng = SB.makeRng(20240601);
    const colliders = [];   // {x,z,r,type}

    // ===== 收集树木位置 =====
    const trees = [];
    // 两侧林带（密集）
    for (let d = -70; d <= C.COURSE_LENGTH + 130; d += 6.2) {
      for (const side of [-1, 1]) {
        const n = 1 + Math.floor(rng() * 2.6);
        for (let k = 0; k < n; k++) {
          const u = side * (C.TRACK_HALF_WIDTH + 2.2 + rng() * 26 + (rng() < 0.3 ? rng() * 30 : 0));
          trees.push({ d: d + (rng() - 0.5) * 5, u, s: 0.85 + rng() * 0.8, r: rng() });
        }
      }
    }
    // 雪道内障碍树（少量，保证可绕行）
    const hazardDs = [];
    for (let d = 120; d < C.COURSE_LENGTH - 70; d += 34 + rng() * 22) {
      hazardDs.push(d);
    }
    for (const d0 of hazardDs) {
      const d = d0 + (rng() - 0.5) * 8;
      // 避开旗门线附近，防止堵门
      let nearGate = false;
      for (const g of SB._gateData || []) {
        if (Math.abs(d - g.d) < 7) { nearGate = true; break; }
      }
      if (nearGate) continue;
      const count = rng() < 0.35 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const u = (rng() * 2 - 1) * 9.2;
        trees.push({ d, u, s: 0.8 + rng() * 0.55, r: rng(), hazard: true });
        colliders.push({
          x: SB.centerX(d) + u, z: -d,
          r: 0.85 * (0.8 + 0.55), type: 'tree'
        });
      }
    }

    // ===== 树干 InstancedMesh =====
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1.7, 6);
    trunkGeo.translate(0, 0.85, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6e4b2e, roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    trunks.castShadow = true; trunks.receiveShadow = true;

    // ===== 三层树冠 =====
    const coneDefs = [
      { r: 1.55, h: 2.7, y: 1.5, color: 0x236b41 },
      { r: 1.2, h: 2.2, y: 2.55, color: 0x2c8050 },
      { r: 0.82, h: 1.7, y: 3.5, color: 0x1c5a37 }
    ];
    const cones = coneDefs.map(def => {
      const g = new THREE.ConeGeometry(def.r, def.h, 8);
      g.translate(0, def.h / 2, 0);
      const m = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.95, flatShading: true });
      const im = new THREE.InstancedMesh(g, m, trees.length);
      im.castShadow = true; im.receiveShadow = true;
      return im;
    });

    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();

    trees.forEach((t, i) => {
      const x = SB.centerX(t.d) + t.u;
      const z = -t.d;
      const y = SB.heightAt(t.d, t.u);
      euler.set(0, t.r * TAU, 0);
      q.setFromEuler(euler);
      pos.set(x, y, z);
      scl.set(t.s, t.s, t.s);
      m4.compose(pos, q, scl);
      trunks.setMatrixAt(i, m4);
      cones.forEach((im, li) => {
        // 每层相对位置随缩放：用矩阵平移叠加
        const def = coneDefs[li];
        const p2 = new THREE.Vector3(x, y + def.y * t.s, z);
        m4.compose(p2, q, scl);
        im.setMatrixAt(i, m4);
        const shade = 0.85 + t.r * 0.3;
        col.setHex(def.color).multiplyScalar(shade);
        im.setColorAt(i, col);
      });
    });
    trunks.instanceMatrix.needsUpdate = true;
    cones.forEach(im => {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
    scene.add(trunks, ...cones);

    // ===== 岩石 =====
    const rocks = [];
    for (let i = 0; i < 34; i++) {
      const d = 90 + rng() * (C.COURSE_LENGTH - 160);
      const inTrack = rng() < 0.55;
      const u = inTrack ? (rng() * 2 - 1) * 10 : (rng() < 0.5 ? -1 : 1) * (C.TRACK_HALF_WIDTH + 1.5 + rng() * 14);
      rocks.push({ d, u, s: 0.55 + rng() * 1.15, rot: rng() * TAU });
    }
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8b98a5, roughness: 0.95, flatShading: true });
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    rockMesh.castShadow = true; rockMesh.receiveShadow = true;
    rocks.forEach((rk, i) => {
      const x = SB.centerX(rk.d) + rk.u;
      const z = -rk.d;
      const y = SB.heightAt(rk.d, rk.u);
      euler.set(rng() * 0.4, rk.rot, rng() * 0.4);
      q.setFromEuler(euler);
      pos.set(x, y + rk.s * 0.35, z);
      scl.set(rk.s * (0.9 + rng() * 0.5), rk.s * 0.75, rk.s * (0.9 + rng() * 0.5));
      m4.compose(pos, q, scl);
      rockMesh.setMatrixAt(i, m4);
      if (Math.abs(rk.u) < C.TRACK_HALF_WIDTH + 1) {
        colliders.push({ x, z, r: rk.s * 0.95, type: 'rock' });
      }
    });
    rockMesh.instanceMatrix.needsUpdate = true;
    scene.add(rockMesh);

    // ===== 雪堆（装饰，可压过） =====
    const mounds = [];
    for (let i = 0; i < 46; i++) {
      const d = 40 + rng() * (C.COURSE_LENGTH - 80);
      const u = (rng() * 2 - 1) * (C.TRACK_HALF_WIDTH - 1.2);
      mounds.push({ d, u, sx: 1.8 + rng() * 2.6, sy: 0.45 + rng() * 0.5, sz: 1.8 + rng() * 2.6 });
    }
    const moundGeo = new THREE.SphereGeometry(1, 12, 8);
    const moundMat = new THREE.MeshStandardMaterial({ color: 0xf4f9fd, roughness: 0.95 });
    const moundMesh = new THREE.InstancedMesh(moundGeo, moundMat, mounds.length);
    moundMesh.receiveShadow = true;
    mounds.forEach((m, i) => {
      const x = SB.centerX(m.d) + m.u;
      const z = -m.d;
      const y = SB.heightAt(m.d, m.u);
      pos.set(x, y - m.sy * 0.35, z);
      q.identity();
      scl.set(m.sx, m.sy, m.sz);
      m4.compose(pos, q, scl);
      moundMesh.setMatrixAt(i, m4);
    });
    moundMesh.instanceMatrix.needsUpdate = true;
    scene.add(moundMesh);

    // ===== 边界橙色安全杆 + 小旗 =====
    const poleCount = Math.floor((C.COURSE_LENGTH + 120) / 22) * 2;
    const edgePoleGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.5, 6);
    edgePoleGeo.translate(0, 0.75, 0);
    const edgePoleMat = new THREE.MeshStandardMaterial({ color: 0xff7a18, roughness: 0.6 });
    const edgePoles = new THREE.InstancedMesh(edgePoleGeo, edgePoleMat, poleCount);
    edgePoles.castShadow = true;
    const edgeFlagGeo = new THREE.PlaneGeometry(0.55, 0.34);
    const edgeFlagMat = new THREE.MeshStandardMaterial({ color: 0xff8a2b, side: THREE.DoubleSide, roughness: 0.7 });
    const edgeFlags = new THREE.InstancedMesh(edgeFlagGeo, edgeFlagMat, poleCount);
    let ei = 0;
    for (let d = -20; d <= C.COURSE_LENGTH + 60; d += 22) {
      for (const side of [-1, 1]) {
        const u = side * (C.TRACK_HALF_WIDTH + 0.7);
        const x = SB.centerX(d) + u;
        const z = -d;
        const y = SB.heightAt(d, u);
        m4.makeTranslation(x, y, z);
        edgePoles.setMatrixAt(ei, m4);
        const fpos = new THREE.Vector3(x + side * 0.28, y + 1.22, z);
        m4.compose(fpos, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)), new THREE.Vector3(1, 1, 1));
        edgeFlags.setMatrixAt(ei, m4);
        ei++;
      }
    }
    edgePoles.count = ei; edgeFlags.count = ei;
    edgePoles.instanceMatrix.needsUpdate = true;
    edgeFlags.instanceMatrix.needsUpdate = true;
    scene.add(edgePoles, edgeFlags);

    return { colliders, treeCount: trees.length, rockCount: rocks.length };
  }

  /* ---------------- 世界总装 ---------------- */
  SB.World = {
    gates: [],
    colliders: [],
    init(scene, renderer) {
      buildSky(scene);
      buildMountains(scene, SB.makeRng(5511));
      buildClouds(scene, SB.makeRng(8899));
      buildTerrain(scene, renderer);
      // 先造门数据，障碍布置需要避让旗门
      this.gates = buildGates(scene);
      SB._gateData = this.gates;
      buildArch(scene, C.START_ARCH_D, '起点', 'START', '#1d6fb8', '#19c3d6');
      buildArch(scene, C.FINISH_ARCH_D, '终点', 'FINISH', '#e0431f', '#ff9a1f');
      const sc = buildScenery(scene);
      this.colliders = sc.colliders;
      return { gates: this.gates, colliders: this.colliders };
    },
    // 切换门旗外观：normal / passed / missed
    setGateVisual(g, status) {
      const css = status === 'passed' ? '#12b886' : status === 'missed' ? '#8a94a3' : null;
      for (const key of ['flagL', 'flagR']) {
        const f = g[key];
        if (!f) continue;
        if (status === 'normal') {
          f.material.map = f.userData.normalTex;
          f.material.emissive.setHex(f.userData.normalEmissive);
          f.material.emissiveIntensity = 0.12;
        } else {
          f.material.map = gateNumberTexture(g.index + 1, css);
          f.material.emissive.setHex(status === 'passed' ? 0x0a5c3a : 0x3a414b);
          f.material.emissiveIntensity = 0.22;
        }
        f.material.needsUpdate = true;
      }
    },
    resetGates() {
      for (const g of this.gates) {
        g.passed = false; g.missed = false;
        this.setGateVisual(g, 'normal');
      }
    }
  };
})();
