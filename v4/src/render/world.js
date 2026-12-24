/* 世界渲染总入口：把天空、地面、阴影、天气接到一起。
   const W = await createWorld({ renderer, terrain, weather, quality, basePath }); W.update(dt, time, camera, focus); W.render(camera, dt, opt); */
import * as THREE from 'three';
import { ktxDone } from './tex.js';
import { G, NCASC, caps, submitOnce } from './common.js';
import { Sky } from './sky.js';
import { Post } from './post.js';
import { QUALITY } from './quality.js';
import { Ground } from '../world/ground.js';
import { Trees } from '../world/trees.js';
import { Resort } from '../world/resort.js';
import { Sites } from '../world/sites.js';
import { Flora } from '../world/flora.js';
import { Cornice } from '../world/cornice.js';
import { Lips } from '../world/lips.js';
import { Crags } from '../world/crags.js';
import { Ice } from '../world/ice.js';
import { Rocks } from '../world/rocks.js';
import { Deform } from '../world/deform.js';
import { OldTracks } from '../world/oldtracks.js';
const gz = async (u) => { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); return b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : b; };

export async function createWorld({ renderer, terrain, weather, quality = 'high', basePath = new URL('../../assets/world/', import.meta.url), onStep = () => {} }) {
  const q = { ...QUALITY[quality], id: quality }, scene = new THREE.Scene(), base = new URL(basePath, location.href), W = { scene, q, terrain, weather, renderer, mods: [], G };
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false;
  caps(renderer); onStep('天空'); W.sky = new Sky(renderer, await gz(new URL('tex/noise3d.bin', base))); scene.add(W.sky.mesh);
  onStep('雪面'); W.deform = new Deform(renderer, q.deform); W.deform.old = new OldTracks(terrain, q.id === 'low' ? 500 : 1400); W.ground = await new Ground(renderer, terrain, q).init(base, W.deform); scene.add(W.ground.mesh);
  onStep('树林'); W.trees = await new Trees(renderer, terrain, q).init(base); W.rocks = await new Rocks(renderer, terrain, q).init(base); scene.add(W.trees.group, W.rocks.group); W.mods.push(W.trees, W.rocks);
  onStep('雪场'); W.resort = await new Resort(terrain, q).init(); scene.add(W.resort.group); W.mods.push(W.resort); W.sites = new Sites(terrain, q).init(); scene.add(W.sites.group); W.mods.push(W.sites); W.ice = new Ice(terrain, q).init(); scene.add(W.ice.group); W.mods.push(W.ice); W.flora = new Flora(terrain, q).init(); scene.add(W.flora.group); W.mods.push(W.flora); W.cornice = new Cornice(terrain, q).init(); scene.add(W.cornice.group); W.mods.push(W.cornice); W.lips = await new Lips(terrain, q).init(base); scene.add(W.lips.group); W.mods.push(W.lips); W.crags = new Crags(terrain, q, W.ground).init(); scene.add(W.crags.group); W.mods.push(W.crags);
  W.post = new Post(renderer, q);
  /* 级联阴影：第 i 盏灯只看第 i+1 图层的投影体 */
  const spans = q.cascades === 2 ? [16, 90] : [11, 48, 230], cn = q.shadow, cx = Math.min(spans.length, Math.floor(8192 / cn)), cy = Math.ceil(spans.length / cx); /* 所有级联共用一张图集，材质里只占一个采样器；边长不超过 8192 */ const atlas = new THREE.WebGLRenderTarget(cn * cx, cn * cy, { format: THREE.RedFormat }), ad = (atlas.depthTexture = new THREE.DepthTexture(cn * cx, cn * cy, THREE.UnsignedShortType)); ad.format = THREE.DepthFormat; ad.compareFunction = THREE.LessEqualCompare; ad.minFilter = ad.magFilter = THREE.LinearFilter; atlas.texture.name = ad.name = 'shadowMap'; atlas.scissorTest = true; G.uCsmMap.value = ad; G.uCsm.value.set(cx, cy, 1, 1);
  W.csm = spans.map((s, i) => { const l = new THREE.DirectionalLight(0xffffff, i ? 0 : 1); l.castShadow = true; const sh = l.shadow; sh.mapSize.set(q.shadow, q.shadow); sh.camera.left = sh.camera.bottom = -s; sh.camera.right = sh.camera.top = s; sh.camera.near = 1; sh.camera.far = 900; sh.camera.layers.disableAll(); sh.camera.layers.enable(i + 1); sh.radius = [2.4, 1.8, 1.4][i]; sh.bias = -[.00006, .00016, .0005][i]; sh.normalBias = [.02, .07, .25][i]; { /* 颜色附件用不到，给单通道；深度 16 位在 900 m 里约 1.4 cm 一格，够用。画每一格之前库会先问 getFrameExtents，趁这时把裁剪框移到这一格，清空和绘制都不碰别的格 */ const X = i % cx, Y = Math.floor(i / cx), ext = new THREE.Vector2(cx, cy); sh.map = atlas; sh._viewports[0].set(X, Y, 1, 1); sh.getFrameExtents = () => { atlas.scissor.set(X * cn, Y * cn, cn, cn); return ext; }; sh.camera.updateProjectionMatrix(); } scene.add(l, l.target); return { l, s }; });
  const up = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), f = new THREE.Vector3();
  function cascades(cam, focus) {
    const S = G.uSunDir.value; a.set(0, 1, 0).cross(S).normalize(); if (a.lengthSq() < .1) a.set(1, 0, 0); b.crossVectors(S, a); cam.getWorldDirection(f);
    W.csm.forEach(({ l, s }, i) => { const c = up.copy(i === 0 ? focus : cam.position); if (i) { c.addScaledVector(f, s * .72); } else c.lerp(cam.position, .25); const tx = 2 * s / q.shadow, u = Math.round(c.dot(a) / tx) * tx, v = Math.round(c.dot(b) / tx) * tx, w = c.dot(S); c.set(0, 0, 0).addScaledVector(a, u).addScaledVector(b, v).addScaledVector(S, w); l.target.position.copy(c); l.position.copy(c).addScaledVector(S, 500); l.target.updateMatrixWorld(); l.updateMatrixWorld(); l.visible = i === 0 || G.uSunCol.value.y > .02; });
    W.csm[0].l.color.setRGB(G.uSunCol.value.x, G.uSunCol.value.y, G.uSunCol.value.z);
  }
  { let s = null; for (const p of terrain.pois) if (p.id === 'summit') s = p; W.land = { sea: -50, summit: s ? { x: s.x, y: terrain.height(s.x, s.z), z: s.z } : null }; }
  W.exposure = 0.12; W.force = true;
  /* 积雪：下雪时慢慢盖厚，大风刮走浮雪、露出硬壳 */
  W.fresh = null; W.scour = 0; const acc = (w, dt) => { if (W.force || W.fresh === null) { W.fresh = w.freshSnow; W.scour = Math.max(0, w.blow || 0) * (1 - Math.min(1, w.snowfall * 1.6)); } else { const g = w.snowfall > .02 ? w.snowfall / 150 : 0, b = Math.max(0, (w.windSpeed || 0) - 8) / 9 * (1 - Math.min(1, w.snowfall)) / 110; W.fresh = Math.min(1, Math.max(Math.min(W.fresh, .10), W.fresh + (g - b) * dt)); if (!g && !b) W.fresh += (Math.min(W.fresh, .45) - W.fresh) * dt / 600; W.scour = Math.min(1, Math.max(0, W.scour + (b * 1.3 - g * 2) * dt)); } w.freshSnow = W.fresh; w.scour = W.scour; };
  /* 天气随海拔变：山脊上风是谷底的三倍多，吹雪主要在高处；谷底静，气温每升高 100 m 降 0.6 °C。物理用的风不走这里 */
  const byHeight = (w, y) => { const k = Math.min(1, Math.max(0, (y - 150) / 950)), f = .42 + .88 * k * k * (3 - 2 * k), s = (w.windSpeed || 0) * f; w.alt = k; w.windX *= f; w.windZ *= f; w.windSpeed = s; if (w.gustNow) w.gustNow *= .5 + .7 * k; w.blow = Math.min(1, Math.max(0, (s - 6.5) / 9)) * (.35 + .65 * k) + Math.min(.35, (w.snowfall || 0) * .4) * Math.min(1, s / 7); if (w.tempC !== undefined) w.tempC -= (y - 500) * .006; return w; };
  W.update = (dt, t, cam, focus) => {
    const w = (W.w = byHeight({ ...weather.state(t) }, cam.position.y)); W.night = w.night || 0; acc(w, dt); G.uTime.value = t; G.uWind.value.set(w.windX, w.windZ); G.uCam.value.copy(cam.position); const el = Math.max(0, Math.sin(w.sunElev)) ;
    if (W.sky.update(w, t, W.force)) scene.environment = W.sky.env.texture; w.night = 0; /* 夜光已在这里处理完 */ const A = W.sky.A, nt = G.uNight.value;
    const sc = G.uSunCol.value, F = G.uFogCol.value, o = F.w, amb = [.42, .74, 1.28].map((v, i) => (v * (A(.10) * 1.25 - (A(.10) - A(0)) * .25)) * (1 - o) + [F.x, F.y, F.z][i] * o * .85); /* 天光平均辐亮度 */
    G.uGround.value.set(...[sc.x, sc.y, sc.z].map((v, i) => .86 * (v * el / Math.PI + amb[i]))); { const L = sc.x * .3 + sc.y * .59 + sc.z * .11 + 1e-4, k = .62 * Math.min(1, el * 2.2) * (1 - o); W.tint = [sc.x, sc.y, sc.z].map((v) => Math.pow(L / (v + 1e-4), k)); } const nk = 1 - .60 * nt; const clr = (1 - o) * (1 - nt), dusk = clr * Math.min(1, Math.max(0, (.28 - w.sunElev) / .16)); W.dusk = dusk; W.key = (.300 + .100 * o + .135 * clr * (1 - dusk * .6)) * nk; W.sat = 1.06 * (1 - .34 * nt); W.tint = W.tint.map((v, i) => v * (1 + ([.74, .95, 1.36][i] - 1) * W.night) * (1 + ([1.0, .995, .985][i] - 1) * dusk)); /* 晨昏的白平衡往暖里收：阴影仍偏蓝，但不是整片蓝紫 */ W.wb = 1 - .75 * o - nt * .9 - dusk; W.exposure = nk * (.388 + .122 * o + .20 * clr * (1 - dusk * .7)) / (.86 * (sc.y * Math.max(el, .22) / Math.PI + amb[1]) + .02);
    if (W.ground.flush(t, W.force)) W.force = true; W.ground.shadowPass(W.force); W.ground.U.uFresh.value = w.freshSnow; W.ground.U.uScour.value = w.scour; { const m = terrain.mask; const f0 = w.fog > .3 ? 0 : terrain.region ? 1 : 0; W.shaft = f0 * Math.min(1, m.call(terrain, 5, cam.position.x, cam.position.z) * 1.6); } W.ground.update(cam, cam.position); W.deform.update(focus.x, focus.z, dt, w.snowfall, w.scour); cascades(cam, focus); for (const m of W.mods) m.update && m.update(dt, t, cam, focus, w); W.force = false;
  };
  ktxDone();
  W.resize = (w, h, s) => { W.scale = s; W.post.resize(Math.max(2, Math.round(w * s)), Math.max(2, Math.round(h * s))); };
  W.render = (cam, dt, opt = {}) => { if (W.gate) W.gate.flush(); renderer.info.reset(); W.post.render(scene, cam, dt, { base: W.exposure, tint: W.tint, key: W.key, time: G.uTime.value, sat: W.sat, dusk: W.dusk, wb: Math.max(0, W.wb), w: W.w, shaft: W.shaft, ground: W.ground, land: W.land, ...opt }); };
  W.add = (m) => { W.mods.push(m); return m; };
  submitOnce(renderer); /* 等人物素材的工夫，后台先编着 */
  return W;
}
