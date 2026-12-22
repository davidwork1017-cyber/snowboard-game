(() => {
  'use strict';

  // 全部关键手感参数集中在这里，单位为米、秒、千克之外的街机化标量。
  const CONFIG = {
    COURSE_LENGTH: 1500,       // 雪道地形总长度
    FINISH_Z: 1420,            // 终点线位置
    HALF_WIDTH: 20,            // 压雪雪道半宽
    TERRAIN_HALF_WIDTH: 85,    // 网格地形半宽
    BASE_SLOPE: 0.135,         // 平均下坡梯度，约 7.7 度
    GRAVITY: 18,               // 沿坡重力加速度
    ROLL_RESISTANCE: 1.25,     // 雪面滚阻
    MAX_SPEED: 29,             // 普通最高速度，约 104 km/h
    TUCK_MAX_SPEED: 36,        // 蹲伏最高速度，约 130 km/h
    TUCK_ACCEL_BONUS: 2.4,     // 蹲伏时额外加速
    BRAKE_DECEL: 15,           // 刹车减速度
    START_SPEED: 8,            // 出发初速度
    STEER_RATE: 1.65,          // 最大转向角速度
    GRIP: 6.2,                 // 实际速度方向跟随板头的速度
    DEEP_SNOW_DRAG: 8.5,       // 越出雪道后的额外阻力
    JUMP_SPEED: 9.6,            // 起跳初速度
    AIR_GRAVITY: 18,           // 空中重力
    SPIN_RATE: 7.0,            // 空中转体角速度
    LANDING_TOLERANCE: 50,     // 板与前进方向的允许夹角，180 度按反脚落地处理
    CRASH_TIME: 2.15,          // 摔倒后自动起身时间
    QUICK_RECOVER_TIME: 0.55,  // 摔倒多久后可以按空格快速起身
    PLAYER_RADIUS: 0.62,       // 玩家碰撞半径
    TREE_RADIUS: 0.55,         // 树干碰撞半径基准
    ROCK_RADIUS: 1.0,          // 岩石碰撞半径基准
    GATE_COUNT: 14,
    FIRST_GATE_Z: 85,
    GATE_SPACING: 94,
    GATE_HALF_WIDTH: 4.4,      // 门杆到中心的距离
    GATE_SCORE: 100,
    TRICK_SCORE_UNIT: 150,
    FALL_PENALTY: 150,
    FIXED_STEP: 1 / 120,
    STORAGE_KEY: 'alpine-rush-best-v2'
  };

  const params = new URLSearchParams(window.location.search);
  const IS_DEMO = params.get('demo') === '1';
  const IS_FAST = params.get('fast') === '1';
  const DEBUG_FINISH = params.get('finish') === '1';
  const DEBUG_CRASH = params.get('crash') === '1';

  if (!window.THREE) {
    document.getElementById('fatal-error').hidden = false;
    return;
  }

  const THREE = window.THREE;
  const $ = (id) => document.getElementById(id);
  const clamp = THREE.MathUtils.clamp;
  const lerp = THREE.MathUtils.lerp;
  const degToRad = THREE.MathUtils.degToRad;
  const TAU = Math.PI * 2;

  // 固定种子只用于场景生成，保证每次开局树木、岩石和旗门完全一致。
  function mulberry32(seed) {
    return function random() {
      let t = seed += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const worldRandom = mulberry32(20261222);

  function centerX(z) {
    return Math.sin(z * 0.0062) * 9.5 + Math.sin(z * 0.0165 + 0.7) * 2.8;
  }

  // 地形网格、树木、物理贴地都调用这同一个函数，避免视觉和碰撞高度不一致。
  function heightAt(x, z) {
    const d = x - centerX(z);
    const bank = Math.min(Math.abs(d), 28);
    return -CONFIG.BASE_SLOPE * z
      + Math.sin(z * 0.009 + 0.35) * 2.15
      + Math.sin(z * 0.024 + 1.3) * 0.62
      + Math.sin(x * 0.075 + z * 0.017) * 0.32
      + bank * bank * 0.0018;
  }

  function forwardSlopeAt(x, z, heading) {
    const e = 0.6;
    const dx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
    const dz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
    return dx * Math.sin(heading) + dz * Math.cos(heading);
  }

  function angleDifference(a, b) {
    return Math.atan2(Math.sin(a - b), Math.cos(a - b));
  }

  function formatTime(seconds) {
    const tenths = Math.floor(seconds * 10);
    const minutes = Math.floor(tenths / 600);
    const secs = Math.floor((tenths % 600) / 10);
    const tenth = tenths % 10;
    return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenth}`;
  }

  function formatScore(value) {
    return Math.max(0, Math.round(value)).toLocaleString('zh-CN');
  }

  // ---------------------------------------------------------------------------
  // 渲染器、场景、天空和灯光
  // ---------------------------------------------------------------------------

  const canvas = $('game-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd6e7ef, 80, 500);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 950);
  camera.position.set(7, 6, -11);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(760, 32, 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x4d91bd) },
        bottomColor: { value: new THREE.Color(0xeaf4f7) }
      },
      vertexShader: `
        varying float vHeight;
        void main() {
          vHeight = normalize(position).y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying float vHeight;
        void main() {
          float h = smoothstep(-0.12, 0.72, vHeight);
          vec3 color = mix(bottomColor, topColor, h);
          gl_FragColor = vec4(color, 1.0);
        }
      `
    })
  );
  sky.frustumCulled = false;
  scene.add(sky);

  const hemisphere = new THREE.HemisphereLight(0xdff3ff, 0x65727a, 1.75);
  scene.add(hemisphere);

  const sun = new THREE.DirectionalLight(0xfff4df, 2.65);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -40;
  sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 170;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  // ---------------------------------------------------------------------------
  // 程序化雪道与远山
  // ---------------------------------------------------------------------------

  function makeSnowTexture() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const image = ctx.createImageData(size, size);
    const rng = mulberry32(9137);
    for (let i = 0; i < image.data.length; i += 4) {
      const v = 239 + Math.floor(rng() * 16);
      image.data[i] = v;
      image.data[i + 1] = Math.min(255, v + 2);
      image.data[i + 2] = Math.min(255, v + 4);
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    ctx.strokeStyle = 'rgba(164, 190, 202, 0.10)';
    ctx.lineWidth = 1;
    for (let x = 0; x < size; x += 9) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, size);
      ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(c);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }

  const snowTexture = makeSnowTexture();
  const terrainGeometry = new THREE.BufferGeometry();
  const xSegments = 100;
  const zSegments = 440;
  const zMin = -70;
  const zMax = CONFIG.COURSE_LENGTH + 80;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const snowColor = new THREE.Color();

  for (let iz = 0; iz <= zSegments; iz++) {
    const z = lerp(zMin, zMax, iz / zSegments);
    for (let ix = 0; ix <= xSegments; ix++) {
      const x = lerp(-CONFIG.TERRAIN_HALF_WIDTH, CONFIG.TERRAIN_HALF_WIDTH, ix / xSegments);
      const y = heightAt(x, z);
      positions.push(x, y, z);
      uvs.push(x / 5.5, z / 5.5);
      const d = Math.abs(x - centerX(z));
      const groomed = d < CONFIG.HALF_WIDTH ? 1 : 0.94;
      const ripple = Math.sin(z * 0.11 + x * 0.23) * 0.008;
      snowColor.setRGB(groomed + ripple, groomed + ripple + 0.008, groomed + ripple + 0.014);
      colors.push(snowColor.r, snowColor.g, snowColor.b);
    }
  }
  for (let iz = 0; iz < zSegments; iz++) {
    for (let ix = 0; ix < xSegments; ix++) {
      const a = iz * (xSegments + 1) + ix;
      const b = a + 1;
      const c = a + xSegments + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  terrainGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrainGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeometry.setIndex(indices);
  terrainGeometry.computeVertexNormals();

  const terrain = new THREE.Mesh(
    terrainGeometry,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: snowTexture,
      bumpMap: snowTexture,
      bumpScale: 0.028,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0
    })
  );
  terrain.receiveShadow = true;
  scene.add(terrain);

  function createMountains() {
    const mountainGeometry = new THREE.ConeGeometry(1, 1, 6);
    const rockMaterial = new THREE.MeshStandardMaterial({ color: 0x8198a7, roughness: 1, flatShading: true });
    const capMaterial = new THREE.MeshStandardMaterial({ color: 0xe8f0f3, roughness: 1, flatShading: true });
    const rng = mulberry32(7721);
    for (let i = 0; i < 34; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -180 + rng() * 1830;
      const x = centerX(z) + side * (118 + rng() * 230);
      const radius = 34 + rng() * 52;
      const height = 68 + rng() * 112;
      const base = heightAt(centerX(z), z) - 16;
      const mountain = new THREE.Mesh(mountainGeometry, rockMaterial);
      mountain.scale.set(radius, height, radius);
      mountain.position.set(x, base + height / 2, z);
      mountain.rotation.y = rng() * TAU;
      scene.add(mountain);

      const cap = new THREE.Mesh(mountainGeometry, capMaterial);
      cap.scale.set(radius * 0.39, height * 0.39, radius * 0.39);
      cap.position.set(x, base + height * 0.805, z);
      cap.rotation.y = mountain.rotation.y;
      scene.add(cap);
    }
  }
  createMountains();

  // ---------------------------------------------------------------------------
  // 树林、雪堆、边界旗、岩石与碰撞体
  // ---------------------------------------------------------------------------

  const collidables = [];
  const dummy = new THREE.Object3D();

  function createForest() {
    const treeData = [];
    const rng = mulberry32(44019);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 220; i++) {
        const z = 24 + rng() * 1450;
        const d = CONFIG.HALF_WIDTH + 4.2 + Math.pow(rng(), 1.55) * 47;
        treeData.push({
          x: centerX(z) + side * d,
          z,
          scale: 0.72 + rng() * 0.95,
          rotation: rng() * TAU,
          tint: rng()
        });
      }
    }
    // 少量内侧树作为高风险障碍，仍与旗门保持距离。
    for (let i = 0; i < 22; i++) {
      const z = 120 + rng() * 1240;
      const gateNear = Math.abs(((z - CONFIG.FIRST_GATE_Z) % CONFIG.GATE_SPACING)) < 10;
      if (gateNear) continue;
      const side = i % 2 === 0 ? -1 : 1;
      treeData.push({
        x: centerX(z) + side * (16.2 + rng() * 2.8),
        z,
        scale: 0.68 + rng() * 0.45,
        rotation: rng() * TAU,
        tint: rng()
      });
    }

    const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.25, 1, 6);
    const leafGeometry = new THREE.ConeGeometry(1, 1, 7);
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x59463b, roughness: 1 });
    const leafMaterial = new THREE.MeshStandardMaterial({ color: 0x1f5960, roughness: 0.95, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, treeData.length);
    const layers = [
      new THREE.InstancedMesh(leafGeometry, leafMaterial, treeData.length),
      new THREE.InstancedMesh(leafGeometry, leafMaterial, treeData.length),
      new THREE.InstancedMesh(leafGeometry, leafMaterial, treeData.length)
    ];
    const color = new THREE.Color();

    treeData.forEach((tree, i) => {
      const ground = heightAt(tree.x, tree.z);
      const s = tree.scale;
      dummy.position.set(tree.x, ground + 0.85 * s, tree.z);
      dummy.rotation.set(0, tree.rotation, 0);
      dummy.scale.set(s, 1.7 * s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      const layerData = [
        { y: 2.55, radius: 1.72, height: 3.25 },
        { y: 3.65, radius: 1.35, height: 2.75 },
        { y: 4.62, radius: 0.94, height: 2.25 }
      ];
      layerData.forEach((layer, layerIndex) => {
        dummy.position.set(tree.x, ground + layer.y * s, tree.z);
        dummy.rotation.set(0, tree.rotation + layerIndex * 0.3, 0);
        dummy.scale.set(layer.radius * s, layer.height * s, layer.radius * s);
        dummy.updateMatrix();
        layers[layerIndex].setMatrixAt(i, dummy.matrix);
        color.setHSL(0.49 + tree.tint * 0.025, 0.31, 0.23 + tree.tint * 0.075 + layerIndex * 0.018);
        layers[layerIndex].setColorAt(i, color);
      });

      collidables.push({
        type: 'tree', x: tree.x, z: tree.z,
        radius: CONFIG.TREE_RADIUS * s,
        message: '撞上松树'
      });
    });

    trunks.castShadow = true;
    trunks.receiveShadow = true;
    scene.add(trunks);
    layers.forEach((mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }
  createForest();

  function createSnowBanksAndBoundaryFlags() {
    const countPerSide = 122;
    const moundGeometry = new THREE.SphereGeometry(1, 10, 6);
    const moundMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f9fb, roughness: 1 });
    const mounds = new THREE.InstancedMesh(moundGeometry, moundMaterial, countPerSide * 2);
    const poleGeometry = new THREE.CylinderGeometry(0.025, 0.035, 1.45, 5);
    const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x344f5d, roughness: 0.8 });
    const poles = new THREE.InstancedMesh(poleGeometry, poleMaterial, countPerSide * 2);
    const flagGeometry = new THREE.PlaneGeometry(0.48, 0.3);
    const flagMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.8 });
    const flags = new THREE.InstancedMesh(flagGeometry, flagMaterial, countPerSide * 2);
    const rng = mulberry32(8128);
    const color = new THREE.Color();
    let index = 0;

    for (const side of [-1, 1]) {
      for (let i = 0; i < countPerSide; i++) {
        const z = -8 + i * 12.6;
        const d = CONFIG.HALF_WIDTH + 1.45 + rng() * 0.8;
        const x = centerX(z) + side * d;
        const ground = heightAt(x, z);
        dummy.position.set(x, ground + 0.05, z);
        dummy.rotation.set(0, rng() * 0.4, 0);
        dummy.scale.set(1.15 + rng() * 0.7, 0.34 + rng() * 0.18, 1.8 + rng() * 1.1);
        dummy.updateMatrix();
        mounds.setMatrixAt(index, dummy.matrix);

        const flagX = centerX(z + 4) + side * (CONFIG.HALF_WIDTH + 0.35);
        const flagGround = heightAt(flagX, z + 4);
        dummy.position.set(flagX, flagGround + 0.72, z + 4);
        dummy.rotation.set(0, side * 0.12, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poles.setMatrixAt(index, dummy.matrix);

        dummy.position.set(flagX + side * 0.23, flagGround + 1.17, z + 4);
        dummy.rotation.set(0, side * 0.12, side * 0.05);
        dummy.updateMatrix();
        flags.setMatrixAt(index, dummy.matrix);
        color.set(side < 0 ? 0xe94e38 : 0x287fc4);
        flags.setColorAt(index, color);
        index++;
      }
    }
    mounds.receiveShadow = true;
    mounds.castShadow = true;
    poles.castShadow = true;
    scene.add(mounds, poles, flags);
    if (flags.instanceColor) flags.instanceColor.needsUpdate = true;
  }
  createSnowBanksAndBoundaryFlags();

  function nearGate(z, x, extra = 0) {
    for (let i = 0; i < CONFIG.GATE_COUNT; i++) {
      const gz = CONFIG.FIRST_GATE_Z + i * CONFIG.GATE_SPACING;
      if (Math.abs(z - gz) < 8 + extra) {
        const gx = centerX(gz) + Math.sin(i * 1.73) * 6.2 + Math.cos(i * 0.71) * 1.8;
        if (Math.abs(x - gx) < CONFIG.GATE_HALF_WIDTH + 2.8 + extra) return true;
      }
    }
    return false;
  }

  function createRocks() {
    const geometry = new THREE.DodecahedronGeometry(1, 0);
    const material = new THREE.MeshStandardMaterial({ color: 0x697780, roughness: 1, flatShading: true });
    const capMaterial = new THREE.MeshStandardMaterial({ color: 0xe9f1f4, roughness: 1, flatShading: true });
    const rng = mulberry32(99017);
    let made = 0;
    let attempts = 0;
    while (made < 36 && attempts < 300) {
      attempts++;
      const z = 70 + rng() * 1300;
      const side = rng() < 0.5 ? -1 : 1;
      const x = centerX(z) + side * (7.5 + rng() * 11.2);
      if (nearGate(z, x, 1.5)) continue;
      const size = 0.55 + rng() * 0.85;
      const ground = heightAt(x, z);
      const rock = new THREE.Mesh(geometry, material);
      rock.scale.set(size * (1 + rng() * 0.45), size * 0.72, size * (0.85 + rng() * 0.4));
      rock.rotation.set(rng() * 0.4, rng() * TAU, rng() * 0.25);
      rock.position.set(x, ground + size * 0.35, z);
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);

      const cap = new THREE.Mesh(geometry, capMaterial);
      cap.scale.set(rock.scale.x * 0.72, rock.scale.y * 0.3, rock.scale.z * 0.72);
      cap.position.set(x, ground + size * 0.82, z);
      cap.rotation.copy(rock.rotation);
      cap.castShadow = true;
      scene.add(cap);

      collidables.push({ type: 'rock', x, z, radius: CONFIG.ROCK_RADIUS * size, message: '撞上岩石' });
      made++;
    }
  }
  createRocks();

  // ---------------------------------------------------------------------------
  // 旗门、起点门、终点门
  // ---------------------------------------------------------------------------

  const gates = [];

  function makePole(x, z, color) {
    const ground = heightAt(x, z);
    const group = new THREE.Group();
    group.position.set(x, ground, z);
    const poleGeometry = new THREE.CylinderGeometry(0.045, 0.055, 3.25, 7);
    const poleMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
    const pole = new THREE.Mesh(poleGeometry, poleMaterial);
    pole.position.y = 1.625;
    pole.castShadow = true;
    group.add(pole);

    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.02, 0.64),
      new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.85 })
    );
    flag.position.set(color === 0xe54835 ? 0.48 : -0.48, 2.45, 0.03);
    flag.castShadow = true;
    group.add(flag);
    scene.add(group);
  }

  function createGates() {
    for (let i = 0; i < CONFIG.GATE_COUNT; i++) {
      const z = CONFIG.FIRST_GATE_Z + i * CONFIG.GATE_SPACING;
      const x = centerX(z) + Math.sin(i * 1.73) * 6.2 + Math.cos(i * 0.71) * 1.8;
      makePole(x - CONFIG.GATE_HALF_WIDTH, z, 0xe54835);
      makePole(x + CONFIG.GATE_HALF_WIDTH, z, 0x287fc4);
      gates.push({ index: i, x, z, state: 'pending' });
    }
  }
  createGates();

  function makeBannerTexture(title, subtitle, background) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    for (let x = -100; x < 1100; x += 90) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 45, 0);
      ctx.lineTo(x - 55, 256);
      ctx.lineTo(x - 100, 256);
      ctx.closePath();
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 104px "Noto Sans CJK SC", sans-serif';
    ctx.fillText(title, 512, 108);
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.font = '600 28px system-ui, sans-serif';
    ctx.letterSpacing = '8px';
    ctx.fillText(subtitle, 512, 195);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }

  function createArch(z, title, subtitle, color) {
    const x = centerX(z);
    const ground = heightAt(x, z);
    const group = new THREE.Group();
    group.position.set(x, ground, z);
    const opening = 25;
    const height = 7.4;
    const beamMaterial = new THREE.MeshStandardMaterial({ color: 0x173d50, roughness: 0.7 });
    const accentMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
    const snowMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f8fa, roughness: 0.95 });

    for (const side of [-1, 1]) {
      const support = new THREE.Mesh(new THREE.BoxGeometry(1.1, height, 1.1), beamMaterial);
      support.position.set(side * opening / 2, height / 2, 0);
      support.castShadow = true;
      group.add(support);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 1.6), accentMaterial);
      pad.position.set(side * opening / 2, 0.55, 0);
      pad.castShadow = true;
      group.add(pad);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(opening + 1.2, 1.45, 1.15), beamMaterial);
    beam.position.y = height;
    beam.castShadow = true;
    group.add(beam);

    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(12.8, 2.35),
      new THREE.MeshBasicMaterial({ map: makeBannerTexture(title, subtitle, color), side: THREE.DoubleSide })
    );
    banner.position.set(0, height, 0.61);
    group.add(banner);

    // 背面也放一块，玩家从坡上接近时能直接看到起点或终点字样。
    const backBanner = banner.clone();
    backBanner.position.z = -0.61;
    backBanner.rotation.y = Math.PI;
    group.add(backBanner);

    const snowCap = new THREE.Mesh(new THREE.BoxGeometry(opening + 1.4, 0.18, 1.35), snowMaterial);
    snowCap.position.y = height + 0.8;
    group.add(snowCap);

    // 终点两侧的彩色小旗增强仪式感。
    if (title === '终点') {
      for (let i = -4; i <= 4; i++) {
        if (i === 0) continue;
        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.05), i % 2 === 0 ? accentMaterial : snowMaterial);
        flag.position.set(i * 1.25, height + 1.15, 0);
        group.add(flag);
      }
    }
    scene.add(group);
  }
  createArch(24, '起点', 'ALPINE RUSH · 1500 M', 0xe65338);
  createArch(CONFIG.FINISH_Z, '终点', 'FINISH LINE', 0xe65338);

  // 终点线使用棋盘格，紧贴雪道表面。
  function createFinishLine() {
    const z = CONFIG.FINISH_Z - 0.8;
    const cols = 16;
    const rows = 2;
    const width = CONFIG.HALF_WIDTH * 2;
    const geometry = new THREE.PlaneGeometry(width / cols, 1.15);
    const white = new THREE.MeshBasicMaterial({ color: 0xf7fbfc });
    const dark = new THREE.MeshBasicMaterial({ color: 0x193d50 });
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = centerX(z) - width / 2 + (col + 0.5) * width / cols;
        const mesh = new THREE.Mesh(geometry, (row + col) % 2 === 0 ? white : dark);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, heightAt(x, z + row * 1.15) + 0.035, z + row * 1.15);
        scene.add(mesh);
      }
    }
  }
  createFinishLine();

  // ---------------------------------------------------------------------------
  // 滑雪者：全部由基础几何体拼成，腿部和姿态会随操作更新
  // ---------------------------------------------------------------------------

  function createPlayer() {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const avatar = new THREE.Group();
    root.add(avatar);
    scene.add(root);

    const jacketMaterial = new THREE.MeshStandardMaterial({ color: 0xef5b3d, roughness: 0.72 });
    const jacketDark = new THREE.MeshStandardMaterial({ color: 0xc83d2c, roughness: 0.8 });
    const pantsMaterial = new THREE.MeshStandardMaterial({ color: 0x173b50, roughness: 0.82 });
    const helmetMaterial = new THREE.MeshStandardMaterial({ color: 0xffcf4a, roughness: 0.48 });
    const goggleMaterial = new THREE.MeshStandardMaterial({ color: 0x102c3c, roughness: 0.18, metalness: 0.25 });
    const skinMaterial = new THREE.MeshStandardMaterial({ color: 0xe7ad86, roughness: 0.8 });
    const boardMaterial = new THREE.MeshStandardMaterial({ color: 0x42c9dc, roughness: 0.42, metalness: 0.08 });
    const boardEdgeMaterial = new THREE.MeshStandardMaterial({ color: 0xe9fbff, roughness: 0.5 });

    const boardShape = new THREE.Shape();
    boardShape.moveTo(-0.105, -0.86);
    boardShape.quadraticCurveTo(-0.18, -0.73, -0.17, -0.54);
    boardShape.lineTo(-0.17, 0.57);
    boardShape.quadraticCurveTo(-0.17, 0.77, -0.09, 0.88);
    boardShape.quadraticCurveTo(0, 0.97, 0.09, 0.88);
    boardShape.quadraticCurveTo(0.17, 0.77, 0.17, 0.57);
    boardShape.lineTo(0.17, -0.54);
    boardShape.quadraticCurveTo(0.18, -0.73, 0.105, -0.86);
    boardShape.quadraticCurveTo(0, -0.94, -0.105, -0.86);
    const boardGeometry = new THREE.ExtrudeGeometry(boardShape, {
      depth: 0.055, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.018, bevelSegments: 2, steps: 1
    });
    const board = new THREE.Mesh(boardGeometry, boardMaterial);
    board.rotation.x = -Math.PI / 2;
    board.position.y = 0.075;
    board.castShadow = true;
    avatar.add(board);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.018, 1.25), boardEdgeMaterial);
    stripe.position.set(0, 0.15, 0);
    stripe.castShadow = true;
    avatar.add(stripe);

    const bootGeometry = new THREE.BoxGeometry(0.23, 0.22, 0.34);
    const bindingGeometry = new THREE.BoxGeometry(0.28, 0.08, 0.4);
    const boots = [];
    for (const side of [-1, 1]) {
      const binding = new THREE.Mesh(bindingGeometry, goggleMaterial);
      binding.position.set(0, 0.18, side * 0.34);
      binding.castShadow = true;
      avatar.add(binding);
      const boot = new THREE.Mesh(bootGeometry, pantsMaterial);
      boot.position.set(0, 0.29, side * 0.34);
      boot.castShadow = true;
      avatar.add(boot);
      boots.push(boot);
    }

    // 人物局部 +Z 是身体正面；整体转 90 度，形成侧向站立的单板站姿。
    const body = new THREE.Group();
    body.rotation.y = Math.PI / 2 - 0.22;
    avatar.add(body);

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.25, 0.3), pantsMaterial);
    pelvis.position.y = 0.91;
    pelvis.castShadow = true;
    body.add(pelvis);

    const upper = new THREE.Group();
    body.add(upper);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.245, 0.43, 5, 9), jacketMaterial);
    torso.position.y = 1.25;
    torso.scale.z = 0.78;
    torso.castShadow = true;
    upper.add(torso);

    const jacketHem = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.3), jacketDark);
    jacketHem.position.y = 1.01;
    jacketHem.castShadow = true;
    upper.add(jacketHem);

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.43, 0.16), pantsMaterial);
    backpack.position.set(0, 1.27, -0.23);
    backpack.rotation.x = -0.08;
    backpack.castShadow = true;
    upper.add(backpack);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.12, 8), skinMaterial);
    neck.position.y = 1.57;
    upper.add(neck);

    const head = new THREE.Group();
    head.position.y = 1.72;
    upper.add(head);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.225, 16, 12), helmetMaterial);
    helmet.scale.set(1, 1.06, 1.03);
    helmet.castShadow = true;
    head.add(helmet);
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.105, 0.075), goggleMaterial);
    goggles.position.set(0, 0.015, 0.197);
    head.add(goggles);
    const helmetStripe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.025, 0.35), jacketMaterial);
    helmetStripe.position.set(0, 0.218, -0.01);
    head.add(helmetStripe);

    const arms = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.29, 1.43, 0);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.42, 4, 7), jacketMaterial);
      sleeve.position.y = -0.25;
      sleeve.castShadow = true;
      arm.add(sleeve);
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.087, 8, 6), goggleMaterial);
      glove.position.y = -0.52;
      glove.castShadow = true;
      arm.add(glove);
      arm.rotation.z = side * 0.35;
      arm.rotation.x = -0.18;
      upper.add(arm);
      arms.push(arm);
    }

    const thighs = [];
    const shins = [];
    for (const side of [-1, 1]) {
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.095, 1, 8), pantsMaterial);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 1, 8), pantsMaterial);
      thigh.castShadow = shin.castShadow = true;
      body.add(thigh, shin);
      thighs.push(thigh);
      shins.push(shin);
    }

    function placeLimb(mesh, a, b) {
      const direction = new THREE.Vector3().subVectors(b, a);
      const length = Math.max(0.05, direction.length());
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.scale.set(1, length, 1);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    }

    function updatePose(crouch, air, steer, dt) {
      const smoothed = 1 - Math.exp(-dt * 12);
      upper.position.y = lerp(upper.position.y, -crouch * 0.24 - air * 0.06, smoothed);
      upper.position.z = lerp(upper.position.z, crouch * 0.12 + air * 0.05, smoothed);
      upper.rotation.x = lerp(upper.rotation.x, 0.06 + crouch * 0.22 + air * 0.12, smoothed);
      body.rotation.z = lerp(body.rotation.z, steer * 0.05, smoothed);
      avatar.rotation.z = lerp(avatar.rotation.z, -steer * 0.36 * (0.35 + Math.min(1, Math.abs(steer)) * 0.65), smoothed);
      arms[0].rotation.z = lerp(arms[0].rotation.z, -0.42 + steer * 0.36, smoothed);
      arms[1].rotation.z = lerp(arms[1].rotation.z, 0.42 + steer * 0.36, smoothed);
      arms[0].rotation.x = -0.2 - crouch * 0.35 - air * 0.35;
      arms[1].rotation.x = -0.2 - crouch * 0.35 - air * 0.35;

      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? -1 : 1;
        const hip = new THREE.Vector3(side * 0.17, 0.93 + upper.position.y, upper.position.z);
        const knee = new THREE.Vector3(side * 0.18, 0.62 - crouch * 0.07 + air * 0.08, 0.1 + crouch * 0.19 + air * 0.16);
        const ankle = new THREE.Vector3(side * 0.17, 0.3, 0);
        placeLimb(thighs[i], hip, knee);
        placeLimb(shins[i], knee, ankle);
        boots[i].position.y = 0.29 + air * 0.05;
      }
    }

    return { root, avatar, updatePose };
  }

  const playerModel = createPlayer();

  // ---------------------------------------------------------------------------
  // 雪粒粒子
  // ---------------------------------------------------------------------------

  function createSnowSpray() {
    const max = 520;
    const positions = new Float32Array(max * 3);
    const particles = [];
    for (let i = 0; i < max; i++) {
      positions[i * 3 + 1] = -10000;
      particles.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0 });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xffffff, size: 0.19, transparent: true, opacity: 0.72,
      depthWrite: false, sizeAttenuation: true
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);
    let cursor = 0;
    let emission = 0;

    function emit(x, y, z, vx, vy, vz, life) {
      const i = cursor++ % max;
      const p = particles[i];
      p.life = p.maxLife = life;
      p.vx = vx; p.vy = vy; p.vz = vz;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
    }

    return {
      update(dt, player, heading, speed, steer, grounded, jumpY) {
        if (grounded && speed > 7 && !player.crashed) {
          emission += dt * (speed * 0.8 + Math.abs(steer) * 34);
          const forwardX = Math.sin(heading);
          const forwardZ = Math.cos(heading);
          const rightX = Math.cos(heading);
          const rightZ = -Math.sin(heading);
          while (emission >= 1) {
            emission -= 1;
            const side = (Math.random() - 0.5) * 0.55;
            emit(
              player.x - forwardX * 0.55 + rightX * side,
              heightAt(player.x, player.z) + 0.18,
              player.z - forwardZ * 0.55 + rightZ * side,
              -forwardX * (1.5 + Math.random() * 2.5) + rightX * (steer * 2 + (Math.random() - 0.5)),
              0.8 + Math.random() * 2.1,
              -forwardZ * (1.5 + Math.random() * 2.5) + rightZ * (steer * 2 + (Math.random() - 0.5)),
              0.35 + Math.random() * 0.5
            );
          }
        }
        for (let i = 0; i < max; i++) {
          const p = particles[i];
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) {
            positions[i * 3 + 1] = -10000;
            continue;
          }
          p.vy -= 5.8 * dt;
          positions[i * 3] += p.vx * dt;
          positions[i * 3 + 1] += p.vy * dt;
          positions[i * 3 + 2] += p.vz * dt;
          const px = positions[i * 3];
          const py = positions[i * 3 + 1];
          const pz = positions[i * 3 + 2];
          if (py < heightAt(px, pz) + 0.04) {
            p.life = 0;
            positions[i * 3 + 1] = -10000;
          }
        }
        geometry.attributes.position.needsUpdate = true;
      },
      burst(x, z, amount = 24) {
        for (let i = 0; i < amount; i++) {
          const angle = Math.random() * TAU;
          const speed = 1.5 + Math.random() * 4;
          emit(x, heightAt(x, z) + 0.2, z, Math.cos(angle) * speed, 1 + Math.random() * 3.2, Math.sin(angle) * speed, 0.45 + Math.random() * 0.5);
        }
      }
    };
  }
  const snowSpray = createSnowSpray();

  // ---------------------------------------------------------------------------
  // WebAudio 合成音效，首次点击开始后才创建 AudioContext
  // ---------------------------------------------------------------------------

  class SoundManager {
    constructor() {
      this.context = null;
      this.windGain = null;
      this.windFilter = null;
      this.enabled = true;
    }
    init() {
      if (this.context) {
        if (this.context.state === 'suspended') this.context.resume().catch(() => {});
        return;
      }
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      try {
        this.context = new AudioContextClass();
        const length = this.context.sampleRate * 2;
        const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
        const data = buffer.getChannelData(0);
        let last = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          last = last * 0.94 + white * 0.06;
          data[i] = last * 3.2;
        }
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        this.windFilter = this.context.createBiquadFilter();
        this.windFilter.type = 'lowpass';
        this.windFilter.frequency.value = 500;
        this.windGain = this.context.createGain();
        this.windGain.gain.value = 0;
        source.connect(this.windFilter).connect(this.windGain).connect(this.context.destination);
        source.start();
      } catch (_) {
        this.context = null;
      }
    }
    update(speed, active) {
      if (!this.context || !this.windGain) return;
      const now = this.context.currentTime;
      const target = active && this.enabled ? 0.012 + Math.min(speed / 36, 1) * 0.055 : 0;
      this.windGain.gain.setTargetAtTime(target, now, 0.12);
      this.windFilter.frequency.setTargetAtTime(320 + speed * 22, now, 0.15);
    }
    tone(frequency, duration = 0.12, type = 'sine', volume = 0.07, endFrequency = null) {
      if (!this.context || !this.enabled) return;
      const now = this.context.currentTime;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now);
      if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(gain).connect(this.context.destination);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.02);
    }
    gate(combo) {
      this.tone(720 + Math.min(combo, 8) * 45, 0.1, 'sine', 0.065);
      window.setTimeout(() => this.tone(1060 + Math.min(combo, 8) * 45, 0.13, 'sine', 0.055), 65);
    }
    jump() { this.tone(240, 0.18, 'triangle', 0.045, 480); }
    land() { this.tone(130, 0.1, 'triangle', 0.045, 80); }
    crash() { this.tone(105, 0.32, 'sawtooth', 0.055, 48); }
    finish() {
      [523, 659, 784, 1046].forEach((note, i) => {
        window.setTimeout(() => this.tone(note, 0.25, 'triangle', 0.06), i * 120);
      });
    }
    toggle() {
      this.enabled = !this.enabled;
      $('sound-button').classList.toggle('muted', !this.enabled);
      $('sound-button').textContent = this.enabled ? '♪' : '×';
      if (!this.enabled && this.windGain) this.windGain.gain.setTargetAtTime(0, this.context.currentTime, 0.05);
    }
  }
  const sound = new SoundManager();

  // ---------------------------------------------------------------------------
  // 游戏状态、输入、计分和流程
  // ---------------------------------------------------------------------------

  const keys = Object.create(null);
  const justPressed = new Set();
  let mode = 'start'; // start / playing / paused / finished
  let elapsed = 0;
  let gateScore = 0;
  let trickScore = 0;
  let gatesPassed = 0;
  let combo = 0;
  let falls = 0;
  let maxSpeed = 0;
  let maxZ = 0;
  let cameraShake = 0;
  let warningTime = 0;
  let messageTime = 0;
  let startIdleTime = 0;
  let previousZ = 0;
  let best = loadBest();

  const player = {
    x: 0, z: 0, vx: 0, vz: 0,
    heading: 0, speed: 0,
    airborne: false, jumpY: 0, jumpVelocity: 0,
    airTime: 0, spin: 0, boardYaw: 0,
    crashed: false, crashTimer: 0, crashSide: 1,
    crouch: 0, steerVisual: 0
  };

  function loadBest() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CONFIG.STORAGE_KEY) || 'null');
      if (parsed && Number.isFinite(parsed.score)) return parsed;
    } catch (_) {
      // file:// 或隐私模式下 localStorage 可能不可用，不影响游戏本身。
    }
    return { score: 0, time: 0, gates: 0 };
  }

  function saveBest(value) {
    try {
      localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(value));
    } catch (_) {
      // 存储失败时只保留本轮内存中的最佳成绩。
    }
  }

  function totalScore() {
    return Math.max(0, Math.floor(maxZ * 2) + gateScore + trickScore - falls * CONFIG.FALL_PENALTY);
  }

  function resetRun(startImmediately = false) {
    elapsed = 0;
    gateScore = 0;
    demoNextJumpZ = 105;
    trickScore = 0;
    gatesPassed = 0;
    combo = 0;
    falls = 0;
    maxSpeed = 0;
    maxZ = 0;
    cameraShake = 0;
    warningTime = 0;
    messageTime = 0;
    previousZ = 0;
    player.x = centerX(0);
    player.z = 0;
    player.vx = player.vz = 0;
    player.heading = 0;
    player.speed = startImmediately ? CONFIG.START_SPEED : 0;
    player.airborne = false;
    player.jumpY = 0;
    player.jumpVelocity = 0;
    player.airTime = 0;
    player.spin = 0;
    player.boardYaw = 0;
    player.crashed = false;
    player.crashTimer = 0;
    player.crouch = 0;
    player.steerVisual = 0;
    gates.forEach((gate) => { gate.state = 'pending'; });
    $('trick-feed').replaceChildren();
    $('warning').classList.remove('show');
    $('center-message').classList.remove('show', 'crash');
    playerModel.avatar.rotation.set(0, 0, 0);
    updatePlayerTransform(0);
    updateHUD(true);
  }

  function setScreen(screen) {
    mode = screen;
    document.body.dataset.screen = screen;
    $('start-screen').hidden = screen !== 'start';
    $('pause-screen').hidden = screen !== 'paused';
    $('finish-screen').hidden = screen !== 'finished';
  }

  function beginRun() {
    sound.init();
    resetRun(true);
    setScreen('playing');
    showCenterMessage('出发！', '穿过前方旗门', 1.35);
    if (IS_DEMO) {
      // 自动演示不需要覆盖层，开始后直接由自动驾驶接管。
      $('start-screen').hidden = true;
      if (DEBUG_CRASH) window.setTimeout(() => crashPlayer('撞上松树'), 2600);
      if (DEBUG_FINISH) window.setTimeout(finishRun, 2600);
    }
  }

  function togglePause(forceResume = false) {
    if (mode === 'playing' && !forceResume) {
      setScreen('paused');
      sound.update(0, false);
    } else if (mode === 'paused') {
      sound.init();
      setScreen('playing');
    }
  }

  function restartRun() {
    sound.init();
    resetRun(true);
    setScreen('playing');
    showCenterMessage('重新出发', '', 1.0);
  }

  function showWarning(text, duration = 1.6) {
    const element = $('warning');
    element.textContent = text;
    element.classList.add('show');
    warningTime = Math.max(warningTime, duration);
  }

  function showCenterMessage(title, subtitle, duration = 1.4, crash = false) {
    const element = $('center-message');
    element.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = title;
    const span = document.createElement('span');
    span.textContent = subtitle;
    element.append(strong, span);
    element.classList.toggle('crash', crash);
    element.classList.add('show');
    messageTime = duration;
  }

  function showTrick(title, subtitle, isGate = false) {
    const feed = $('trick-feed');
    const item = document.createElement('div');
    item.className = `trick-item${isGate ? ' gate' : ''}`;
    const strong = document.createElement('strong');
    strong.textContent = title;
    const span = document.createElement('span');
    span.textContent = subtitle;
    item.append(strong, span);
    feed.prepend(item);
    while (feed.children.length > 4) feed.lastElementChild.remove();
    window.setTimeout(() => {
      item.classList.add('fade');
      window.setTimeout(() => item.remove(), 450);
    }, 2300);
  }

  function crashPlayer(message = '失去平衡') {
    if (player.crashed || mode !== 'playing') return;
    player.crashed = true;
    player.crashTimer = CONFIG.CRASH_TIME;
    player.crashSide = player.steerVisual >= 0 ? 1 : -1;
    player.speed *= 0.34;
    player.vx *= 0.45;
    player.vz *= 0.45;
    player.airborne = false;
    player.jumpY = 0;
    player.jumpVelocity = 0;
    falls++;
    combo = 0;
    cameraShake = 0.8;
    snowSpray.burst(player.x, player.z, 34);
    sound.crash();
    showCenterMessage('摔倒！', `${message} · 按空格快速起身`, 1.8, true);
    showWarning(`摔倒 -${CONFIG.FALL_PENALTY} 分`, 1.8);
  }

  function recoverPlayer() {
    if (!player.crashed) return;
    player.crashed = false;
    player.crashTimer = 0;
    player.speed = Math.max(5, player.speed);
    player.heading = Math.atan2(player.vx, player.vz);
    player.boardYaw = player.heading;
    player.spin = 0;
    showCenterMessage('继续滑行', '', 0.85);
  }

  function passGate(gate) {
    gate.state = 'passed';
    gatesPassed++;
    combo++;
    const points = CONFIG.GATE_SCORE + Math.min(combo - 1, 8) * 25;
    gateScore += points;
    sound.gate(combo);
    showTrick(`旗门 ${String(gate.index + 1).padStart(2, '0')}`, `+${points} · 连击 ×${combo}`, true);
  }

  function missGate(gate) {
    gate.state = 'missed';
    combo = 0;
    showWarning(`漏过 ${gate.index + 1} 号门 · 连击中断`, 1.8);
  }

  function landPlayer(travelAngle) {
    const degrees = Math.round(Math.abs(player.spin) * 180 / Math.PI);
    const alignedDifference = Math.abs(Math.atan2(
      Math.sin(2 * (player.boardYaw - travelAngle)),
      Math.cos(2 * (player.boardYaw - travelAngle))
    ) / 2);
    const badLanding = alignedDifference > degToRad(CONFIG.LANDING_TOLERANCE);
    player.airborne = false;
    player.jumpY = 0;
    player.jumpVelocity = 0;
    player.airTime = 0;
    snowSpray.burst(player.x, player.z, 22);

    if (badLanding) {
      crashPlayer('落地角度过大');
      return;
    }

    sound.land();
    if (degrees >= 180) {
      const rotations = Math.max(1, Math.floor(degrees / 180));
      const award = rotations * CONFIG.TRICK_SCORE_UNIT;
      trickScore += award;
      const displayDegrees = rotations * 180;
      showTrick(`${displayDegrees}° 转体`, `落地稳！ +${award}`);
    }
    // 将视觉板头平滑带回滑行方向，180 度反脚落地不保留反向镜头。
    player.heading = travelAngle;
    player.boardYaw = travelAngle;
    player.spin = 0;
  }

  function finishRun() {
    if (mode === 'finished') return;
    maxZ = Math.max(maxZ, player.z);
    const previousBest = best.score;
    const score = totalScore();
    const isRecord = score > previousBest;
    const result = { score, time: elapsed, gates: gatesPassed };
    if (isRecord) {
      best = result;
      saveBest(best);
    }
    $('final-score').textContent = formatScore(score);
    $('final-time').textContent = formatTime(elapsed);
    $('final-speed').innerHTML = `${Math.round(maxSpeed * 3.6)} <small>km/h</small>`;
    $('final-gates').textContent = `${gatesPassed} / ${CONFIG.GATE_COUNT}`;
    $('final-tricks').textContent = formatScore(trickScore);
    $('final-falls').textContent = String(falls);
    $('final-best').textContent = formatScore(best.score);
    $('new-record').hidden = !isRecord;
    $('score-breakdown').textContent = `距离 ${formatScore(maxZ * 2)} + 旗门 ${formatScore(gateScore)} + 特技 ${formatScore(trickScore)} − 摔倒 ${falls * CONFIG.FALL_PENALTY}`;
    if (gatesPassed === CONFIG.GATE_COUNT) {
      $('finish-title').textContent = '完美旗门，全线贯通！';
      $('finish-subtitle').textContent = '每一个弯都恰到好处。';
    } else if (falls === 0) {
      $('finish-title').textContent = '干净利落，顺利完赛！';
      $('finish-subtitle').textContent = gatesPassed >= 10 ? '旗门路线相当漂亮。' : '下次试试穿过更多红蓝旗门。';
    } else {
      $('finish-title').textContent = '抵达终点，也是好样的！';
      $('finish-subtitle').textContent = '稳住落地，下一轮会更快。';
    }
    setScreen('finished');
    sound.finish();
    sound.update(0, false);
    updateBestLabels();
  }

  function updateBestLabels() {
    $('start-best').textContent = best.score > 0
      ? `最佳得分 ${formatScore(best.score)} · ${formatTime(best.time)}`
      : '暂无最佳成绩';
    $('best-score-hud').textContent = `最佳 ${formatScore(best.score)}`;
  }
  updateBestLabels();

  // 演示模式的本地避障与旗门路线选择。
  let demoNextJumpZ = 105;
  function autopilotSteer() {
    let targetX;
    const nextGate = gates.find((gate) => gate.state === 'pending');
    if (nextGate && nextGate.z - player.z < 92 && nextGate.z > player.z - 8) {
      targetX = nextGate.x;
    } else {
      targetX = centerX(player.z + 24) + Math.sin(player.z * 0.021) * 2.2;
    }

    // 前瞻附近障碍；只在确实位于当前路线上时向两侧避让。
    for (const obstacle of collidables) {
      const dz = obstacle.z - player.z;
      if (dz < 2 || dz > 31) continue;
      const predictedX = player.x + player.vx * Math.min(1.1, dz / Math.max(8, player.speed));
      if (Math.abs(predictedX - obstacle.x) < obstacle.radius + 2.2) {
        const side = player.x <= obstacle.x ? -1 : 1;
        targetX = obstacle.x + side * Math.max(5.2, obstacle.radius + 3.4);
      }
    }

    const desiredAngle = Math.atan2(targetX - player.x, 18);
    const angleError = angleDifference(desiredAngle, player.heading);
    return clamp(angleError * 2.35 - player.vx * 0.012, -1, 1);
  }

  function updatePhysics(dt) {
    if (mode !== 'playing') return;
    elapsed += dt;
    previousZ = player.z;

    let steerInput = 0;
    let accelerate = false;
    let brake = false;
    if (IS_DEMO) {
      steerInput = autopilotSteer();
      accelerate = true;
      brake = false;
      if (!player.airborne && player.z > demoNextJumpZ && !player.crashed) {
        justPressed.add('Space');
        demoNextJumpZ += 118 + worldRandom() * 35;
      }
    } else if (!player.crashed) {
      steerInput = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
      accelerate = !!(keys.KeyW || keys.ArrowUp);
      brake = !!(keys.KeyS || keys.ArrowDown);
    }

    player.steerVisual = lerp(player.steerVisual, steerInput, 1 - Math.exp(-dt * 10));
    const speedRatio = clamp(player.speed / CONFIG.MAX_SPEED, 0, 1.35);

    if (player.crashed) {
      player.crashTimer -= dt;
      player.speed = Math.max(0, player.speed - 4.2 * dt);
      if (player.crashTimer <= 0) recoverPlayer();
      if (justPressed.has('Space') && player.crashTimer < CONFIG.CRASH_TIME - CONFIG.QUICK_RECOVER_TIME) {
        recoverPlayer();
      }
    } else if (player.airborne) {
      player.airTime += dt;
      const airSteer = IS_DEMO ? steerInput : ((keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0));
      let spinDelta = airSteer * CONFIG.SPIN_RATE * dt;
      if (IS_DEMO && Math.abs(player.spin) > Math.PI * 0.86) spinDelta = 0;
      player.spin += spinDelta;
      player.boardYaw += spinDelta;
      player.jumpVelocity -= CONFIG.AIR_GRAVITY * dt;
      player.jumpY += player.jumpVelocity * dt;
      if (player.jumpY <= 0 && player.jumpVelocity < 0) {
        player.jumpY = 0;
        const travelAngle = Math.atan2(player.vx, player.vz);
        landPlayer(travelAngle);
      }
      player.vx *= 1 - 0.025 * dt;
      player.vz *= 1 - 0.025 * dt;
    } else {
      const slope = forwardSlopeAt(player.x, player.z, player.heading);
      let acceleration = -CONFIG.GRAVITY * slope - CONFIG.ROLL_RESISTANCE;
      const tuck = accelerate ? 1 : 0;
      if (accelerate) acceleration += CONFIG.TUCK_ACCEL_BONUS;
      if (brake) acceleration -= CONFIG.BRAKE_DECEL;
      const offTrack = Math.abs(player.x - centerX(player.z)) - CONFIG.HALF_WIDTH;
      if (offTrack > 0) {
        acceleration -= Math.min(CONFIG.DEEP_SNOW_DRAG, offTrack * 0.42 + 1.1);
        if (offTrack > 1.2) showWarning('深雪减速 · 按 A / D 回到雪道', 0.45);
      }
      player.speed += acceleration * dt;
      const maxSpeed = accelerate ? CONFIG.TUCK_MAX_SPEED : CONFIG.MAX_SPEED;
      player.speed = clamp(player.speed, brake ? 0 : 1.2, maxSpeed);

      const steeringSpeed = clamp(player.speed / 8, 0.18, 1);
      const tuckSteer = accelerate ? 0.78 : 1;
      const brakeSteer = brake ? 0.72 : 1;
      player.heading += steerInput * CONFIG.STEER_RATE * steeringSpeed * tuckSteer * brakeSteer * dt;

      const desiredVx = Math.sin(player.heading) * player.speed;
      const desiredVz = Math.cos(player.heading) * player.speed;
      const grip = CONFIG.GRIP * (brake ? 1.35 : 1);
      const blend = 1 - Math.exp(-grip * dt);
      player.vx = lerp(player.vx, desiredVx, blend);
      player.vz = lerp(player.vz, desiredVz, blend);

      if (justPressed.has('Space') && player.speed > 3) {
        player.airborne = true;
        player.jumpVelocity = CONFIG.JUMP_SPEED;
        player.jumpY = 0.02;
        player.airTime = 0;
        player.spin = 0;
        player.boardYaw = player.heading;
        sound.jump();
      }
    }

    if (!player.airborne) {
      player.x += player.vx * dt;
      player.z += player.vz * dt;
    } else {
      player.x += player.vx * dt;
      player.z += player.vz * dt;
    }

    // 防止极端情况下无限远离雪道；不设隐形墙，只在很远的深雪里轻轻推回。
    const d = player.x - centerX(player.z);
    if (Math.abs(d) > 48) {
      player.x -= Math.sign(d) * 5 * dt;
      player.speed = Math.max(3, player.speed - 5 * dt);
    }

    maxZ = Math.max(maxZ, player.z);
    maxSpeed = Math.max(maxSpeed, player.speed);
    checkCollisions();
    checkGates();

    if (player.z >= CONFIG.FINISH_Z && previousZ < CONFIG.FINISH_Z) {
      finishRun();
    }

    const targetCrouch = player.crashed ? 0.2 : ((keys.KeyW || keys.ArrowUp || (IS_DEMO && !player.airborne)) ? 1 : 0);
    player.crouch = lerp(player.crouch, targetCrouch, 1 - Math.exp(-dt * 9));
    playerModel.updatePose(player.crouch, player.airborne ? 0.72 : 0, player.steerVisual, dt);
    snowSpray.update(dt, player, player.heading, player.speed, player.steerVisual, !player.airborne, player.jumpY);
    sound.update(player.speed, true);
    updatePlayerTransform(dt);
  }

  function checkCollisions() {
    if (player.crashed || player.z < 20) return;
    for (const obstacle of collidables) {
      const dz = obstacle.z - player.z;
      if (Math.abs(dz) > 3.2) continue;
      const dx = obstacle.x - player.x;
      const minDistance = obstacle.radius + CONFIG.PLAYER_RADIUS;
      if (dx * dx + dz * dz < minDistance * minDistance) {
        const length = Math.hypot(dx, dz) || 1;
        player.x -= (dx / length) * 0.9;
        player.z -= (dz / length) * 0.35;
        crashPlayer(obstacle.message);
        break;
      }
    }
  }

  function checkGates() {
    for (const gate of gates) {
      if (gate.state !== 'pending') continue;
      if (previousZ <= gate.z && player.z >= gate.z) {
        if (Math.abs(player.x - gate.x) <= CONFIG.GATE_HALF_WIDTH - 0.25) {
          passGate(gate);
        } else {
          missGate(gate);
        }
      }
    }
  }

  function updatePlayerTransform(dt) {
    const ground = heightAt(player.x, player.z);
    playerModel.root.position.set(player.x, ground + player.jumpY, player.z);
    if (player.airborne) {
      playerModel.root.rotation.x = lerp(playerModel.root.rotation.x, -0.05, 1 - Math.exp(-dt * 5));
    } else {
      const slope = forwardSlopeAt(player.x, player.z, player.heading);
      const pitch = Math.atan(-slope) * 0.7;
      playerModel.root.rotation.x = lerp(playerModel.root.rotation.x, pitch, 1 - Math.exp(-dt * 10));
    }
    playerModel.root.rotation.y = player.crashed ? player.heading : (player.airborne ? player.boardYaw : player.heading);
    if (player.crashed) {
      const target = player.crashSide * 1.35;
      playerModel.avatar.rotation.z = lerp(playerModel.avatar.rotation.z, target, 1 - Math.exp(-dt * 7));
      playerModel.avatar.rotation.y = lerp(playerModel.avatar.rotation.y, 0.45, 1 - Math.exp(-dt * 5));
    } else {
      playerModel.avatar.rotation.y = lerp(playerModel.avatar.rotation.y, 0, 1 - Math.exp(-dt * 8));
    }
  }

  // ---------------------------------------------------------------------------
  // HUD 与跟随相机
  // ---------------------------------------------------------------------------

  function updateHUD(force = false) {
    const speedKmh = Math.round(player.speed * 3.6);
    $('speed').textContent = String(speedKmh);
    $('speed-fill').style.width = `${clamp(player.speed / CONFIG.TUCK_MAX_SPEED * 100, 0, 100)}%`;
    $('score').textContent = formatScore(totalScore());
    $('time').textContent = formatTime(elapsed);
    $('gate-count').textContent = `旗门 ${gatesPassed} / ${CONFIG.GATE_COUNT}`;
    $('distance-label').textContent = `${Math.round(clamp(player.z, 0, CONFIG.FINISH_Z))} / ${CONFIG.FINISH_Z} m`;
    const progress = clamp(player.z / CONFIG.FINISH_Z * 100, 0, 100);
    $('progress-fill').style.width = `${progress}%`;
    $('progress-player').style.left = `${progress}%`;
    $('combo').textContent = combo > 1 ? `连击 ×${combo}` : '连击 ×1';
    if (player.crashed) {
      $('ride-state').textContent = '摔倒';
      $('ride-state').style.color = '#ffab8d';
    } else if (player.airborne) {
      const degrees = Math.round(Math.abs(player.spin) * 180 / Math.PI / 10) * 10;
      $('ride-state').textContent = degrees >= 30 ? `空中 ${degrees}°` : '腾空';
      $('ride-state').style.color = '#79e4f2';
    } else if (keys.KeyS || keys.ArrowDown) {
      $('ride-state').textContent = '刹车';
      $('ride-state').style.color = '#ffcf9b';
    } else if (keys.KeyW || keys.ArrowUp || IS_DEMO) {
      $('ride-state').textContent = '蹲伏加速';
      $('ride-state').style.color = '#ffb39c';
    } else {
      $('ride-state').textContent = '巡航';
      $('ride-state').style.color = '#79e4f2';
    }
    if (force) updateBestLabels();
  }

  const cameraTarget = new THREE.Vector3(0, 1, 4);
  const desiredCamera = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();

  function updateCamera(dt, now) {
    if (mode === 'start') {
      startIdleTime += dt;
      const t = startIdleTime * 0.35;
      desiredCamera.set(7.4 + Math.sin(t) * 0.55, heightAt(0, 0) + 5.4, -10.8);
      desiredTarget.set(-2.2, heightAt(0, 4) + 1.25, 4.5);
      camera.position.lerp(desiredCamera, 1 - Math.exp(-dt * 2.5));
      cameraTarget.lerp(desiredTarget, 1 - Math.exp(-dt * 2.5));
      camera.up.set(0, 1, 0);
      camera.lookAt(cameraTarget);
    } else {
      const h = player.heading;
      const speedRatio = clamp(player.speed / CONFIG.TUCK_MAX_SPEED, 0, 1);
      const distance = 9.1 + speedRatio * 1.1;
      const height = 4.65 + speedRatio * 0.75;
      desiredCamera.set(
        player.x - Math.sin(h) * distance,
        heightAt(player.x, player.z) + height + player.jumpY * 0.32,
        player.z - Math.cos(h) * distance
      );
      const cameraGround = heightAt(desiredCamera.x, desiredCamera.z) + 1.15;
      desiredCamera.y = Math.max(desiredCamera.y, cameraGround);
      desiredTarget.set(
        player.x + Math.sin(h) * 5.2,
        heightAt(player.x, player.z + 5) + 1.15 + player.jumpY * 0.45,
        player.z + Math.cos(h) * 5.2
      );
      camera.position.lerp(desiredCamera, 1 - Math.exp(-dt * 5.4));
      cameraTarget.lerp(desiredTarget, 1 - Math.exp(-dt * 7.5));
      const roll = -player.steerVisual * 0.035 * speedRatio;
      camera.up.x = lerp(camera.up.x, roll, 1 - Math.exp(-dt * 4));
      camera.up.y = Math.sqrt(Math.max(0.1, 1 - camera.up.x * camera.up.x));
      camera.up.z = 0;
      if (cameraShake > 0.005) {
        const strength = cameraShake * cameraShake * 0.22;
        camera.position.x += (Math.random() - 0.5) * strength;
        camera.position.y += (Math.random() - 0.5) * strength;
        cameraShake *= Math.exp(-dt * 5);
      }
      camera.lookAt(cameraTarget);
      const targetFov = 61 + speedRatio * 10 + (player.airborne ? 1.5 : 0);
      camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 4));
      camera.updateProjectionMatrix();
    }

    sky.position.copy(camera.position);
    sun.position.set(player.x - 38, heightAt(player.x, player.z) + 68, player.z - 28);
    sun.target.position.set(player.x, heightAt(player.x, player.z + 8), player.z + 8);
    sun.target.updateMatrixWorld();
  }

  // ---------------------------------------------------------------------------
  // 输入事件与主循环
  // ---------------------------------------------------------------------------

  const controlCodes = new Set([
    'KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
    'Space', 'KeyR', 'KeyP', 'Escape', 'KeyM'
  ]);

  window.addEventListener('keydown', (event) => {
    if (controlCodes.has(event.code)) event.preventDefault();
    if (!event.repeat) {
      if (event.code === 'KeyR' && mode !== 'start') {
        restartRun();
      } else if ((event.code === 'KeyP' || event.code === 'Escape') && (mode === 'playing' || mode === 'paused')) {
        togglePause();
      } else if (event.code === 'KeyM') {
        sound.init();
        sound.toggle();
      } else if ((event.code === 'Space' || event.code === 'Enter') && mode === 'start') {
        beginRun();
        return;
      } else if (event.code === 'Enter' && mode === 'finished') {
        restartRun();
        return;
      }
      justPressed.add(event.code);
    }
    keys[event.code] = true;
  }, { passive: false });

  window.addEventListener('keyup', (event) => {
    keys[event.code] = false;
  });

  window.addEventListener('blur', () => {
    for (const code of Object.keys(keys)) keys[code] = false;
    if (mode === 'playing' && !IS_DEMO) togglePause();
  });

  $('start-button').addEventListener('click', beginRun);
  $('restart-button').addEventListener('click', restartRun);
  $('restart-pause-button').addEventListener('click', restartRun);
  $('resume-button').addEventListener('click', () => togglePause(true));
  $('sound-button').addEventListener('click', () => {
    sound.init();
    sound.toggle();
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // 验证用只读快照和调试结算入口；正常游玩不会显示这些接口。
  window.__snowGame = {
    snapshot: () => ({
      mode, x: player.x, z: player.z, speed: player.speed,
      airborne: player.airborne, crashed: player.crashed,
      gates: gatesPassed, falls, score: totalScore(), elapsed,
      trickScore, gateScore, spin: player.spin, airTime: player.airTime,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles
    }),
    finish: finishRun,
    crash: () => crashPlayer('调试碰撞')
  };

  resetRun(false);
  setScreen('start');

  let lastTime = performance.now();
  let accumulator = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const realDt = Math.min(0.25, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    if (mode === 'playing') {
      accumulator += realDt * (IS_FAST ? 3.2 : 1);
      let steps = 0;
      while (accumulator >= CONFIG.FIXED_STEP && steps < 60 && mode === 'playing') {
        updatePhysics(CONFIG.FIXED_STEP);
        accumulator -= CONFIG.FIXED_STEP;
        steps++;
      }
      justPressed.clear();
      if (warningTime > 0) {
        warningTime -= realDt;
        if (warningTime <= 0) $('warning').classList.remove('show');
      }
      if (messageTime > 0) {
        messageTime -= realDt;
        if (messageTime <= 0) $('center-message').classList.remove('show');
      }
      updateHUD();
    } else {
      accumulator = 0;
      if (mode === 'start') {
        updatePlayerTransform(Math.min(realDt, 0.05));
        playerModel.updatePose(0, 0, Math.sin(now * 0.0007) * 0.08, Math.min(realDt, 0.05));
      }
    }

    updateCamera(mode === 'paused' ? 0 : Math.min(realDt, 0.05), now);
    renderer.render(scene, camera);
  }

  // 自动演示也从真实开始流程初始化音效和状态，但不等待点击。
  if (IS_DEMO) beginRun();
  requestAnimationFrame(frame);
})();
