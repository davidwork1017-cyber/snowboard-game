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
/* 第一人称的手臂：挡到视线时整条绕肩膀往下转，布料不变形，不淡出、不打网点；只挪画出来的样子，影子和动作不变。
   uArm = 左肩 右肩（相对人物原点），uArmQ 两条手臂各转多少。衣服里侧不画 */
const ARMF = /* glsl */`uniform vec3 uArm[2]; uniform vec4 uArmQ[2];`;
export const ARMV = /* glsl */`
  #ifdef USE_SKINNING
  /* 哪些布跟着手臂走，看蒙皮：骨骼 11–30 是左臂，39–58 是右臂。按离手臂多近来算，会把贴着手臂的外套下摆一起拽下去 */
  if (uNear > .5) { float aL = dot(skinWeight, step(10.5, skinIndex) * step(skinIndex, vec4(30.5))), aR = dot(skinWeight, step(38.5, skinIndex) * step(skinIndex, vec4(58.5))); bool l = aL > aR; vec4 q = uArmQ[l ? 0 : 1]; vec3 r = transformed - uArm[l ? 0 : 1]; transformed += 2. * cross(q.xyz, cross(q.xyz, r) + q.w * r) * max(aL, aR); }
  #endif`;
const NEAR = 'if (uNear > .5) { float d = length(vWp - cameraPosition); if (d < .10 || (!gl_FrontFacing && d < .95)) discard; }';
export const riderFill = () => ({ uFill: { value: 0 }, uNear: { value: 0 }, uArm: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uArmQ: { value: [new THREE.Quaternion(), new THREE.Quaternion()] } });
/* 装备页给人物补一点正面光，看得清颜色 */
export const FILL = riderFill();
/* 第一人称的眼睛从头的位置沿视线往前、往上让开多少米：身体整个留在镜头后面，衣服就不用压也不用推，不会变形 */
const LEAN = { fwd: 0.24, up: 0.18, tall: 1.66 }; // tall：站直时眼睛离脚底最多多高，不然像踩高跷
/* 第一人称里身体和手臂最高到画面哪里：-1 下沿，0 正中。hold 是抓板、撑手的那只手，留在原处才看得出抓着板；loose 是摔倒 */
const CEIL = { body: -0.82, arm: -0.75, hold: 0.1, loose: -0.1 };
/* 手臂绕肩膀转 q 之后，最高的地方超出上限多少米，0 以下是没挡。a = 肩 肘 手（世界坐标），lim 手背最高到哪（-1 下沿，0 正中）；凑到眼前 0.2 米以内也算挡 */
const SAMPLE = [[0, 0.7, 0.075, -0.35], [0, 1, 0.075, -0.35], [1, 0.5, 0.065, -0.18], [1, 1, 0.05, 0], [1, 1.45, 0.03, 0], [1, 1.75, 0.035, 0]], p0 = new THREE.Vector3(), q0 = new THREE.Quaternion();
export function armOver(a, eye, fwd, up, tan, lim, q) {
  let m = -1; for (const [k, t, rad, dl] of SAMPLE) { p0.lerpVectors(a[k], a[k + 1], t).sub(a[0]).applyQuaternion(q).add(a[0]).sub(eye); const z = p0.dot(fwd), l = p0.length(), h = p0.dot(up) + rad; if (l > 1.2 || z < -0.12) continue; if (z > 0.02) m = Math.max(m, h - (lim + dl) * z * tan); if (l < 0.2 && h > -0.05) m = Math.max(m, 0.2 - l); } return m;
}
/* 要转多少才不挡：朝画面下方偏后转，那边是身体，藏得住。够了就停，躲不开时取挡得最少的角度 */
export function armTurn(a, eye, fwd, up, tan, lim, out = new THREE.Quaternion()) {
  const d = a[2].clone().sub(a[0]), to = up.clone().negate().addScaledVector(fwd, -0.7), ax = new THREE.Vector3().crossVectors(d, to), full = d.angleTo(to); if (ax.length() < 1e-3 * d.length()) return out.identity(); ax.normalize();
  let th = 0, m = armOver(a, eye, fwd, up, tan, lim, q0.identity()); for (let i = 1; i <= 24 && m > 0; i++) { const t = full * i / 24, n = armOver(a, eye, fwd, up, tan, lim, q0.setFromAxisAngle(ax, t)); if (n < m) { th = t; m = n; } } return out.setFromAxisAngle(ax, th);
}
/* 身体挡进来时眼睛要再抬高多少米：躯干和膝盖都落到上限线以下 */
const TRUNK = [['hips', 0.15, 0], ['spine3', 0.15, 0], ['chest', 0.14, 0], ['shinL', 0.09, 0.3], ['shinR', 0.09, 0.3]];
const LEGS = ['hips', 'chest', 'thighL', 'thighR', 'shinL', 'shinR'];
/* 低头看抓板时，眼睛离腿和躯干至少留 far 米：从每一处推开多少，合起来 */
function eyeAway(at, eye, far, out) { out.set(0, 0, 0); const P = LEGS.map((n) => at(n)); P.push(P[2].clone().lerp(P[4], 0.5), P[3].clone().lerp(P[5], 0.5)); for (const p of P) { p0.copy(eye).sub(p); const l = p0.length() || 1; if (l < far) out.addScaledVector(p0, (far - l) / l); } return out; }
function eyeRise(at, eye, fwd, up, tan, lim) { let m = 0; for (const [n, rad, dl] of TRUNK) { const p = at(n).sub(eye), z = p.dot(fwd); if (z < 0.02 || p.length() > 0.9) continue; m = Math.max(m, p.dot(up) + rad - (lim + dl) * z * tan); } return m; }
const FEET = { uFeet: { value: new THREE.Vector4(0, -1e5, 0, 0) }, uFeetDir: { value: new THREE.Vector4(0, -1, .11, .66) }, uBodyC: { value: new THREE.Vector3(0, -1e5, 0) } };
/* 板和身体挡住的天光：板按长方形贴地衰减，腿和躯干按球体立体角。只压环境光，阴天脚下才不会发飘 */
const CONTACT = /* glsl */`
  { vec3 q = vWp - uFeet.xyz; if ( dot( q, q ) < 9. ) { vec2 b = vec2( dot( q.xz, vec2( -uFeetDir.y, uFeetDir.x ) ), dot( q.xz, uFeetDir.xy ) ); vec2 e = max( abs( b ) - uFeetDir.zw, 0. ); float hh = max( uFeet.w, 0. ), o = .62 * exp( -dot( e, e ) / ( .010 + hh * hh * .8 ) ) / ( 1. + hh * hh * 22. ); vec3 c1 = mix( uFeet.xyz, uBodyC, .45 ) - vWp, c2 = uBodyC - vWp; float o1 = max( dot( Nw, normalize( c1 ) ), 0. ) * .055 / max( dot( c1, c1 ), .055 ), o2 = max( dot( Nw, normalize( c2 ) ), 0. ) * .10 / max( dot( c2, c2 ), .10 ); float k = ( 1. - o ) * ( 1. - min( .7, o1 ) ) * ( 1. - min( .6, o2 ) ); reflectedLight.indirectDiffuse *= k; reflectedLight.indirectSpecular *= k; } }`;
