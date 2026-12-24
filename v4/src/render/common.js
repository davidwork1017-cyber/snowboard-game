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
  uTSun: { value: null }, uCsmMap: { value: null }, uCsm: { value: new V4(1, 1, 1, 1) }, // uTSun：rg 近处 6 km、ba 全图 24 km；uCsmMap：级联图集，uCsm.xy 横竖几格
  uAmb: { value: new V3(1, 1, 1) }, uSnowAmt: { value: 1 },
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
uniform highp sampler2D uTSun; uniform highp sampler3D uCloudN; uniform vec4 uCloudP; uniform vec4 uCsm;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform highp mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ]; uniform highp sampler2DShadow uCsmMap;
#endif
float terrainSun(vec3 p){ // 全图地形阴影：贴图存「影子顶面高度」和半影宽
  vec2 a = p.xz / 6144. + .5; vec2 s = (max(abs(p.x), abs(p.z)) < 3060.) ? texture2D(uTSun, a).rg : texture2D(uTSun, p.xz / 24576. + .5).ba; return smoothstep(-s.g, s.g, p.y - s.r + s.g * .35); }
float cloudSun(vec3 p){ if (uCloudP.z < .02) return 1.; vec2 q = (p.xz + uSunDir.xz / max(uSunDir.y, .08) * (uCloudP.w - p.y) + uCloudP.xy) / 7200.; float n = textureLod(uCloudN, vec3(q, .31), 0.).r * .72 + textureLod(uCloudN, vec3(q * 3.1, .7), 0.).g * .28; return mix(1., .16, smoothstep(1. - uCloudP.z * .92, 1.16 - uCloudP.z * .92, n)); }
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
/* 固定五点，每点用硬件双线性比较，半影连续；四角离中心不超过 .77 个阴影像素，再远小亮斑会裂成几个。引擎自带的那版每个像素随机转角取五点，壁面上的半影会变成规则的细网点 */
float csmPcf(vec4 c, float bias, float rad, vec2 size){ vec3 k = c.xyz / c.w; k.z += bias; if (k.z > 1.) return 1.; vec2 o = min(.42 * rad, .77) / size; return .28 * texture(uCsmMap, k) + .18 * (texture(uCsmMap, vec3(k.xy + o * vec2(-1., -.6), k.z)) + texture(uCsmMap, vec3(k.xy + o * vec2(.6, -1.), k.z)) + texture(uCsmMap, vec3(k.xy + o * vec2(1., .6), k.z)) + texture(uCsmMap, vec3(k.xy + o * vec2(-.6, 1.), k.z))); }
float csmShadow(vec3 p, vec3 n, float vd){
  n *= 1. + 2.5 * (1. - abs(dot(n, uSunDir))); /* 光擦着面过时多抬一点，免得自己给自己投影 */
  float s = 1.; vec3 q; vec4 c; float fade = 1.; bool done = false;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    if (!done) { c = directionalShadowMatrix[ i ] * vec4(p + n * directionalLightShadows[ i ].shadowNormalBias, 1.); q = abs(c.xyz - .5); if (max(q.x, q.y) < .492 && q.z < .5) { s = csmPcf( vec4( ( c.xy + vec2( mod( float( UNROLLED_LOOP_INDEX ), uCsm.x ), floor( float( UNROLLED_LOOP_INDEX ) / uCsm.x ) ) ) / uCsm.xy, c.zw ), directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, directionalLightShadows[ i ].shadowMapSize * uCsm.xy ); done = true; if (UNROLLED_LOOP_INDEX == NUM_DIR_LIGHT_SHADOWS - 1) s = mix(s, 1., smoothstep(.40, .49, max(q.x, q.y))); } }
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
      .replace('#include <shadowmap_pars_fragment>', THREE.ShaderChunk.shadowmap_pars_fragment.replace(/varying vec4 vDirectionalShadowCoord[^;]*;/, '').replace(/uniform sampler2D(Shadow)? directionalShadowMap[^;]*;/g, '') + SHADOW_GLSL + (h.fpars2 || ''))
      .replace('#include <lights_fragment_begin>', LFB.slice(0, A0) + SUN_LIGHT.replace('SUN_HOOK', h.sun || '') + LFB.slice(A1))
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = clamp( aerial( gl_FragColor.rgb, vWp ), 0., 6e4 ); /* 真显卡上个别像素算出 NaN 会被泛光扩成一片黑，在这里截住 */');
    for (const k in h.f || {}) f = f.replace(k.startsWith('#') ? k : `#include <${k}>`, h.f[k]);
    s.fragmentShader = f; if (h.after) h.after(s);
  };
  const key = h.key || 'lit'; if (!mat.name && !key.startsWith('rim:')) mat.name = key; /* 报错时看得出是哪种材质 */ mat.customProgramCacheKey = () => key; return mat;
}
/* 高光的预积分表换成拟合公式，省一个采样器（只给采样器吃紧的地面用；和查表比，掠射项均方根误差 0.003）。用法 lit(m, { after: dfgFit }) */
const DFG = `vec2 dfgAt(vec2 q){ float r = clamp(q.x, .05, 1.), v = clamp(q.y, 0., 1.); vec4 R = vec4(1., r, r * r, r * r * r), V = vec4(1., v, v * v, v * v * v);
  const mat4 A = mat4(-0.1331, 5.2894, -8.1508, 3.9767, 2.3762, -16.8899, 34.7861, -19.8961, -1.1559, 14.7349, -43.2237, 28.4229, -0.2474, -4.4580, 18.0092, -13.1675);
  const mat4 B = mat4(.2234, -1.4395, 2.4907, -1.2940, -.2654, 5.8330, -13.1623, 7.7496, .9823, -13.0481, 28.0995, -16.3614, -1.1219, 9.4970, -18.7001, 10.5252);
  float b = dot(V * B, R) + exp(-9. * v) * (.8123 + 7.8843 * v + r * (-2.7157 - 23.6245 * v) + r * r * (2.1227 + 17.1101 * v)); return clamp(vec2(dot(V * A, R), b), 0., 1.); }
`;
export function dfgFit(s) { s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment).replace('uniform sampler2D dfgLUT;', DFG).replace(/textureLod\( dfgLUT, (vec2\([^)]*\)), 0\.0 \)\.rg/g, 'dfgAt( $1 )'); }
/* 逆光时人物边缘的一圈亮边：只在背对太阳的观察方向出现 */
const RIM = '\n { vec3 Vr = normalize( uCam - vWp ), Nr = transformNormalByInverseViewMatrix( normal, viewMatrix ); float b = pow( max( dot( -Vr, uSunDir ), 0. ), 2. ), e = pow( 1. - max( dot( Nr, Vr ), 0. ), 3.5 ); reflectedLight.directSpecular += uSunCol * gSun * b * e * .20 * smoothstep( -.35, .35, dot( Nr, uSunDir ) ); }\n';
export function adoptLit(root) { root.traverse((o) => { if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial && !m.userData.lit) { const c = m.onBeforeCompile, k = m.customProgramCacheKey; lit(m, { f: { lights_fragment_end: THREE.ShaderChunk.lights_fragment_end + RIM }, key: 'rim:' + (c && c.toString().length > 40 ? k.call(m) : '') }); } }); }

