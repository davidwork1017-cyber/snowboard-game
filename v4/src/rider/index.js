/* 滑雪者 + 滑雪板。接口见 docs/CONTRACT.md 和 src/rider/README.md */
import * as THREE from 'three';
import { GLTFLoader } from '../../lib/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from '../../lib/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from '../../lib/addons/libs/meshopt_decoder.module.js';
import { Motion } from './motion.js';
import { qconj, qmul, qrot } from './vec.js';
import { RiderMaterials } from './material.js';
import { OUTFITS, COSMETICS, SETS, lookOf, merge } from './outfits.js';
import { RIDE_STYLES, styleOf, reshape } from './styles.js';
export { OUTFITS, COSMETICS, SETS, RIDE_STYLES, Rider };

const LEVEL = { low: 0, medium: 1, mid: 1, high: 2, ultra: 3, 低: 0, 中: 1, 高: 2, 极高: 3 }, level = (q) => (typeof q === 'number' ? Math.min(3, Math.max(0, q | 0)) : LEVEL[q] ?? 2);
const TEX = { cloth_color: 0, cloth_normal: 0, cloth_orm: 0, gear_color: 1, gear_normal: 0, gear_orm: 0, board_orm: 0 }, BOARD_ALIAS = { a: 'summit', b: 'raven' };
let ktx = null; const shared = new WeakMap();

export async function loadRider({ renderer, quality = 'high', basePath, outfit = 'ember', gear, stance = 'regular', style = 'free' } = {}) {
  const base = basePath ? basePath.replace(/\/?$/, '/') : new URL('../../assets/rider/', import.meta.url).href;
  /* 贴图、网格、板面按渲染器和目录共享：场景里同时有玩家和教练时只占一份，最后一个用完才释放 */
  if (!shared.has(renderer)) shared.set(renderer, new Map()); const pool = shared.get(renderer); let res = pool.get(base); if (!res) { res = { users: 0, boards: new Map(), drop() { if (--this.users > 0) return; pool.delete(base); for (const n in this.tex || {}) this.tex[n].dispose(); for (const p of this.boards.values()) p.then((t) => t.dispose(), () => {}); this.scene?.traverse((m) => m.isMesh && m.geometry.dispose()); } }; pool.set(base, res); }
  res.users++; try {
    if (!ktx) ktx = new KTX2Loader().setTranscoderPath(new URL('../../lib/addons/libs/basis/', import.meta.url).href).setWorkerLimit(3); ktx.detectSupport(renderer); const maxA = Math.min(8, renderer.capabilities.getMaxAnisotropy()), names = Object.keys(TEX);
    const loadTex = async (n, srgb) => { const t = await ktx.loadAsync(base + n + '.ktx2'); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = maxA; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.userData.full = t.mipmaps; return t; };
    res.load ||= (async () => { const [rig, gltf, ...tx] = await Promise.all([fetch(base + 'rig.json').then((r) => { if (!r.ok) throw new Error('rig.json ' + r.status); return r.json(); }), new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(base + 'rider.glb'), ...names.map((n) => loadTex(n, TEX[n]))]); res.rig = rig; res.scene = gltf.scene; res.tex = Object.fromEntries(names.map((n, i) => [n, tx[i]])); })();
    await res.load; const loadBoard = (n) => { if (!res.boards.has(n)) { const p = loadTex('board_' + n, 1); res.boards.set(n, p); p.catch(() => res.boards.delete(n)); } return res.boards.get(n); };
    const r = new Rider(renderer, res.rig, res.scene, res.tex, { quality, outfit, gear, stance, style, loadBoard, release: () => res.drop() }); await r.ready; return r;
  } catch (e) { if (!res.tex) pool.delete(base); res.drop(); throw e; }
}

