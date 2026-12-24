/* 把人物接进世界：材质接上世界的太阳、级联阴影、空气透视；雪面光从下方反照；脚下的接触遮蔽写进雪面着色器。 */
import * as THREE from 'three';
import { loadRider } from '../rider/index.js';
import { G, lit } from '../render/common.js';
import { Vital } from './vital.js';

/* 环境光里已经有平均雪地反照，这里按脚下是否晒到太阳修正：进了山影、云影就暗下来 */
const BOUNCE = THREE.ShaderChunk.lights_fragment_end + /* glsl */`
  #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  { float gs = min( terrainSun( vWp ), 1. ) * cloudSun( vWp ), dn = .5 - .5 * wNg.y; vec3 sb = .86 * uSunCol * max( uSunDir.y, 0. ) * mix( -.42, .40, gs ); reflectedLight.indirectDiffuse += max( sb * dn * BRDF_Lambert( material.diffuseColor ), -reflectedLight.indirectDiffuse * .8 ); reflectedLight.indirectDiffuse += uFill * uSunCol * ( .55 + .45 * wNg.y ) * BRDF_Lambert( material.diffuseColor + .012 ); }
  #endif`;
/* 第一人称的手臂：挡到视线时整条往画面下沿压，布料保持完整，不淡出、不打网点；只挪画出来的样子，影子和动作不变。
   uArm = 左肩 左肘 左手 右肩 右肘 右手（相对人物原点），uArmO 两条手臂各挪多少。衣服里侧不画 */
const ARMF = /* glsl */`uniform vec3 uArm[6]; vec2 armD(vec3 p, vec3 s, vec3 e, vec3 h){ vec3 u = e - s, w = (h - e) * 1.9; float a = clamp(dot(p - s, u) / max(dot(u, u), 1e-4), 0., 1.), b = clamp(dot(p - e, w) / max(dot(w, w), 1e-4), 0., 1.), da = length(p - s - u * a), db = length(p - e - w * b); return da < db ? vec2(da, a) : vec2(db, 1.); }`;
const ARMV = /* glsl */`if (uNear > .5) { vec2 a = armD(transformed, uArm[0], uArm[1], uArm[2]), b = armD(transformed, uArm[3], uArm[4], uArm[5]); bool l = a.x < b.x; vec2 q = l ? a : b; float w = smoothstep(.26, .17, q.x) * smoothstep(.0, .75, q.y); transformed += uArmO[l ? 0 : 1] * w; vec3 v = transformed + modelMatrix[3].xyz - cameraPosition, f = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), s = v - f * dot(v, f); float d = length(v); /* 胸口、肩膀、衣领贴到眼前：往视线外侧推开，不切，免得留下碎条 */ transformed += normalize(s - vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * .02) * .34 * smoothstep(.50, .16, d) * smoothstep(-.30, .0, dot(v, f)); }`;
const NEAR = 'if (uNear > .5) { float d = length(vWp - cameraPosition); if (d < .10 || (!gl_FrontFacing && d < .95)) discard; }';
export const riderFill = () => ({ uFill: { value: 0 }, uNear: { value: 0 }, uArm: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -1e5, 0)) }, uArmO: { value: [new THREE.Vector3(), new THREE.Vector3()] } });
/* 装备页给人物补一点正面光，看得清颜色 */
export const FILL = riderFill();
/* 手臂要往下压多少米，才能整条留在画面下沿。a = 肩 肘 手（世界坐标），lim 手背最高到哪（-1 下沿，0 正中） */
export function armDrop(a, eye, fwd, up, tan, lim = -0.42) {
  let m = 0; const p = new THREE.Vector3(), one = (x, r, l) => { p.copy(x).sub(eye); const z = p.dot(fwd); if (z < 0.02 || p.length() > 1.2) return; m = Math.max(m, p.dot(up) + r - l * z * tan); }; const q = new THREE.Vector3();
  one(q.lerpVectors(a[0], a[1], 0.7), 0.075, lim - 0.35); one(a[1], 0.075, lim - 0.35); one(q.lerpVectors(a[1], a[2], 0.5), 0.065, lim - 0.18); one(a[2], 0.05, lim); one(q.lerpVectors(a[1], a[2], 1.45), 0.03, lim); return Math.min(0.6, m);
}
const FEET = { uFeet: { value: new THREE.Vector4(0, -1e5, 0, 0) }, uFeetDir: { value: new THREE.Vector4(0, -1, .11, .66) }, uBodyC: { value: new THREE.Vector3(0, -1e5, 0) } };
/* 板和身体挡住的天光：板按长方形贴地衰减，腿和躯干按球体立体角。只压环境光，阴天脚下才不会发飘 */
const CONTACT = /* glsl */`
  { vec3 q = vWp - uFeet.xyz; if ( dot( q, q ) < 9. ) { vec2 b = vec2( dot( q.xz, vec2( -uFeetDir.y, uFeetDir.x ) ), dot( q.xz, uFeetDir.xy ) ); vec2 e = max( abs( b ) - uFeetDir.zw, 0. ); float hh = max( uFeet.w, 0. ), o = .62 * exp( -dot( e, e ) / ( .010 + hh * hh * .8 ) ) / ( 1. + hh * hh * 22. ); vec3 c1 = mix( uFeet.xyz, uBodyC, .45 ) - vWp, c2 = uBodyC - vWp; float o1 = max( dot( Nw, normalize( c1 ) ), 0. ) * .055 / max( dot( c1, c1 ), .055 ), o2 = max( dot( Nw, normalize( c2 ) ), 0. ) * .10 / max( dot( c2, c2 ), .10 ); float k = ( 1. - o ) * ( 1. - min( .7, o1 ) ) * ( 1. - min( .6, o2 ) ); reflectedLight.indirectDiffuse *= k; reflectedLight.indirectSpecular *= k; } }`;
