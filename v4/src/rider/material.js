/* 人物材质：在标准 PBR 上加布料褶皱混合、织纹、积雪、板的弯曲。全部走 onBeforeCompile，光照、阴影、雾沿用场景的设置。 */
import * as THREE from 'three';
import { detailTextures } from './detail.js';
import { COLS, ROWS } from './skirt.js';

const VERT_FLEX = /* glsl */`
#ifdef RIDER_CLOTH
attribute vec4 _delta; attribute vec4 _flexa; attribute vec4 _flexb; attribute vec4 _part; uniform vec4 uFlexA, uFlexB; uniform vec2 uArmLow; uniform float uTuck; uniform vec3 uSkirt[SK_N]; varying float vFx; varying vec4 vPart;
#endif
#ifdef RIDER_BOARD
uniform vec4 uBoard; // bend, twist, nose, tail
#ifdef RIDER_BINDING
attribute vec4 _flexa; uniform vec4 uBind; // 前、后固定器：绕盘心转多少，盘心在板上的 z
vec3 bindRot(vec3 v, float a){ float c = cos(a), s = sin(a); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
#endif
vec4 boardSC(float z){ float a = uBoard.y * z / .6, n = max(0., -z - .42), t = max(0., z - .42), dy = uBoard.x * z - 2. * uBoard.z * n + 2. * uBoard.w * t, th = -atan(dy); return vec4(sin(a), cos(a), sin(th), cos(th)); }
vec3 boardRot(vec3 v, vec4 s){ v = vec3(v.x * s.y - v.y * s.x, v.x * s.x + v.y * s.y, v.z); return vec3(v.x, v.y * s.w - v.z * s.z, v.y * s.z + v.z * s.w); }
float boardLift(float z){ float n = max(0., -z - .42), t = max(0., z - .42); return .5 * uBoard.x * z * z + uBoard.z * n * n + uBoard.w * t * t; }
float boardZ(vec3 p){
#ifdef RIDER_BINDING
 return _flexa.x > .5 ? uBind.y : uBind.w;
#else
 return p.z;
#endif
}
vec3 boardPos(vec3 p){ float z = boardZ(p);
#ifdef RIDER_BINDING
 { bool f = _flexa.x > .5; vec3 q = p; q.z -= f ? -STANCE : STANCE; p = bindRot(q, f ? uBind.x : uBind.z); p.z += z; }
#endif
 return boardRot(vec3(p.xy, p.z - z), boardSC(z)) + vec3(0., boardLift(z), z); }
#endif
varying vec3 vBind;
#ifdef RIDER_CLOTH
/* 下摆：从小布料网里取偏移（角度方向用三次样条，高度方向线性），见 skirt.js */
vec3 skRow(int j, float a){ float f = fract(a); int i = int(floor(a)), b = j * SK_C; vec3 p0 = uSkirt[b + (i + SK_C - 1) % SK_C], p1 = uSkirt[b + i % SK_C], p2 = uSkirt[b + (i + 1) % SK_C], p3 = uSkirt[b + (i + 2) % SK_C]; return p1 + .5 * f * (p2 - p0 + f * (2. * p0 - 5. * p1 + 4. * p2 - p3 + f * (3. * (p1 - p2) + p3 - p0))); }
vec3 skOff(float a, float v){ v = clamp(v, 0., float(SK_R - 1)); int j = min(int(v), SK_R - 2); return mix(skRow(j, a), skRow(j + 1, a), v - float(j)); }
float skW(vec3 p){ return smoothstep(1.02, .955, p.y) * step(_part.x, .5) * step(abs(p.x), .30); }
float skA(vec3 p){ return mod(atan(p.x, p.z) / 6.2831853 + 1., 1.) * float(SK_C); }
#endif
`;
const VERT_SKN = `#include <skinnormal_vertex>
#ifdef RIDER_CLOTH
{ float w = skW(position); if (w > 0.) { float a = skA(position), v = (1. - position.y) / .07, r = max(length(position.xz), .05), v0 = clamp(v - .5, 0., 2.); vec3 er = vec3(position.x, 0., position.z) / r, et = vec3(er.z, 0., -er.x), T1 = normalize(et * r * .6283185 + skOff(mod(a + 1., float(SK_C)), v) - skOff(mod(a + float(SK_C) - 1., float(SK_C)), v)), Y1 = normalize(vec3(0., .07, 0.) + skOff(a, v0) - skOff(a, v0 + 1.)), N0 = cross(T1, Y1), N1 = normalize(N0 + er * (.3 + 1.6 * max(0., .55 - dot(N0, er)))); vec3 n1 = dot(normal, et) * T1 + dot(normal, vec3(0., 1., 0.)) * Y1 + dot(normal, er) * N1; objectNormal = normalize(mix(objectNormal, mat3(getBoneMatrix(0.)) * n1, w)); } }
#endif
`, VERT_SK = `#include <skinning_vertex>
#ifdef RIDER_CLOTH
/* 立领让开下巴：在头骨坐标里把领子推到面罩外面，转头、低头时下巴不会从领子里顶出来 */
{ float w = smoothstep(1.47, 1.53, position.y) * step(_part.w, .5) * step(_part.x, .5) * step(abs(position.x), .16); if (w > 0.) { mat4 H = getBoneMatrix(HEAD_B); vec3 l = (transformed - H[3].xyz) * mat3(H); float o = .004 * step(_part.y, .5); vec2 q = vec2(l.x / (.082 + o), (l.z - .056) / (.116 + o)); float d = length(q), k = w * smoothstep(1.49, 1.535, l.y) * smoothstep(1.70, 1.64, l.y); if (d < 1. && k > 0.) { l.xz = mix(l.xz, vec2(0., .056) + (l.xz - vec2(0., .056)) / max(d, .2), k); transformed = mat3(H) * l + H[3].xyz; } } }
{ float w = skW(position); if (w > 0.) transformed = mix(transformed, (getBoneMatrix(0.) * vec4(position + skOff(skA(position), (1. - position.y) / .07), 1.)).xyz, w); }
#endif
`;
const VERT_NORMAL = `#include <beginnormal_vertex>
#ifdef RIDER_BOARD
#ifdef RIDER_BINDING
objectNormal = bindRot(objectNormal, _flexa.x > .5 ? uBind.x : uBind.z);
#endif
objectNormal = boardRot(objectNormal, boardSC(boardZ(position)));
#endif
`;
const VERT_POS = `#include <begin_vertex>
vBind = position;
#ifdef RIDER_CLOTH
vFx = clamp(dot(_flexa, uFlexA) + dot(_flexb, uFlexB), 0., 1.); vPart = _part; vFx *= 1. - skW(position); transformed += _delta.xyz * DELTA_SCALE * vFx; if (_part.x > .5) { transformed -= normal * mix(.026, .040, smoothstep(.0, .08, position.z)) * smoothstep(.79, .87, position.y); } // 裤子被外套盖住的那一截收进去一点。下摆的褶由布料网出，不叠深蹲那套法线和 AO
/* 袖口收到贴着手套，内衬压在里面，不再是空筒，也不翻出黑尖角 */
{ float sx = sign(position.x); vec3 v = vec3(abs(position.x), position.yz) - vec3(.37649, 1.22898, .0165); const vec3 u = vec3(.5063, -.4822, .7167); float a = dot(v, u); if (_part.x < .5 && a > .15 && a < .40 && abs(position.x) > .33) { vec3 q = v - u * a; float r0 = max(length(q), 1e-4), w = smoothstep(.17, .245, a), li = step(.5, _part.y), r1 = mix(.0520 + (r0 - .056) * .22, .0485, li); vec3 e = q / r0 * (mix(r0, min(r0, r1), w) - r0); transformed += vec3(e.x * sx, e.yz); vFx *= 1. - w; } }
/* 手臂放下时肩头布料会堆成方块，按放下的程度收回去 */
{ vec3 v = vec3(abs(position.x), position.yz) - vec3(.262, 1.452, .012); float a = position.x > 0. ? uArmLow.x : uArmLow.y; float mk = exp(-dot(v, v) / .0072) * step(_part.x, .5); vec3 d = normalize(vec3(abs(position.x), position.yz) - vec3(.17, 1.37, .015)); transformed -= vec3(d.x * sign(position.x), d.yz) * mk * a * .030; }
#ifndef RIDER_DEPTH
{ float b = uTuck * smoothstep(.93, 1.26, position.y) * (1. - clamp((_flexa.x + _flexa.y) * 1.2, 0., 1.)) * step(_part.x, .5) * step(_part.w, .5); transformed.z -= b * max(0., transformed.z + .015) * .74; float sy = uTuck * smoothstep(1.25, 1.43, position.y) * step(_part.x, .5); transformed.y -= .10 * sy; transformed.x -= .16 * sy * transformed.x; }
#endif
#endif
#ifdef RIDER_BOARD
transformed = boardPos(position);
#endif
`;
/* 下摆由布料网撑在裤子外面；这里只留一两厘米的深度余量，盖住网格分辨率以下的小穿插。帽子里衬同理 */
const VERT_PROJ = `#include <project_vertex>
#ifdef RIDER_CLOTH
{ vec3 vd = normalize(mvPosition.xyz); float bk = smoothstep(.0, .3, dot(normalize(transformedNormal), vd)), hem = skW(position), k = max(step(.5, _part.x) * smoothstep(.74, .84, position.y) * .036, hem * step(.5, _part.y) * .010); k = max(k, bk * step(.5, _part.y) * smoothstep(1.36, 1.42, position.y) * .030); if (k > 0.) { vec4 q = mvPosition; q.xyz *= 1. + k / max(length(q.xyz), .2); vec4 c = projectionMatrix * q; gl_Position.z = c.z / c.w * gl_Position.w; } }
#endif
`;
const FRAG_COMMON = /* glsl */`
varying vec3 vBind; uniform float uSnow, uFirst; uniform vec3 uEyeV; uniform sampler2D uOrm, uWeaveT, uCrinkT; vec3 rOrm; float rSnow = 0., rWet = 0., rDet = 0., rStrap = 0.;
#ifdef RIDER_CLOTH
varying float vFx; varying vec4 vPart; uniform vec3 uJa, uJb, uJc, uPa, uPb, uPc, uLining, uPat; uniform float uPattern, uWet;
#endif
#ifdef RIDER_GEAR
uniform vec3 uHelmet, uAccent, uHelmet2; uniform vec4 uHelmFin;
#endif
float rh(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y), mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
const FRAG_CLIP = /* glsl */`
#ifdef RIDER_CLOTH
if (vPart.x > .5 && vBind.y > mix(.965, .875, smoothstep(-.02, .05, vBind.z))) discard; // 被外套盖住的裤腰不画
#endif
#if defined(RIDER_CLOTH) || defined(RIDER_GEAR)
if (uFirst > .5) { vec3 rel = -vViewPosition - uEyeV; if (dot(rel, rel) < uFirst * uFirst * .01
#ifdef RIDER_CLOTH
 || vPart.w > .5 || (vBind.y > 1.47 && abs(vBind.x) < .14)
#endif
#ifdef RIDER_GEAR
 || vBind.y > 1.50
#endif
 ) discard; }
