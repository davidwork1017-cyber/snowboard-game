/* 着色器闸门。显卡第一次用一个程序时要编译链接，D3D 上一个大材质能卡住主线程一秒；只有在后台编完再画才不卡。
   加载时：把场景里所有材质、阴影用的深度材质、以后才会用到的材质（extra 里的占位网格）按两种光照组合一起编好，并做完第一次使用的查询。
   可玩之后：新加进场景的物体先不画（图层清零，看不见也不投影），真正画之前按同样的状态交给显卡编，全好了再放出来；程序早就编过的当帧就画，画面和不加闸门时一样。
   程序由材质、几何属性、光照数量、渲染目标一起决定，所以编译时借用 W.post.scene 和真正的场景灯光，不能随便找个状态编。 */
import * as THREE from 'three';
import { submitOnce } from '../render/common.js';
const SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }, wait = (ms) => new Promise((k) => setTimeout(k, ms));
const drawn = (o) => (o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material;
export class Gate {
  constructor(renderer, W, cam) { Object.assign(this, { r: renderer, W, cam }); this.on = false; this.queue = []; this.held = []; this.depth = new Map(); this.late = 0; W.gate = this; }
  /* 场景里以后加的东西都会报到这里；骨骼不画，不用听 */
  _watch(o) { if (o.isBone) return; o.addEventListener('childadded', (e) => { this._watch(e.child); if (this.on) e.child.traverse((c) => { if (drawn(c)) this.queue.push(c); }); }); for (const c of o.children) this._watch(c); }
  /* 阴影那一遍用的深度材质，选法和库里一致：有自带的用自带的，没有就用公用的 */
  _shadow(o) {
    const m = o.material, s = m.shadowSide ?? SIDE[m.side], at = m.alphaToCoverage ? 0.5 : m.alphaTest; let d = o.customDepthMaterial;
    if (!d) { const k = [s, at > 0 ? [at, m.map && m.map.uuid, m.alphaMap && m.alphaMap.uuid] : 0].join(); d = this.depth.get(k); if (!d) this.depth.set(k, (d = new THREE.MeshDepthMaterial())); } d.side = s; d.alphaTest = at; d.map = m.map || null; d.alphaMap = m.alphaMap || null; return d;
  }
  _compile(o, mat) { const m = o.material; o.material = mat; try { this.r.compile(o, this.cam, this.W.scene); } finally { o.material = m; } }
  /* 在真正画的状态下编；返回这次新造的程序 */
  _build(list, both) {
    const r = this.r, old = new Set(r.info.programs), t = r.getRenderTarget(), L = this.W.csm.slice(1).map((c) => c.l), run = () => { const done = new Set(); for (const o of list) { if (Array.isArray(o.material)) continue; this._compile(o, o.material); if (!o.castShadow) continue; const d = this._shadow(o), k = [d.uuid, d.side, !!o.isInstancedMesh, !!(o.isInstancedMesh && o.instanceColor), !!o.isSkinnedMesh, !!o.geometry.attributes.normal, !!d.map].join(); if (!done.has(k)) { done.add(k); this._compile(o, d); } } };
    r.setRenderTarget(this.W.post.scene); run(); if (both || r.info.programs.length !== old.size) { for (const l of L) l.visible = !l.visible; run(); for (const l of L) l.visible = !l.visible; } r.setRenderTarget(t); return r.info.programs.filter((p) => !old.has(p));
  }
  /* 第一次更新画面之前：天空、云、后期这些全屏计算都编好了再开始 */
  async ready() { submitOnce(this.r); while (!this.r.info.programs.every((p) => p.isReady())) await wait(10); }
  /* 加载阶段：一次全部交出去，后台并行编，都好了再往下走；然后每个程序都真的画一次。没有并行编译扩展的浏览器也在这里等完 */
  async boot(extra = []) {
    const list = [...extra], now = () => performance.now(), T = (this.times = {}); let t = now(); const lap = (k) => { T[k] = Math.round(now() - t); t = now(); }; this.W.scene.traverse((o) => { if (drawn(o)) list.push(o); }); this._build(list, true); lap('submit'); while (!this.r.info.programs.every((p) => p.isReady())) await wait(10); lap('compile'); await this._ask(); lap('query'); this.draw(list); lap('draw'); if (this.r.debug.checkShaderErrors) { /* 只在检查时：等显卡真画完，看试画到底花了多久 */ const c = this.r.getContext(); this.r.setRenderTarget(null); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, new Uint8Array(4)); lap('drain'); }
  }
  /* 第一次用一个程序时库里要查一遍它的变量，先查掉，隔一会儿让一次主线程 */
  async _ask() { let t = performance.now(); for (const p of [...this.r.info.programs]) { p.getUniforms(); if (performance.now() - t > 12) { await wait(0); t = performance.now(); } } }
  /* 编好不等于能马上用：驱动常在第一次画的时候才真正生成。太阳一落山灯数就变，二十多个程序会挤在同一帧第一次用，所以这里把两种灯数都画一遍。
     每种材质加顶点格式出一个替身，只有三个顶点，画到真正的渲染目标的一个小角上：目标格式、顶点格式都和正式画的时候一样，又不用提前把大模型传上去。
     不吃灯光的材质（深度、天空、雪粒）灯数变了库里也不给它换程序，一直用手上那一份，另一份编了却画不到，等教练这类后来的新材质拿到它才第一次画。所以替身每次画之前都让材质按当时的灯数重新选一次；程序早编好了，只是查表 */
  draw(list) {
    const { r, W } = this, S = W.scene, T = W.post.scene, seen = new Set(), g = new THREE.Group(), geo = new Map(), kids = S.children.filter((o) => o.visible && !o.isLight), L = W.csm.slice(1).map((c) => c.l), t = r.getRenderTarget(), all = 0xffffffff | 0;
    for (const o of list) { if (Array.isArray(o.material) || !o.geometry.attributes.position) continue; const A = o.geometry.attributes, k = [o.material.uuid, o.castShadow, o.customDepthMaterial && o.customDepthMaterial.uuid, !!o.isInstancedMesh, !!o.instanceColor, !!o.isSkinnedMesh, Object.keys(A).sort().map((n) => [n, A[n].itemSize, A[n].array ? A[n].array.constructor.name : A[n].data.array.constructor.name, A[n].normalized].join(':'))].join(); if (seen.has(k)) continue; seen.add(k); const m = this._twin(o, geo); m.layers.mask = all; g.add(m); }
    for (const o of kids) o.visible = false; S.add(g); const v = T.viewport.clone(), run = () => { r.setRenderTarget(T); r.render(S, this.cam); }, flip = () => { for (const l of L) l.visible = !l.visible; };
    /* 影子先画、灯后数：影子用的是上一次的灯数，所以每种灯数连画两遍 */ T.viewport.set(0, 0, Math.min(16, v.z), Math.min(16, v.w)); run(); run(); flip(); run(); run(); flip(); run();
    T.viewport.copy(v); r.setRenderTarget(t); S.remove(g); for (const o of kids) o.visible = true; for (const q of geo.values()) q.dispose(); for (const m of g.children) if (m.isInstancedMesh) m.dispose(); this.drew = g.children.map((m) => m.name || m.material.name || m.material.type);
  }
  _twin(o, cache) {
    let g = cache.get(o.geometry); if (!g) { const q = o.geometry, A = q.attributes, data = new Map(); cache.set(q, (g = q.isInstancedBufferGeometry ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry())); if (q.isInstancedBufferGeometry) g.instanceCount = 1;
      const buf = (d) => { if (!data.has(d)) { const e = new d.constructor(d.array.slice(0, d.stride * 3), d.stride); if (d.meshPerAttribute) e.meshPerAttribute = d.meshPerAttribute; data.set(d, e); } return data.get(d); };
      for (const n in A) { const a = A[n]; let e; if (a.isInterleavedBufferAttribute) e = new THREE.InterleavedBufferAttribute(buf(a.data), a.itemSize, a.offset, a.normalized); else { const c = a.array.slice(0, a.itemSize * 3); e = a.isInstancedBufferAttribute ? new THREE.InstancedBufferAttribute(c, a.itemSize, a.normalized, a.meshPerAttribute) : new THREE.BufferAttribute(c, a.itemSize, a.normalized); e.gpuType = a.gpuType; } g.setAttribute(n, e); } g.setDrawRange(0, 3); }
    let m; if (o.isInstancedMesh) { m = new THREE.InstancedMesh(g, o.material, 1); if (o.instanceColor) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(o.instanceColor.itemSize), o.instanceColor.itemSize); } else if (o.isSkinnedMesh) { m = new THREE.SkinnedMesh(g, o.material); m.bindMode = o.bindMode; m.bind(o.skeleton, o.bindMatrix); } else m = new (o.isPoints ? THREE.Points : o.isLineSegments ? THREE.LineSegments : o.isLine ? THREE.Line : THREE.Mesh)(g, o.material);
    m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.customDepthMaterial = o.customDepthMaterial; m.frustumCulled = false; m.renderOrder = o.renderOrder; m.name = o.name; m.onBeforeRender = (r, s, c, g, q) => { q.needsUpdate = true; }; m.onBeforeShadow = (r, o, c, s, g, q) => { q.needsUpdate = true; }; return m;
  }
  /* 平常游玩关掉了逐个程序的报错查询（每次都要等显卡），改成这里统一问一遍有没有链接成功；失败的照样走原来的提示 */
  _verify(list) { const r = this.r, gl = r.getContext(), f = r.debug.onShaderError; for (const p of list) if (!r.debug.checkShaderErrors && gl.getProgramParameter(p.program, gl.LINK_STATUS) === false && f) f(gl, p.program, p.vertexShader, p.fragmentShader); }
  /* 加载的最后：收掉零头，查错，开始看守 */
  async start() { await this._ask(); this._verify(this.r.info.programs); this._watch(this.W.scene); this.on = true; }
  /* 每次画之前调一次 */
  flush() {
    if (this.queue.length) { for (const o of this.queue.splice(0)) { const list = this._build([o], false); if (!list.length) continue; this.late += list.length; this.held.push({ o, list, mask: o.layers.mask }); o.layers.mask = 0; } }
    if (!this.held.length) return; let n = 1; this.held = this.held.filter((h) => { while (h.list.length && h.list[0].isReady()) { if (n-- <= 0) return true; const p = h.list.shift(); p.getUniforms(); this._verify([p]); } if (h.list.length) return true; h.o.layers.mask = h.mask; return false; });
  }
}