/* 要在雪面第一次编译之前调用 */
export function groundContact(W) { const m = W.ground && W.ground.mat; if (!m || m.userData.contact) return; m.userData.contact = true; const f = m.onBeforeCompile, k = m.customProgramCacheKey(); m.onBeforeCompile = (s, r) => { f.call(m, s, r); if (!/vec3 Nw\b/.test(s.fragmentShader) || !s.fragmentShader.includes('#include <aomap_fragment>')) return; Object.assign(s.uniforms, FEET); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform highp vec4 uFeet; uniform vec4 uFeetDir; uniform highp vec3 uBodyC;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + CONTACT); }; m.customProgramCacheKey = () => k + '+feet'; }

/* 人物材质的统一接法。玩家和教练走同一段代码、同一个名字，显卡上共用一套程序，教练第一次进画面不用现编；不同的只有 U 里的数 */
export function riderLit(mats, U) {
  for (const m of mats) if (m.isMeshStandardMaterial) { const k = m.customProgramCacheKey(); lit(m, { key: 'rider+' + k, uniforms: U, vpars: 'uniform float uNear; uniform vec3 uArmO[2];\n' + ARMF, after: (q) => { if (!q.vertexShader.includes('#include <project_vertex>')) throw new Error('人物材质改了，手臂下压接不上'); q.vertexShader = q.vertexShader.replace('#include <project_vertex>', ARMV + '\n#include <project_vertex>'); }, fpars: 'uniform float uFill, uNear;', f: { lights_fragment_end: BOUNCE, clipping_planes_fragment: '#include <clipping_planes_fragment>\n' + NEAR } }); }
}