#endif
`;
const FRAG_COLOR = {
  cloth: /* glsl */`
rOrm = texture2D(uOrm, vMapUv).rgb; vec4 cm = texture2D(map, vMapUv); float lum = cm.r * 2., sm = smoothstep(.38, .62, cm.g), ac = smoothstep(.36, .64, cm.b), pt = smoothstep(.3, .7, vPart.x), li = smoothstep(.3, .7, vPart.y);
vec3 ca = uJa; if (uPattern > .5 && uPattern < 1.5) { float q = vBind.y * 5.2 + rn(vBind * 5.5 + 3.) * 2.6 + rn(vBind * 13.) * .7, fq = fwidth(q * 3.), l = abs(fract(q * 3.) - .5) * 2.; ca = mix(ca, uPat, smoothstep(.62 - fq, .62 + fq, l) * (1. - smoothstep(.6, 1.6, fq))); } else if (uPattern > 1.5) ca = mix(ca, uPat, smoothstep(1.0, 1.35, vBind.y + vBind.x * .3));
vec3 c = mix(mix(mix(ca, uPa, pt), mix(uJb, uPb, pt), sm), mix(uJc, uPc, pt), ac); c = mix(c, uLining, li); if (!gl_FrontFacing) c = uLining * (uFirst > .5 ? .25 : .6); diffuseColor.rgb = c * lum;
`,
  gear: /* glsl */`