class Rider {
  constructor(renderer, rig, scene, tex, o) {
    this.rig = rig; this.tex = tex; this.release = o.release; this.style = styleOf(o.style); this.motion = new Motion(rig, { stance: o.stance, style: this.style }); this.object3D = new THREE.Group(); this.object3D.name = 'rider'; this.mat = new RiderMaterials(tex, rig); this.view = 'third'; this.snow = 0; this.lodForced = null; this.camDist = 4; this.bounds = { center: new THREE.Vector3(0, 0.8, 0), radius: 1.5 }; this.goofy = o.stance === 'goofy'; this.loadBoard = o.loadBoard; this.boards = new Map(); this.gear = {}; this.ready = Promise.resolve(); this.fp = 0;
    /* 骨骼矩阵直接由动作层写入，全部相对板底，远离原点也不抖 */
    const n = rig.names.length, bones = rig.names.map((nm) => { const b = new THREE.Bone(); b.name = nm; b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; }), inv = rig.heads.map((h) => new THREE.Matrix4().makeTranslation(-h[0], -h[1], -h[2])); this.skeleton = new THREE.Skeleton(bones, inv); this.skeleton.update = () => {}; this.n = n; this.bones = bones;
    this.boardGroup = new THREE.Group(); this.boardGroup.name = 'board'; this.object3D.add(this.boardGroup); this.lods = [[], [], []]; const I = new THREE.Matrix4(), src = []; scene.traverse((m) => { if (m.isMesh) src.push(m); });
    const eye = this.eyeW = new THREE.Vector3(), self = this;
    this.boardGeo = [];
    for (const m of src) {
      const [kind, l] = m.name.split('_'), onBoard = kind === 'board' || kind === 'binding'; let g = m.geometry; if (kind === 'board') { g = g.clone(); this.boardGeo.push({ g, p0: m.geometry.attributes.position.array.slice(), sty: null }); } /* 每个人自己的板形 */ let mesh; const mat = this.mat[kind];
      if (onBoard) mesh = new THREE.Mesh(g, mat); else { mesh = new THREE.SkinnedMesh(g, mat); mesh.bindMode = THREE.DetachedBindMode; mesh.bind(this.skeleton, I); mesh.boundingSphere = new THREE.Sphere(this.bounds.center, this.bounds.radius); mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-1.5, -0.7, -1.5), new THREE.Vector3(1.5, 2.3, 1.5)); }
      mesh.name = m.name; mesh.castShadow = kind !== 'lens'; mesh.receiveShadow = kind !== 'lens'; if (this.mat.depth[kind]) mesh.customDepthMaterial = this.mat.depth[kind]; mesh.userData.kind = kind; mesh.visible = false; this.lods[+l].push(mesh); (onBoard ? this.boardGroup : this.object3D).add(mesh);
      if (kind === 'cloth') mesh.onBeforeRender = (r, s, cam) => { const v = self.mat.U.uEyeV.value.copy(eye).applyMatrix4(cam.matrixWorldInverse); self.camDist = v.length() * (cam.isPerspectiveCamera ? Math.tan(cam.fov * 0.00872665) / 0.52 : 1); };
    }
    this._shape(); this.lod = -1; this.setQuality(o.quality); this.setOutfit(o.outfit); if (o.gear) this.setGear(o.gear);
    this.update(0, { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, com: { x: 0, y: 0.92, z: 0 }, mode: 'ready' }, {});
  }
  setQuality(q) {
    const l = this.q = level(q); for (const t of [...Object.values(this.tex), ...this.boards.values()]) { const full = t.userData.full, m = l === 0 && full.length > 1 ? full.slice(1) : full; if (t.mipmaps !== m && t.mipmaps.length !== m.length) { t.dispose(); t.mipmaps = m; t.image = { width: m[0].width, height: m[0].height, depth: 1 }; t.needsUpdate = true; } }
    for (const L of this.lods) for (const m of L) if (m.userData.kind === 'cloth') m.material = l === 0 ? this.mat.clothLow : this.mat.cloth; this._pickLod(true); return this;
  }
  /* 0 近景 / 1 滑行 / 2 低档；null = 自动 */
  setLod(l) { this.lodForced = l; this._pickLod(true); return this; }
  _pickLod(force) { let l; if (this.lodForced !== null) l = this.lodForced; else if (this.q === 0) l = this.view === 'first' ? 1 : 2; else if (this.view === 'first') l = this.q >= 2 ? 0 : 1; else { const near = [0, 2.2, 3.4, 5.5][this.q], k = this.lod === 0 ? 1.15 : 1; l = this.camDist < near * k ? 0 : this.camDist < 60 ? 1 : 2; } if (l !== this.lod || force) { this.lod = l; this.lods.forEach((L, i) => L.forEach((m) => { m.visible = i === l; })); } }
  /* 换外观：预设名，或部分字段（见 outfits.js）。板面贴图没下载过时先用旧的，下载好自动换上；await rider.ready 可以等它 */
  setOutfit(o) { if (typeof o === 'string') { const n = Object.hasOwn(OUTFITS, o) ? o : 'ember'; this.outfit = OUTFITS[n]; const { name, ...g } = SETS[n]; this.gear = g; } else this.outfit = merge(this.outfit || OUTFITS.ember, o); this.mat.outfit(this.outfit); this._board(this.outfit.board); return this; }
  /* 按装备 id 换：{ jacket:'j-ice', board:'b-rime' }，只给要换的部位；也认 { jacket:{ id, colors } } */
  setGear(g) { const L = lookOf(g); if (L.helmet) this.outfit = { ...this.outfit, helmet: null }; for (const s in g) { const id = typeof g[s] === 'string' ? g[s] : g[s]?.id; if (COSMETICS[s] && id && (Object.hasOwn(COSMETICS[s].items, id) || g[s].colors)) this.gear = { ...this.gear, [s]: id }; } return this.setOutfit(L); }
  _board(n) { n = BOARD_ALIAS[n] || n; if (n === this.boardWant) return; this.boardWant = n; const use = (t) => { if (this.boardWant !== n || this.dead) return; const first = !this.mat.board.map; this.mat.board.map = t; if (first) this.mat.board.needsUpdate = true; }; if (this.boards.has(n)) { use(this.boards.get(n)); return; }
    this.ready = this.loadBoard(n).then((t) => { if (this.dead) return; this.boards.set(n, t); if (this.q === 0) this.setQuality(0); use(t); }, (e) => { console.warn('板面贴图没有加载成功', n, e?.message || e); if (this.boardWant === n) this.boardWant = null; }); }
  setStance(s) { if ((s === 'goofy') !== this.goofy) { this.goofy = s === 'goofy'; this.motion = new Motion(this.rig, { stance: s, style: this.style }); this._shape(); this.motion.first = this.view === 'first'; } return this; }
  /* 换流派：'free' | 'carve' | 'flat' | 'park'。站姿、固定器角度、板形约 0.45 s 过渡过去；snap = true 立即换。state.style 变了也会自动跟上 */
  setStyle(id, snap = false) { this.style = styleOf(id); this.motion.setStyle(this.style, snap); if (snap) this._shape(); return this; }
  _shape() { const m = this.motion, y = m.sty, R = this.rig.stance, D = Math.PI / 180, g = this.goofy; /* 右脚在前：两只固定器对调，转到脚尖朝另一侧 */ const zF = y.set - y.half, zR = y.set + y.half; if (g) this.mat.U.uBind.value.set((180 - y.rear - R.front) * D, zR, (180 - y.front - R.rear) * D, zF); else this.mat.U.uBind.value.set((y.front - R.front) * D, zF, (y.rear - R.rear) * D, zR);
    for (const b of this.boardGeo) { if (b.sty === y) continue; b.sty = y; const a = b.g.attributes.position, o = a.array, p = b.p0; for (let i = 0; i < p.length; i += 3) reshape(y.shape, p, o, i); a.needsUpdate = true; } this.shapeAt = y; }
  /* 第一人称：头、雪镜、护脸、帽子不画，但照常投影 */
  setView(v) { this.view = v === 'first' ? 'first' : 'third'; const f = this.view === 'first'; for (const m of [this.mat.head, this.mat.lens]) { m.colorWrite = !f; m.depthWrite = !f; } this.mat.U.uFirst.value = f ? 1.1 : 0; this.mat.U.uTuck.value = f ? 1 : 0; this.motion.first = f; this._pickLod(true); return this; }
  /* 眼睛位置和朝向。look 可选 { yaw, pitch }（弧度，玩家自己转头的量，pitch 向下为负）：给了就按颈部支点带着头一起动，
     低头时眼睛会前移下沉，返回的 quat 已经包含它；不给就和以前一样，由相机自己叠加 */
  getHeadPose(out = {}, look) { const o = this.motion.out(), e = o.eye, p = this.object3D.position; out.pos ||= new THREE.Vector3(); out.quat ||= new THREE.Quaternion(); const P = out.pos, Q = out.quat; let q = e.q, x = e.p;
    if (look) this.motion.lookP = look.pitch || 0; if (look) { const y = look.yaw || 0, pt = Math.max(-1.45, Math.min(1.3, look.pitch || 0)), qy = [0, Math.sin(y / 2), 0, Math.cos(y / 2)], qp = [Math.sin(pt / 2), 0, 0, Math.cos(pt / 2)], q1 = qmul(qmul(q, qy), qp), arm = [0, 0.135, -0.125], a = qrot(q, arm), b = qrot(q1, arm); q = q1; x = [x[0] + b[0] - a[0], x[1] + b[1] - a[1], x[2] + b[2] - a[2]]; }
    P.x = p.x + x[0]; P.y = p.y + x[1]; P.z = p.z + x[2]; if (Q.set) Q.set(q[0], q[1], q[2], q[3]); else { Q.x = q[0]; Q.y = q[1]; Q.z = q[2]; Q.w = q[3]; } if (o.cen !== null) out.fwd = o.cen; this.eyeW.set(P.x, P.y, P.z); return out; }
  /* 身体着雪。impacts：这一帧新发生的撞击；contacts：此刻压在雪上的部位（每帧更新）；也可以设 rider.onImpact = (hit) => {}。字段见 README */
  /* 头实际转了多少（弧度，右正、上正）：动作中会比传进来的小 */
  get lookApplied() { const m = this.motion, w = m.lkW || 0; return { yaw: (m.lkY || 0) * w * (this.goofy ? -1 : 1), pitch: (m.lkP || 0) * w }; }
  /* 左右手此刻伸出去抓板、撑雪的程度 0–1，第一人称据此放手进画面 */
  reach() { return this.motion.reach(); }
  get impacts() { return this.motion.rag.hits; }
  get contacts() { return this.motion.touches || []; }
  /* 上臂相对胸口放下了多少：0 = 绑定姿势或更高，1 = 垂在身侧 */
  _armLow(o, s, k) { const N = this.rig.names, a = N.indexOf('upperarm' + s), c = N.indexOf('chest'), h = this.rig.heads, e = h[N.indexOf('forearm' + s)], d = [e[0] - h[a][0], e[1] - h[a][1], e[2] - h[a][2]], w = qrot(qconj(o.wq[c]), qrot(o.wq[a], d)), x = (k * w[0]) / Math.hypot(...d); return Math.min(1, Math.max(0, (0.6 - x) / 0.5)); }
  update(dt, state, env = {}) {
    if (state.style && state.style !== this.stSeen) { this.stSeen = state.style; if (styleOf(state.style) !== this.style) this.setStyle(state.style); } this.motion.update(dt, state, env); if (this.motion.sty !== this.shapeAt) this._shape(); if (this.onImpact) for (const h of this.motion.rag.hits) this.onImpact(h); const o = this.motion.out(), p = state.pos || { x: 0, y: 0, z: 0 }, B = this.skeleton.boneMatrices, H = this.rig.heads; if (Number.isFinite(p.x + p.y + p.z)) this.object3D.position.set(p.x, p.y, p.z);
    for (let i = 0; i < this.n; i++) { const [x, y, z, w] = o.wq[i], t = o.wp[i], h = H[i], k = i * 16, a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - z * w), c = 2 * (x * z + y * w), d = 2 * (x * y + z * w), e = 1 - 2 * (x * x + z * z), f = 2 * (y * z - x * w), g = 2 * (x * z - y * w), j = 2 * (y * z + x * w), l = 1 - 2 * (x * x + y * y); B[k] = a; B[k + 1] = d; B[k + 2] = g; B[k + 3] = 0; B[k + 4] = b; B[k + 5] = e; B[k + 6] = j; B[k + 7] = 0; B[k + 8] = c; B[k + 9] = f; B[k + 10] = l; B[k + 11] = 0; B[k + 12] = t[0] - a * h[0] - b * h[1] - c * h[2]; B[k + 13] = t[1] - d * h[0] - e * h[1] - f * h[2]; B[k + 14] = t[2] - g * h[0] - j * h[1] - l * h[2]; B[k + 15] = 1; }
    if (this.skeleton.boneTexture) this.skeleton.boneTexture.needsUpdate = true; const b = o.board, U = this.mat.U, f = o.flex; this.boardGroup.position.set(...b.p); this.boardGroup.quaternion.set(...b.q); U.uBoard.value.set(b.flex.bend, b.flex.twist, b.flex.nose, b.flex.tail); U.uFlexA.value.set(f[0], f[1], f[2], f[3]); U.uFlexB.value.set(f[4], f[5], f[6], f[7]); U.uSkirt.value.set(o.skirt); U.uArmLow.value.set(this._armLow(o, 'L', 1), this._armLow(o, 'R', -1)); this.eyeW.set(p.x + o.eye.p[0], p.y + o.eye.p[1], p.z + o.eye.p[2]);
    /* 身上的积雪：外部给定就用外部的；否则按降雪、雪雾、摔倒自己攒，慢慢抖落 */
    const mode = state.mode; let tg = env.snowOnBody; if (tg === undefined) tg = Math.min(1, 0.10 + 0.55 * (env.snowfall || 0) + 0.25 * Math.min(1, (state.penetration || 0) * 3)); if (mode === 'crash') this.crashSnow = Math.min(0.5, (this.crashSnow || 0) + dt * 0.45); else this.crashSnow = (this.crashSnow || 0) * Math.exp(-dt * 0.05); const want = Math.min(1, Math.max(tg, this.crashSnow)); this.snow = this.snowInit ? this.snow + (want - this.snow) * (1 - Math.exp(-dt * (want > this.snow ? 1.2 : 0.15))) : want; this.snowInit = true; U.uSnow.value = this.snow; { const w = env.wet ?? Math.min(1, 0.12 + 0.5 * (env.snowfall || 0) + (this.wetAcc || 0)); this.wetAcc = Math.min(0.75, (this.wetAcc || 0) * Math.exp(-dt * 0.008) + dt * (mode === 'crash' ? 0.22 : (state.penetration || 0) > 0.12 ? 0.02 : 0)); U.uWet.value += (w - U.uWet.value) * (this.wetInit ? 1 - Math.exp(-dt * 1.5) : 1); this.wetInit = true; } this._pickLod(false);
    const cx = (o.hips[0]) * 0.8, cy = o.hips[1] * 0.8, cz = o.hips[2] * 0.8; this.bounds.center.set(cx, cy, cz); return this;
  }
  stats() { let tris = 0, draws = 0; for (const m of this.lods[this.lod]) { tris += m.geometry.index.count / 3; draws++; } let bytes = 0; for (const t of [...Object.values(this.tex), ...this.boards.values()]) for (const m of t.mipmaps) bytes += m.data.byteLength; return { lod: this.lod, draws, tris, textureBytes: bytes }; }
  dispose() { if (this.dead) return; this.dead = true; for (const b of this.boardGeo) b.g.dispose(); this.mat.dispose(); this.release?.(); this.skeleton.dispose(); this.object3D.removeFromParent(); }
}