/* 全屏三角形 pass */
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
export const FS_VERT = 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4( position.xy, 0., 1. ); }';
/* 只画一个全屏面、不在主场景里的着色器。创建时登记，世界建好后一次全交给显卡在后台编，第一次用之前由闸门等齐；一个个用到时才编，每个都要停下来等。
   登记 { scene, screen }：screen 表示直接画到屏幕上，程序和画到贴图的不是同一个；skip 表示这档画质用不到 */
export const ONCE = [];
let one = null; export function submitOnce(r) { one ||= rt(1, 1); const t = r.getRenderTarget(); for (const p of ONCE.splice(0)) { if (p.skip) continue; r.setRenderTarget(p.screen ? null : one); r.compile(p.scene, cam); } r.setRenderTarget(t); }
/* 给不经过 Pass 的材质用 */
export const once = (mat, screen = false) => { const scene = new THREE.Scene(), m = new THREE.Mesh(tri, mat); m.frustumCulled = false; scene.add(m); ONCE.push({ scene, screen }); };
export class Pass {
  constructor(frag, uniforms = {}, opt = {}) { this.u = uniforms; this.mat = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: 'varying vec2 vUv;\n' + frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...opt }); this.mesh = new THREE.Mesh(tri, this.mat); this.mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.mesh); ONCE.push(this); }
  render(r, target, clear = false) { const a = r.autoClear, t = r.getRenderTarget(); r.autoClear = clear; r.setRenderTarget(target); r.render(this.scene, cam); r.autoClear = a; r.setRenderTarget(t); }
  dispose() { this.mat.dispose(); }
}
/* HDR 画面用的紧凑格式：每像素 4 字节（R11G11B10），没有透明通道 */
/* 浮点渲染目标的支持情况，createWorld 最先调一次。没有 EXT_color_buffer_float 时 HDR 画面退到半浮点 RGBA16F；没有 OES_texture_float_linear 时太阳阴影退到半浮点；两种都渲染不了就抛错，走「打不开 3D 画面」 */
export const CAP = { float: true, linear: true };
export function caps(r) { const e = (n) => !!r.extensions.get(n); CAP.float = e('EXT_color_buffer_float'); CAP.linear = e('OES_texture_float_linear'); if (!CAP.float && !e('EXT_color_buffer_half_float')) throw new Error('显卡不能渲染到浮点贴图'); return CAP; }
export const hdr = (w, h, o = {}) => { if (!CAP.float) return rt(w, h, o); const t = rt(w, h, { format: THREE.RGBFormat, ...o }); t.texture.internalFormat = 'R11F_G11F_B10F'; return t; };
/* 数组贴图渲染目标：setRenderTarget(t, 第几层) */
export const rtArray = (w, h, n, o = {}) => new THREE.WebGLArrayRenderTarget(w, h, n, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
export const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