rOrm = texture2D(uOrm, vMapUv).rgb; vec4 gm = texture2D(map, vMapUv); float g1 = smoothstep(.3, .6, texture2D(normalMap, vNormalMapUv).b), g2 = smoothstep(.35, .65, gm.a); vec3 hc = uHelmet; float hs = 0.;
#ifdef RIDER_GEAR
/* 头盔花色：1 中线双条，2 上下分色，3 等高线，4 细密斑点；y、z 相对盔心 */
if (g1 > .01 && uHelmFin.y > .5) { vec3 q = vBind - vec3(0., 1.700, .050); float fq = fwidth(q.x) + 1e-5; if (uHelmFin.y < 1.5) { float a = abs(q.x); hs = (1. - smoothstep(.0155 - fq, .0155 + fq, a)) * smoothstep(.0045 - fq, .0045 + fq, a); } else if (uHelmFin.y < 2.5) { float l = q.y - .030 - q.z * .16; hs = smoothstep(-fwidth(l), fwidth(l), l); } else if (uHelmFin.y < 3.5) { float v = q.y * 58. + rn(vBind * 19.) * 3.2, fv = fwidth(v); hs = (1. - smoothstep(.07, .07 + fv * 1.5, abs(fract(v) - .5))) * (1. - smoothstep(.5, 1.2, fv)); } else hs = smoothstep(.70, .76, rn(vBind * 260.)) * .8; hc = mix(hc, uHelmet2, hs); }
#endif
diffuseColor.rgb = mix(mix(gm.rgb, hc * gm.r * 2., g1), uAccent * gm.r * 2., g2); diffuseColor.a = 1.;
#ifdef RIDER_GEAR
/* 雪镜绑带两侧：这里的贴图坐标拉伸得厉害，条纹直接按位置画 */
{ float zc = vBind.z - .048, yb = vBind.y - mix(1.697, 1.6845, clamp((vBind.z + .05) / .18, 0., 1.)); rStrap = step(.1243 - 2.12 * zc * zc, abs(vBind.x)) * step(abs(yb), .0205) * step(-.012, vBind.z) * step(vBind.z, .118); if (rStrap > .5) { float w = fwidth(yb) + 2e-4, a = abs(yb), l = smoothstep(.0010 + w, .0010 - w, abs(a - .0118)), m = smoothstep(.0030 + w, .0030 - w, a); vec3 k = mix(mix(vec3(.0116, .0137, .0168), vec3(.069, .078, .091), l), uAccent, m); diffuseColor.rgb = k * (1. + .16 * sin(yb * 2992.) * (1. - smoothstep(.0004, .0012, w))); g1 = 0.; rOrm = vec3(1., .88, 0.); } }
rOrm.g = mix(rOrm.g, clamp(rOrm.g * uHelmFin.x, .05, 1.), g1);
#endif
rDet = (1. - g1) * smoothstep(.52, .68, rOrm.g) * (1. - rOrm.b);
`,
  board: /* glsl */`