export class RiderView {
  static async load({ renderer, quality, outfit }) { return new RiderView(await loadRider({ renderer, quality, outfit })); }
  constructor(rider) {
    this.rider = rider; this.vital = new Vital(); this.object3D = rider.object3D; this.pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }; this.snow = 0.05; this.wet = 0.1; this.env = { terrain: null, wind: { x: 0, y: 0, z: 0 }, snowfall: 0, snowOnBody: 0 }; this.fwd = new THREE.Vector3(); this.q = new THREE.Quaternion();
    riderLit(rider.mat.all, FILL);
    this.object3D.traverse((o) => { if (o.isMesh) { o.layers.enable(1); o.layers.enable(2); } });
  }
  /* 编译预热：所有档位的网格都摆出来 */
  showAll(on) { if (on) this.rider.lods.flat().forEach((m) => { m.visible = true; }); else this.rider._pickLod(true); }
  setView(v) { this.rider.setView(v); }
  /* look：玩家在看哪儿 {yaw 右正, pitch 上正, w}，已经限过角度，两种视角都给 */
  update(dt, st, T, w, look = null) {
    const e = this.env; e.look = look; e.terrain = T; e.wind.x = w.windX; e.wind.z = w.windZ; e.snowfall = w.snowfall;
    /* 身上的雪：降雪、滑粉雪时慢慢积，摔倒立刻沾一身，晴天滑着滑着抖掉；化掉的雪留下潮气 */
    const sp = st.speed || 0, pen = Math.min(1, Math.max(0, st.penetration || 0) * 4), crash = st.mode === 'crash', want = Math.min(0.62, 0.05 + 0.36 * w.snowfall + 0.24 * pen * Math.min(1, sp / 10)); if (crash) this.snow = Math.min(0.5, this.snow + dt * 0.5 * Math.min(1, sp / 4)); else this.snow += (want - this.snow) * (1 - Math.exp(-dt * (want > this.snow ? 0.02 + 0.10 * w.snowfall + 0.05 * pen : 0.03 + 0.03 * Math.min(1, sp / 12)))); e.snowOnBody = this.snow; const wt = Math.min(0.8, 0.08 + 0.35 * w.snowfall + 0.7 * this.snow); this.wet += (wt - this.wet) * (1 - Math.exp(-dt * (wt > this.wet ? 0.06 : 0.01))); e.wet = this.wet;
    this.vital.step(dt, st, w); e.fatigue = this.vital.fatigue; e.cold = this.vital.cold; this.rider.update(dt, st, e); const p = st.pos, q = st.quat; this.fwd.set(0, 0, -1).applyQuaternion(this.q.set(q.x, q.y, q.z, q.w)); const l = Math.hypot(this.fwd.x, this.fwd.z) || 1; FEET.uFeetDir.value.set(this.fwd.x / l, this.fwd.z / l, 0.11, 0.66); FEET.uFeet.value.set(p.x, p.y, p.z, st.mode === 'lift' || st.mode === 'crash' ? 3 : Math.max(0, p.y - T.height(p.x, p.z)));
    if (st.mode === 'hike') { /* 步行：影子落在两只靴子之间，抬起来的脚不算 */ const [[a], [b]] = this.feet(), ha = a.y - T.height(a.x, a.z), hb = b.y - T.height(b.x, b.z), k = Math.min(1, Math.max(0, 0.5 + (ha - hb) * 4)), dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, x = a.x + dx * k, z = a.z + dz * k, lone = Math.abs(k - 0.5) * 2; FEET.uFeet.value.set(x, T.height(x, z), z, Math.max(0, Math.min(ha, hb) - 0.13)); FEET.uFeetDir.value.set(dx / d, dz / d, 0.07 + 0.03 * lone, (d / 2) * (1 - lone) + 0.10); } const c = st.com || p; FEET.uBodyC.value.set(c.x, c.y + 0.12, c.z);
  }
  /* look：玩家转头，yaw 向右为正、pitch 向上为正；返回的朝向已经包含它 */
  /* 两只脚的脚踝和脚尖，世界坐标 */
  feet() { const at = this._joints(); return [['footL', 'toeL'], ['footR', 'toeR']].map(([a, b]) => [at(a), at(b)]); }
  /* 第一人称镜头定下来之后调用：手臂挡到视线就往画面下沿压。摔倒时手可以多乱晃一点；玩家自己低头看时不躲 */
  arms(dt, cam, mode, down = 0, snap) {
    const at = this._joints(), U = FILL.uArm.value, O = FILL.uArmO.value, o = this.rider.object3D.position, f = cam.getWorldDirection(new THREE.Vector3()), u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), tan = Math.tan(cam.fov * 0.00872665), lim = (mode === 'crash' || mode === 'getup' ? 0.1 : -0.42) + 1.2 * Math.max(0, down - 0.15); this.drop ||= [0, 0];
    ['L', 'R'].forEach((s, i) => { const a = ['upperarm', 'forearm', 'hand'].map((n) => at(n + s)), want = armDrop(a, cam.position, f, u, tan, lim), h = this.drop[i]; this.drop[i] = snap ? want : h + (want - h) * (1 - Math.exp(-dt * (want > h ? 26 : 6))); O[i].copy(u).multiplyScalar(-this.drop[i]); a.forEach((p, j) => U[i * 3 + j].copy(p).sub(o)); });
  }
  _joints() { const R = this.rider, B = new THREE.Matrix4(), M = R.object3D.matrixWorld; R.object3D.updateMatrixWorld(); const at = (n) => { const i = R.rig.names.indexOf(n), h = R.rig.heads[i]; return new THREE.Vector3(h[0], h[1], h[2]).applyMatrix4(B.fromArray(R.skeleton.boneMatrices, i * 16)).applyMatrix4(M); }; return at; }
  head(yaw = 0, pitch = 0) { this.lk ||= {}; this.lk.yaw = -yaw; this.lk.pitch = pitch; return this.rider.getHeadPose(this.pose, this.lk); }
  /* 换地点、换场景时从干净的衣服开始 */
  clean() { this.vital.reset(); this.snow = 0.05; this.wet = 0.1; this.rider.crashSnow = 0; this.rider.snowInit = this.rider.wetInit = false; this.rider.wetAcc = 0; }
  dispose() { this.rider.dispose(); }
}