/* 要在雪面第一次编译之前调用 */
export function groundContact(W) { const m = W.ground && W.ground.mat; if (!m || m.userData.contact) return; m.userData.contact = true; const f = m.onBeforeCompile, k = m.customProgramCacheKey(); m.onBeforeCompile = (s, r) => { f.call(m, s, r); if (!/vec3 Nw\b/.test(s.fragmentShader) || !s.fragmentShader.includes('#include <aomap_fragment>')) return; Object.assign(s.uniforms, FEET); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform highp vec4 uFeet; uniform vec4 uFeetDir; uniform highp vec3 uBodyC;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + CONTACT); }; m.customProgramCacheKey = () => k + '+feet'; }

/* 人物材质的统一接法。玩家和教练走同一段代码、同一个名字，显卡上共用一套程序，教练第一次进画面不用现编；不同的只有 U 里的数 */
export function riderLit(mats, U) {
  for (const m of mats) if (m.isMeshStandardMaterial) { const k = m.customProgramCacheKey(); lit(m, { key: 'rider+' + k, uniforms: U, vpars: 'uniform float uNear;\n' + ARMF, after: (q) => { if (!q.vertexShader.includes('#include <project_vertex>')) throw new Error('人物材质改了，手臂转开接不上'); q.vertexShader = q.vertexShader.replace('#include <project_vertex>', ARMV + '\n#include <project_vertex>'); }, fpars: 'uniform float uFill, uNear;', f: { lights_fragment_end: BOUNCE, clipping_planes_fragment: '#include <clipping_planes_fragment>\n' + NEAR } }); }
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
  /* 切视角时把第一人称攒下的状态清掉，免得一开始带着上次的偏移 */
  setView(v) { this.rider.setView(v); this.view_ = this.rise = this.away = this.see = this.turn = this.ceil = null; }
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
    this._aim(dt, cam, mode, down, snap); const at = this._joints(), U = FILL.uArm.value, O = FILL.uArmQ.value, o = this.rider.object3D.position, f = cam.getWorldDirection(new THREE.Vector3()), u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), tan = Math.tan(cam.fov * 0.00872665), loose = mode === 'crash' || mode === 'getup', see = 1.2 * Math.max(0, down - 0.15), hold = this.rider.reach?.() || [0, 0]; (this.view_ ||= { f: new THREE.Vector3(), u: new THREE.Vector3() }).f.copy(f); this.view_.u.copy(u); { const e = this.rise ||= { x: 0, v: 0 }, w = 16, was = e.x, need = snap ? 0 : Math.min(0.35, was + eyeRise(at, cam.position, f, u, tan, Math.min(0.3, CEIL.body + see * 4)) - 0.02 * (was > 0)); e.v += (w * w * (Math.max(0, need, mode === 'ride' ? 0.25 * Math.max(...hold) * (1 - this.see.x) : 0) - e.x) - 2 * w * e.v) * Math.min(dt, 0.03); e.x = Math.max(0, e.x + e.v * Math.min(dt, 0.03)); if (snap) e.x = e.v = 0; } { const o_ = this.away ||= { x: new THREE.Vector3(), v: new THREE.Vector3(), g: new THREE.Vector3() }, w = 16, t = Math.min(dt, 0.03); if (this.see.x > 0.01) eyeAway(at, p0.copy(cam.position).sub(o_.x).clone(), 0.85, o_.g).multiplyScalar(this.see.x).clampLength(0, 0.6); else o_.g.set(0, 0, 0); if (snap) { o_.x.set(0, 0, 0); o_.v.set(0, 0, 0); } o_.v.addScaledVector(o_.g.sub(o_.x).multiplyScalar(w * w).addScaledVector(o_.v, -2 * w), t); o_.x.addScaledVector(o_.v, t); } this.turn ||= [new THREE.Quaternion(), new THREE.Quaternion()]; this.ceil ||= [0, 0];
    const ease = (h, want, up, dn) => (snap ? want : h + (want - h) * (1 - Math.exp(-dt * (want > h ? up : dn)))); hold.forEach((h, i) => { this.ceil[i] = ease(this.ceil[i], loose ? CEIL.loose : CEIL.arm + (CEIL.hold - CEIL.arm) * h, 6, 14); });
    ['L', 'R'].forEach((s, i) => { const a = ['upperarm', 'forearm', 'hand'].map((n) => at(n + s)), lim = this.ceil[i] + see * 0.4 + 2 * this.see.x * hold[i], want = armTurn(a, cam.position, f, u, tan, lim).slerp(q0.identity(), this.see.x), h = this.turn[i], big = (q) => Math.acos(Math.min(1, Math.abs(q.w))), k = snap ? 1 : 1 - Math.exp(-dt * (big(want) > big(h) || this.see.x > 0.02 || armOver(a, cam.position, f, u, tan, lim, h) > 0 ? 120 : 6)); h.slerp(want, k); O[i].copy(h); U[i].copy(a[0]).sub(o); });
  }
  /* 抓着板低头看：板在身子正下方，脖子低到头也看不到，所以头再朝那只手转过去，让手和板边进画面。this.see 是转过去的程度 */
  _aim(dt, cam, mode, down, snap) {
    const h = this.rider.reach?.() || [0, 0], i = h[0] >= h[1] ? 0 : 1, k = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }, want = mode === 'air' ? k(h[i] * 1.6 - 0.6) * k((down - 0.03) / 0.06) : 0, e = this.see ||= { x: 0, v: 0, d: new THREE.Vector3(0, 0, -1), q: new THREE.Quaternion() }, w = 15, t = Math.min(dt, 0.03);
    if (snap) { e.x = e.v = 0; e.q.identity(); } e.v += (w * w * (want - e.x) - 2 * w * e.v) * t; e.x = Math.min(1, Math.max(0, e.x + e.v * t)); if (h[i] > 0.05 && mode === 'air') cam.worldToLocal(e.d.copy(this._joints()('hand' + 'LR'[i]))).normalize();
    /* 全在镜头自己的坐标里算，人翻转时不会跟着甩；每秒最多转 5 弧度 */
    const off = Math.acos(Math.min(1, Math.max(-1, -e.d.z))), a = e.x * Math.min(1.5, Math.max(0, off - 0.5)), ax = new THREE.Vector3(e.d.y, -e.d.x, 0), to = new THREE.Quaternion(); if (ax.length() > 0.05) to.setFromAxisAngle(ax.normalize(), a); e.q.rotateTowards(to, 5 * dt); if (Math.abs(e.q.w) > 0.9999999) return; cam.quaternion.multiply(e.q); cam.updateMatrixWorld();
  }
  _joints() { const R = this.rider, B = new THREE.Matrix4(), M = R.object3D.matrixWorld; R.object3D.updateMatrixWorld(); const at = (n) => { const i = R.rig.names.indexOf(n), h = R.rig.heads[i]; return new THREE.Vector3(h[0], h[1], h[2]).applyMatrix4(B.fromArray(R.skeleton.boneMatrices, i * 16)).applyMatrix4(M); }; return at; }
  head(yaw = 0, pitch = 0) { this.lk ||= {}; this.lk.yaw = -yaw; this.lk.pitch = pitch; const o = this.rider.getHeadPose(this.pose, this.lk), v = this.view_ ||= { f: new THREE.Vector3(0, 0, -1).applyQuaternion(o.quat), u: new THREE.Vector3(0, 1, 0).applyQuaternion(o.quat) }, see = this.see ? this.see.x : 0; o.pos.addScaledVector(v.f, LEAN.fwd * (1 - see)).addScaledVector(v.u, Math.min(Math.max(0, LEAN.tall - o.pos.distanceTo(this.object3D.position)), LEAN.up + 0.18 * see + (this.rise ? this.rise.x : 0))); if (this.away) o.pos.add(this.away.x); return o; }
  /* 换地点、换场景时从干净的衣服开始 */
  clean() { this.vital.reset(); this.snow = 0.05; this.wet = 0.1; this.rider.crashSnow = 0; this.rider.snowInit = this.rider.wetInit = false; this.rider.wetAcc = 0; }
  dispose() { this.rider.dispose(); }
}