rOrm = texture2D(uOrm, vMapUv).rgb; diffuseColor.rgb = texture2D(map, vMapUv).rgb;
`,
};
/* 法线：两组姿态的褶皱按弯曲量混合，近处叠织纹；随后算积雪 */
const FRAG_NORMAL = /* glsl */`
#ifdef RIDER_CLOTH
{ vec4 nt = texture2D(normalMap, vNormalMapUv) * 2. - 1.; vec2 n2 = mix(nt.xy, nt.zw, vFx) * normalScale; float li = smoothstep(.3, .7, vPart.y), pt = smoothstep(.3, .7, vPart.x);
 /* 潮湿：裤脚、膝、臀先湿，边界跟着布纹走 */
 { float nz = rn(vBind * 26.) * .6 + rn(vBind * 90.) * .4, y = vBind.y, m = max(1.15 * smoothstep(.34, .05, y), max(.95 * exp(-pow(max(0., abs(y - .50) - .03) / .085, 2.)) * smoothstep(.0, .06, vBind.z), 1.05 * exp(-pow((y - .86) / .11, 2.)) * smoothstep(-.03, -.09, vBind.z))) * step(.5, pt); m = max(m, (1. - pt) * .55 * exp(-pow((y - .85) / .05, 2.)) * step(abs(vBind.x), .3)); rWet = smoothstep(-.05, .62, m * (.35 + uWet) - .28 - nz * .34) * (1. - li); }
#ifdef RIDER_DETAIL
 vec4 wv = texture2D(uWeaveT, vNormalMapUv * mix(163., 120., pt)), cr = texture2D(uCrinkT, vNormalMapUv * mix(7.8, 6.6, pt)), cr2 = texture2D(uCrinkT, vNormalMapUv.yx * 27.3); float dk = 1. - .55 * li;
 n2 += ((cr.xy * 2. - 1.) * .15 + (cr2.xy * 2. - 1.) * .10) * dk * (1. - .5 * rWet) + (wv.xy * 2. - 1.) * mix(.42, .60, pt) * (1. - .6 * rWet); float wh = wv.b - .5;
 diffuseColor.rgb *= 1. + (cr.b - .5) * .10 + (cr2.b - .5) * .07 + wh * .42; rOrm.g += (cr.a - .5) * .16 + (cr2.a - .5) * .10 - wh * .10;
#endif
 diffuseColor.rgb *= mix(vec3(1.), vec3(.58, .60, .62), rWet); rOrm.g = mix(rOrm.g, .52, rWet * .8);
 vec3 mapN = vec3(n2, sqrt(max(.04, 1. - dot(nt.xy, nt.xy) * .9))); normal = normalize(tbn * mapN); }
