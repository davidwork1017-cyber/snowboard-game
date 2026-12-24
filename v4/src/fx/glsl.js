/* 雪粒、雪雾、雪幕、雪块共用的着色片段：太阳可见度、路灯光、视野让位、空中运动的解析解。 */
import * as THREE from 'three';
import { G } from '../render/common.js';
/* 视野让位，由 TrickFX 每帧写：uFoc 人的位置；uWay 前进方向 + 强度（第一人称把正前方的雪让淡） */
export const VIEW = { uSkyA: { value: new THREE.Vector3(.3, .5, .9) }, uSmear: { value: 0 }, uVel: { value: new THREE.Vector3() }, uPx: { value: .0015 }, uFoc: { value: new THREE.Vector3(0, -1e4, 0) }, uWay: { value: new THREE.Vector4(0, 0, -1, 0) } };
export const BASE = {}; for (const k of ['uTime', 'uCam', 'uSunDir', 'uSunCol', 'uGround', 'uSkyLut', 'uHaze', 'uFogCol', 'uRay', 'uWind', 'uTSun', 'uCloudN', 'uNight', 'uLamp']) BASE[k] = G[k];
export const PREMUL = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
export const SUNV = /* glsl */`
uniform sampler2D uTSun; uniform vec4 uLamp[12]; uniform float uNight;
float sunAt(vec3 p){ if (max(abs(p.x), abs(p.z)) > 3060.) return 1.; vec2 s = textureLod(uTSun, p.xz / 6144. + .5, 0.).rg; return smoothstep(-s.g, s.g, p.y - s.r + s.g * .35); }
/* 夜里只在灯光里亮：到各盏灯的距离平方衰减，雪粒四面受光所以不看朝向 */
float lampAt(vec3 p){ if (uNight < .02) return 0.; float s = 0.; for (int i = 0; i < 12; i++) { vec3 d = uLamp[i].xyz - p; float r2 = dot(d, d); s += uLamp[i].w / (r2 + 1.2) * smoothstep(1600., 600., r2); } return s * uNight * 3. /* 飞起来的雪粒四面透光，比脚下的雪地亮一截，夜里才看得出雪墙 */; }
`;
/* 需要 uCam。镜头和人之间的雪让淡；第一人称里正前方的路让淡 */
export const CLEAR = /* glsl */`
uniform vec3 uFoc; uniform vec4 uWay;
float clearView(vec3 p, float r){ vec3 e = p - uCam, fv = uFoc - uCam; float fd = length(fv); fv /= max(fd, .01); float ax = dot(e, fv), of = length(e - fv * ax) - r * .5; float c = 1. - .985 * smoothstep(fd + 1.1, fd + .3, ax) * smoothstep(1.35, .8, of) * step(uWay.w, .5);
  float l = length(e), a = dot(e, uWay.xyz) / max(l, .01); float k = 1. - uWay.w * smoothstep(.80, .94, a + min(r / max(l, .5), .8) * .22 /* 大片按张角算，身子也不许横进来 */) * smoothstep(26., 12., l); return c * k * k * k; /* 上百片叠在一起，留百分之几也会叠成白墙，所以减到零 */ }
`;
/* 起点 p0、初速 v0、阻力 k、终端速度 vt，t 秒后的位置 */
export const FLY = /* glsl */`
vec3 flyVt(vec2 wind, float k){ return vec3(wind.x, -9.8 / k, wind.y); }
vec3 flyPos(vec3 p0, vec3 v0, vec3 vt, float k, float t){ return p0 + vt * t + (v0 - vt) * (1. - exp(-k * t)) / k; }
`;
/* 飞雪的阳光色：雪粒里多次散射，颜色比直射光淡；正午画面白平衡偏暖，这里补一点蓝，免得白雪发黄 */
export const TINT = /* glsl */`
uniform vec3 uSkyA; uniform float uNight;
/* 环境光 = 天光 + 受光雪面反上来的光。后一半只在晒得到的地方有，不然低太阳时背阴里的飞雪会变成黄沙 */
vec3 snowAmb(float vis){ float dk = 1. - smoothstep(.25, .75, uSunCol.b / max(uSunCol.r, 1e-3)); vec3 s = uSkyA * .86, sk = mix(s, vec3(1., .99, 1.04) * dot(s, vec3(.3, .5, .2)), max(dk * .72, max((1. - vis) * .5 * (1. - uNight), uNight * .26))); return (sk * mix(2.0 + 1.7 * dk, 1., vis) + max(uGround - s, 0.) * mix(.10 + .02 * dk, 1., vis)) * (1. + .55 * uNight) * mix(vec3(1.), vec3(1., 1.01, 1.03), uFogCol.w); }
vec3 snowSun(float keep){ float l = dot(uSunCol, vec3(.3, .55, .15)), w = smoothstep(.25, .75, uSunCol.b / max(uSunCol.r, 1e-3)); return mix(vec3(l), uSunCol, mix(.62, keep, w)) * mix(vec3(1.), vec3(.93, .985, 1.125), w); }
`;
/* 浓度 → 一粒一粒的疏密：稀的地方是散开的雪粒，浓的地方连成片。粒子大小跟着像素走，两档之间渐变，远近都不闪 */
export const GRAIN = /* glsl */`
uniform highp float uPx; uniform float uSmear;
float grainy(highp sampler3D n, vec2 q, float z, float d, float dist){ float f = clamp(.055 / max(uPx * dist, 1e-5), 1.2, 26.), o = log2(f), a = floor(o), k = o - a; float g = mix(textureLod(n, vec3(q * exp2(a), z), 0.).g, textureLod(n, vec3(q * exp2(a + 1.) + .37, z + .31), 0.).g, k); g = clamp((g - .5) * 2.1 + .5, 0., 1.); return mix(smoothstep(1. - d - .28, 1. - d + .34, g), 1., uSmear); }
`;
/* 环形缓冲只传新写的那一段。上一段还没画出来就又写了新的（跳帧、后台）时，范围要接着攒，不能清掉；three 传完会自己清 */
export function upload(list, from, count, n) {
  for (const b of list) { if (count >= n || b.updateRanges.length > 40 || b.full) { b.clearUpdateRanges(); b.full = true; b.onUpload(() => { b.full = false; }); } else { const a = from % n, z = a + count; b.addUpdateRange(a * 4, Math.min(count, n - a) * 4); if (z > n) b.addUpdateRange(0, (z - n) * 4); } b.needsUpdate = true; }
}
