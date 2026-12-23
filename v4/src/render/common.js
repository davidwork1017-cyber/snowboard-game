/* 所有受光材质共用的 uniform 与 GLSL：单一太阳 + 级联阴影 + 全图地形阴影 + 云影 + 空气透视。
   用法：lit(material, { vert, frag... }) 或 adoptLit(object3D)（给人物等外来模型用）。 */
import * as THREE from 'three';
const V3 = THREE.Vector3, V4 = THREE.Vector4;
export const G = { // 全局 uniform，引用共享
  uNight: { value: 0 }, uLamp: { value: Array.from({ length: 12 }, () => new V4(0, 0, 0, 0)) }, // 夜晚 0..1；最近的 12 盏灯 xyz、强度
  uSpr: { value: Array.from({ length: 8 }, () => new V4(0, 0, 1, 0)) }, // 雪幕在雪面上的影子：xz、半径、浓度
  uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) }, uSunDir: { value: new V3(0, 1, 0) }, uSunCol: { value: new V3(1, 1, 1) },
  uCam: { value: new V3() }, uSkyLut: { value: null }, uCloudN: { value: null }, uCloudP: { value: new V4(0, 0, 0, 0) }, // 偏移 xz、覆盖率、云底
  uHaze: { value: new V4(1e-5, 1200, 0, 60) }, // 霾密度、标高、雾密度、雾层厚
  uFogCol: { value: new V4(1, 1, 1, 0) }, // 均匀天光色与混合
  uTSun: { value: null }, uTSunFar: { value: null }, uCsm: { value: new V4(0, 0, 0, 0) }, uAmb: { value: new V3(1, 1, 1) }, uSnowAmt: { value: 1 },
  uRay: { value: 1.6 }, uGround: { value: new V3(.5, .5, .5) },
};
export const NCASC = 3;
export const COMMON_GLSL = /* glsl */`
uniform highp vec3 uCam; uniform vec3 uSunDir, uSunCol, uGround; uniform sampler2D uSkyLut; uniform highp vec4 uHaze; uniform vec4 uFogCol; uniform float uRay; uniform highp float uTime;
vec2 skyUv(vec3 d){ float e = asin(clamp(d.y, -1., 1.)) / 1.5707963; return vec2(atan(d.x, -d.z) * .15915494 + .5, .5 + .5 * sign(e) * sqrt(abs(e))); }
vec3 skyLut(vec3 d){ return textureLod(uSkyLut, skyUv(d), 0.).rgb; }
float layerOD(float y0, float y1, float H){ float a = (y1 - y0) / H; float e0 = exp(-clamp(y0 / H, -3., 40.)); return abs(a) < 1e-3 ? e0 : e0 * (1. - exp(-clamp(a, -30., 40.))) / a; }
/* 空气透视：返回透过率，inscatter 写进 air */
vec3 airT(vec3 p, out vec3 air){
  vec3 v = p - uCam; float d = length(v); vec3 dir = v / max(d, 1e-3); float y0 = uCam.y, y1 = p.y;
  vec3 tau = d * (vec3(5.8, 13.5, 33.1) * 1e-6 * uRay * layerOD(y0, y1, 8000.) + uHaze.x * layerOD(y0, y1, uHaze.y) + uHaze.z * layerOD(y0, y1, uHaze.w));
  vec3 T = exp(-tau); dir.y = max(dir.y, .012); vec3 L = skyLut(normalize(dir)); L = mix(L, uFogCol.rgb * (.82 + .18 * clamp(dir.y * 3. + .5, 0., 1.)), uFogCol.a); air = L * (1. - T); return T;
}
vec3 aerial(vec3 c, vec3 p){ vec3 a; vec3 T = airT(p, a); return c * T + a; }
`;
export const SHADOW_GLSL = /* glsl */`
uniform sampler2D uTSun, uTSunFar; uniform highp sampler3D uCloudN; uniform vec4 uCloudP; uniform vec4 uCsm;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform highp mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
#endif
float terrainSun(vec3 p){ // 全图地形阴影：贴图存「影子顶面高度」和半影宽
  vec2 a = p.xz / 6144. + .5; vec2 s = (max(abs(p.x), abs(p.z)) < 3060.) ? texture2D(uTSun, a).rg : texture2D(uTSunFar, p.xz / 24576. + .5).rg; return smoothstep(-s.g, s.g, p.y - s.r + s.g * .35); }
float cloudSun(vec3 p){ if (uCloudP.z < .02) return 1.; vec2 q = (p.xz + uSunDir.xz / max(uSunDir.y, .08) * (uCloudP.w - p.y) + uCloudP.xy) / 7200.; float n = textureLod(uCloudN, vec3(q, .31), 0.).r * .72 + textureLod(uCloudN, vec3(q * 3.1, .7), 0.).g * .28; return mix(1., .16, smoothstep(1. - uCloudP.z * .92, 1.16 - uCloudP.z * .92, n)); }
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
float csmShadow(vec3 p, vec3 n, float vd){
  float s = 1.; vec3 q; vec4 c; float fade = 1.; bool done = false;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    if (!done) { c = directionalShadowMatrix[ i ] * vec4(p + n * directionalLightShadows[ i ].shadowNormalBias, 1.); q = abs(c.xyz - .5); if (max(q.x, q.y) < .492 && q.z < .5) { s = getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, 1., directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, c ); done = true; if (UNROLLED_LOOP_INDEX == NUM_DIR_LIGHT_SHADOWS - 1) s = mix(s, 1., smoothstep(.40, .49, max(q.x, q.y))); } }
  }
  #pragma unroll_loop_end
  return s; }
#endif
float sunVis(vec3 p, vec3 n, float vd){ float s = min(1., terrainSun(p)) ; if (s > .001) s *= cloudSun(p);
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  if (receiveShadow && s > .001) s *= csmShadow(p, n, vd);
  #endif
  return s; }
`;
/* 把 three 的方向光循环换成「一个太阳」：第 0 盏灯给方向和颜色，其余只提供级联阴影 */
const LFB = THREE.ShaderChunk.lights_fragment_begin, A0 = LFB.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), A1 = LFB.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
const SUN_LIGHT = /* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  directLight.direction = directionalLights[ 0 ].direction; directLight.visible = true;
  vec3 wNg = transformNormalByInverseViewMatrix( normal, viewMatrix ); float gSun = sunVis( vWp, wNg, vViewPosition.z ); SUN_HOOK
  directLight.color = uSunCol * gSun;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
`;
export function lit(mat, h = {}) {
  if (mat.userData.lit) return mat; mat.userData.lit = true; const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    if (prev && !h.noPrev) prev.call(mat, s, r); for (const k in G) s.uniforms[k] = G[k]; if (h.uniforms) Object.assign(s.uniforms, h.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying highp vec3 vWp;\nuniform highp float uTime; uniform vec2 uWind;\n' + (h.vpars || ''))
      .replace('#include <shadowmap_pars_vertex>', '').replace('#include <shadowmap_vertex>', `
        { vec4 wq = vec4( transformed, 1.0 );
        #ifdef USE_BATCHING
          wq = batchingMatrix * wq;
        #endif
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq;
        #endif
        vWp = ( modelMatrix * wq ).xyz; } ` + (h.vend || ''));
    if (h.vnormal) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', h.vnormal);
    if (h.vbegin) s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', h.vbegin);
    let f = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying highp vec3 vWp;\n' + COMMON_GLSL + (h.fpars || ''))
      .replace('#include <shadowmap_pars_fragment>', THREE.ShaderChunk.shadowmap_pars_fragment.replace(/varying vec4 vDirectionalShadowCoord[^;]*;/, '') + SHADOW_GLSL + (h.fpars2 || ''))
      .replace('#include <lights_fragment_begin>', LFB.slice(0, A0) + SUN_LIGHT.replace('SUN_HOOK', h.sun || '') + LFB.slice(A1))
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = aerial( gl_FragColor.rgb, vWp );');
    for (const k in h.f || {}) f = f.replace(k.startsWith('#') ? k : `#include <${k}>`, h.f[k]);
    s.fragmentShader = f; if (h.after) h.after(s);
  };
  const key = h.key || 'lit'; mat.customProgramCacheKey = () => key; return mat;
}
/* 逆光时人物边缘的一圈亮边：只在背对太阳的观察方向出现 */
const RIM = '\n { vec3 Vr = normalize( uCam - vWp ), Nr = transformNormalByInverseViewMatrix( normal, viewMatrix ); float b = pow( max( dot( -Vr, uSunDir ), 0. ), 2. ), e = pow( 1. - max( dot( Nr, Vr ), 0. ), 3.5 ); reflectedLight.directSpecular += uSunCol * gSun * b * e * .20 * smoothstep( -.35, .35, dot( Nr, uSunDir ) ); }\n';
export function adoptLit(root) { root.traverse((o) => { if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial && !m.userData.lit) { const c = m.onBeforeCompile, k = m.customProgramCacheKey; lit(m, { f: { lights_fragment_end: THREE.ShaderChunk.lights_fragment_end + RIM }, key: 'rim:' + (c && c.toString().length > 40 ? k.call(m) : '') }); } }); }

/* 全屏三角形 pass */
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
export const FS_VERT = 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4( position.xy, 0., 1. ); }';
export class Pass {
  constructor(frag, uniforms = {}, opt = {}) { this.u = uniforms; this.mat = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: 'varying vec2 vUv;\n' + frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...opt }); this.mesh = new THREE.Mesh(tri, this.mat); this.mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.mesh); }
  render(r, target, clear = false) { const a = r.autoClear, t = r.getRenderTarget(); r.autoClear = clear; r.setRenderTarget(target); r.render(this.scene, cam); r.autoClear = a; r.setRenderTarget(t); }
  dispose() { this.mat.dispose(); }
}
/* HDR 画面用的紧凑格式：每像素 4 字节（R11G11B10），没有透明通道 */
export const hdr = (w, h, o = {}) => { const t = rt(w, h, { format: THREE.RGBFormat, ...o }); t.texture.internalFormat = 'R11F_G11F_B10F'; return t; };
export const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