#else
{ vec3 mapN; mapN.xy = (texture2D(normalMap, vNormalMapUv).xy * 2. - 1.) * normalScale * (1. - rStrap); mapN.z = sqrt(max(.04, 1. - dot(mapN.xy, mapN.xy)));
#ifdef RIDER_DETAIL
 { float lea = 1. - smoothstep(.70, .80, rOrm.g); vec4 wv = texture2D(uWeaveT, vNormalMapUv * 100.), cr = texture2D(uCrinkT, vNormalMapUv * 8.), pb = texture2D(uCrinkT, vNormalMapUv.yx * 34.); mapN.xy += rDet * ((cr.xy * 2. - 1.) * .30 + mix((wv.xy * 2. - 1.) * .55, (pb.xy * 2. - 1.) * .62, lea)); diffuseColor.rgb *= 1. + rDet * ((cr.b - .5) * .16 + mix((wv.b - .5) * .40, (pb.b - .5) * .34, lea)); rOrm.g += rDet * ((cr.a - .5) * .14 + lea * (pb.a - .5) * .22); }
#endif
 normal = normalize(tbn * mapN); }
#endif
`;
const FRAG_SNOW = /* glsl */`
{ float up = inverseTransformDirection(normal, viewMatrix).y, upg = inverseTransformDirection(nonPerturbedNormal, viewMatrix).y;
#ifdef RIDER_BOARD
 vec3 sp = vBind * 1.; float low = .0;
#else
 vec3 sp = vBind; float low = .34 * smoothstep(.75, .08, vBind.y);
#endif
 float n = rn(sp * 17.) * .36 + rn(sp * 70.) * .30 + rn(sp * 300.) * .34, cav = 1. - AO_NOW; float dep = smoothstep(-.15, .85, up * .65 + upg * .35) * .62 + cav * .55 + low; rSnow = smoothstep(-.04, .30, dep * (.25 + uSnow * 1.15) - (1.08 - uSnow * .45) * (.42 + n * .62)) * smoothstep(0., .06, uSnow);
 // 零星雪粒
 float gr = rn(sp * 520.); rSnow = max(rSnow, smoothstep(.90 - .10 * uSnow, .96, gr) * smoothstep(.02, .5, uSnow) * smoothstep(-.1, .6, up) * smoothstep(.45, .75, rn(sp * 14.)) * .7);
 diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .89, .93), rSnow); vec3 bump = vec3(rn(sp * 240.) - .5, rn(sp * 240. + 7.) - .5, rn(sp * 240. + 13.) - .5); normal = normalize(normal + bump * .5 * rSnow); }
`;
function patch(mat, kind, U, opt) {
  mat.defines = { ...(mat.defines || {}), DELTA_SCALE: opt.deltaScale.toFixed(4), STANCE: opt.stance.toFixed(4), SK_C: COLS, SK_R: ROWS, SK_N: COLS * ROWS, HEAD_B: '8.' }; if (kind === 'cloth') mat.defines.RIDER_CLOTH = ''; if (kind === 'gear' || kind === 'binding') mat.defines[kind === 'gear' ? 'RIDER_GEAR' : 'RIDER_GEARTEX'] = ''; if (kind === 'binding') { mat.defines.RIDER_BINDING = ''; mat.defines.RIDER_BOARD = ''; } if (kind === 'board') mat.defines.RIDER_BOARD = ''; if (opt.detail && !mat.isMeshDepthMaterial) mat.defines.RIDER_DETAIL = ''; if (mat.isMeshDepthMaterial) mat.defines.RIDER_DEPTH = '';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U); s.vertexShader = VERT_FLEX + s.vertexShader.replace('#include <beginnormal_vertex>', VERT_NORMAL).replace('#include <skinnormal_vertex>', VERT_SKN).replace('#include <begin_vertex>', VERT_POS).replace('#include <skinning_vertex>', VERT_SK).replace('#include <project_vertex>', mat.isMeshDepthMaterial ? '#include <project_vertex>' : VERT_PROJ); if (mat.isMeshDepthMaterial) return; const col = kind === 'cloth' ? 'cloth' : kind === 'board' ? 'board' : 'gear';
    s.fragmentShader = s.fragmentShader.replace('void main() {', FRAG_COMMON.replace('#ifdef RIDER_GEAR\nuniform', '#if defined(RIDER_GEAR) || defined(RIDER_GEARTEX)\nuniform') + 'void main() {').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FRAG_CLIP).replace('#include <map_fragment>', FRAG_COLOR[col])
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = 1.;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.;').replace('#include <normal_fragment_maps>', (kind === 'board' ? '' : FRAG_NORMAL) + FRAG_SNOW.replace('AO_NOW', kind === 'cloth' ? 'mix(rOrm.r, rOrm.b, vFx)' : 'rOrm.r') + (kind === 'cloth' ? 'roughnessFactor = clamp(mix(rOrm.g + .06, .8, rSnow), .3, 1.);' : 'roughnessFactor = clamp(mix(rOrm.g * roughness, .8, rSnow), .05, 1.); metalnessFactor = rOrm.b * (1. - rSnow);'))
      .replace('#include <aomap_fragment>', /* glsl */`{ float ao = ${kind === 'cloth' ? 'mix(rOrm.r, rOrm.b, vFx)' : 'rOrm.r'}; ${kind === 'cloth' ? 'ao = max(ao, .42 * step(.5, vPart.y));' : ''} ao = mix(ao, 1., rSnow * .5); reflectedLight.indirectDiffuse *= ao; float dNV = saturate(dot(geometryNormal, geometryViewDir)); reflectedLight.indirectSpecular *= saturate(pow(dNV + ao, exp2(-16. * material.roughness - 1.)) - 1. + ao); reflectedLight.directDiffuse *= mix(1., ao, .35); 
#if defined( USE_SHEEN )
 sheenSpecularIndirect *= ao;
#endif
}`);
  };
  const low = !opt.detail; mat.customProgramCacheKey = () => 'rider-' + kind + (mat.isMeshDepthMaterial ? '-d' : '') + (low ? '-l' : ''); return mat;
}
const LENS_HEAD = /* glsl */`
varying vec3 vB; varying vec2 vL; uniform vec3 uBase, uHot, uCool; uniform float uSnow, uMirror; uniform sampler2D uCrinkT; float lEdge = 0.;
float lh(float n){ return fract(sin(n) * 43758.5453); } float ln1(float x){ float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(lh(i), lh(i + 1.), f); }
float scr(vec2 p, float a, float d){ float c = cos(a), s = sin(a); p = vec2(c * p.x + s * p.y, c * p.y - s * p.x) * vec2(3., d); p.y += .8 * sin(p.x * 1.7); float i = floor(p.y), r = lh(i + a * 91.), x0 = fract(p.x * .5 + r * 7.); return step(.90, r) * smoothstep(.05, .0, abs(fract(p.y) - .5) / max(1., fwidth(p.y) * 6.)) / max(1., fwidth(p.y) * 6.) * smoothstep(0., .08, x0) * smoothstep(.45 * r, .3 * r, x0); }
`, LENS_BODY = /* glsl */`
vec3 lV = normalize(vViewPosition); float lf = 1. - saturate(dot(normal, lV)); vec2 lp = vB.xy * 34.; float sc = max(scr(lp, .35, 5.), max(scr(lp + 9., -.6, 4.), scr(lp + 4., 1.2, 3.))); vec4 sm = texture2D(uCrinkT, vB.xy * 9.); normal = normalize(normal + (texture2D(uCrinkT, vB.xy * 2.1).xyx * 2. - 1.) * .010);
vec3 R = inverseTransformDirection(reflect(-lV, normal), viewMatrix); float th = lf * 1.15 + (vB.y - 1.678) * 7.5 + (sm.b - .5) * .10, az = atan(R.x, R.z);
/* 膜厚从上到下变化：主色 → 次色 → 边缘的第三色 */
vec3 coat = mix(uHot, uCool, smoothstep(.12, .78, th)); coat = mix(coat, coat.gbr * .8 + .1, smoothstep(.80, 1.25, th) * .5);
/* 反射里的地平线：远处山脊一条暗带，近处雪面略暗，最下面是自己的胸口 */
float rg = .035 + .10 * ln1(az * 2.3 + 3.) + .055 * ln1(az * 6.1) + .02 * ln1(az * 19.), e = fwidth(R.y) + .004; float ridge = smoothstep(rg + e, rg - e, R.y) * smoothstep(-.03 - e, -.005 + e, R.y); float rock = smoothstep(.42, .60, ln1(az * 31. + R.y * 60.) * .6 + ln1(az * 9. - R.y * 40.) * .4); float env_ = mix(1., mix(.36, .74, rock), ridge); env_ *= mix(1., .80, smoothstep(-.02, -.45, R.y)); env_ *= mix(1., .30, smoothstep(-.52, -.80, R.y)); env_ *= mix(1., .52, smoothstep(.10, .75, R.y));
lEdge = max(smoothstep(.80, 1., max(abs(vL.x), abs(vL.y))), .0); float F = mix(.20, .72, uMirror); diffuseColor.rgb = (uBase * .5 + coat * F) * env_ * (1. - .72 * lEdge * lEdge) + sc * .05 + (sm.a - .5) * .012;
roughnessFactor = clamp(.030 + .05 * smoothstep(.55, .8, sm.a) + sc * .25 + uSnow * .03, .02, 1.);
`;
export class RiderMaterials {
  constructor(tex, rig) {
    const c = () => ({ value: new THREE.Color() }), U = this.U = { uFlexA: { value: new THREE.Vector4() }, uFlexB: { value: new THREE.Vector4() }, uArmLow: { value: new THREE.Vector2() }, uBoard: { value: new THREE.Vector4() }, uBind: { value: new THREE.Vector4(0, -rig.stance.half, 0, rig.stance.half) }, uSnow: { value: 0 }, uFirst: { value: 0 }, uEyeV: { value: new THREE.Vector3() }, uJa: c(), uJb: c(), uJc: c(), uPa: c(), uPb: c(), uPc: c(), uLining: c(), uPat: c(), uPattern: { value: 0 }, uHelmet: c(), uHelmet2: c(), uHelmFin: { value: new THREE.Vector4(1, 0, 0, 0) }, uAccent: c(), uTuck: { value: 0 }, uSkirt: { value: new Float32Array(COLS * ROWS * 3) }, uWet: { value: 0 }, uWeaveT: { value: null }, uCrinkT: { value: null } }, opt = { deltaScale: rig.deltaScale, stance: rig.stance.half, detail: true }, lo = { ...opt, detail: false }; { const d = detailTextures(); U.uWeaveT.value = d.weave; U.uCrinkT.value = d.crinkle; } const w = (t) => ({ ...U, uOrm: { value: t } });
    this.tex = tex; this.opt = opt; this.boardU = w(tex.board_orm);
    this.cloth = patch(new THREE.MeshPhysicalMaterial({ map: tex.cloth_color, normalMap: tex.cloth_normal, normalScale: new THREE.Vector2(1, -1), sheen: 0.30, sheenRoughness: 0.6, sheenColor: 0xb0b2b4, side: THREE.DoubleSide, specularIntensity: 0.42 }), 'cloth', w(tex.cloth_orm), opt);
    this.clothLow = patch(new THREE.MeshStandardMaterial({ map: tex.cloth_color, normalMap: tex.cloth_normal, normalScale: new THREE.Vector2(1, -1), side: THREE.DoubleSide }), 'cloth', w(tex.cloth_orm), lo);
    this.gear = patch(new THREE.MeshStandardMaterial({ map: tex.gear_color, normalMap: tex.gear_normal, normalScale: new THREE.Vector2(1, -1), roughness: 1 }), 'gear', w(tex.gear_orm), opt); this.head = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: tex.gear_color, normalMap: tex.gear_normal, normalScale: new THREE.Vector2(1, -1), roughness: 1 }), 'gear', w(tex.gear_orm), opt);
    this.binding = patch(new THREE.MeshStandardMaterial({ map: tex.gear_color, normalMap: tex.gear_normal, normalScale: new THREE.Vector2(1, -1), roughness: 1 }), 'binding', w(tex.gear_orm), opt); this.board = patch(new THREE.MeshPhysicalMaterial({ clearcoat: 0.55, clearcoatRoughness: 0.16, roughness: 1 }), 'board', this.boardU, opt);
    /* 镜片：金属镀膜的反射率随视角和厚度变色，反射外面的天空、山脊和雪面；框边内侧压暗，表面有细划痕和指印 */
    this.lensU = { uBase: c(), uHot: c(), uCool: c(), uSnow: U.uSnow, uCrinkT: U.uCrinkT, uMirror: { value: 0.6 } }; this.lens = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.03, clearcoat: 0.6, clearcoatRoughness: 0.02 }); this.lens.defines = { ...this.lens.defines, USE_UV: '' };
    this.lens.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.lensU); s.vertexShader = 'varying vec3 vB; varying vec2 vL;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position; vL = uv * 2. - 1.;'); s.fragmentShader = LENS_HEAD + s.fragmentShader.replace('#include <normal_fragment_maps>', LENS_BODY).replace('#include <aomap_fragment>', '{ float sun = 1. - lEdge * .85; reflectedLight.directSpecular *= sun; }'); }; this.lens.customProgramCacheKey = () => 'rider-lens2';
    this.depth = { cloth: patch(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), 'cloth', U, opt), binding: patch(new THREE.MeshDepthMaterial(), 'binding', U, opt), board: patch(new THREE.MeshDepthMaterial(), 'board', U, opt) };
    this.all = [this.cloth, this.clothLow, this.gear, this.head, this.binding, this.board, this.lens, ...Object.values(this.depth)];
  }
  outfit(o) { const U = this.U, s = (u, h) => u.value.set(h); s(U.uJa, o.jacket.a); s(U.uJb, o.jacket.b); s(U.uJc, o.jacket.accent); s(U.uLining, o.jacket.lining); s(U.uPat, o.jacket.patternColor); U.uPattern.value = o.jacket.pattern; s(U.uPa, o.pants.a); s(U.uPb, o.pants.b); s(U.uPc, o.pants.accent); { const h = typeof o.helmet === 'object' ? o.helmet : { a: o.helmet }; s(U.uHelmet, h.a); s(U.uHelmet2, h.b ?? h.a); U.uHelmFin.value.set(h.gloss ?? 1, h.pattern || 0, 0, 0); } s(U.uAccent, o.gear); s(this.lensU.uBase, o.lens.base); s(this.lensU.uHot, o.lens.hot); s(this.lensU.uCool, o.lens.cool); this.lensU.uMirror.value = o.lens.mirror ?? 0.6; }
  dispose() { this.all.forEach((m) => m.dispose()); }
}
