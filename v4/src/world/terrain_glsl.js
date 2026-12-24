/* 与 terrain.js 完全同一公式的 GLSL：2 m 主网格 B 样条 + 0.5 m 细节贴片 × 遮罩 + 12 m 远景混合 + 跳台补丁。改一边必须改另一边（tools/world/gpucheck.mjs 会比对）。 */
export const TERRAIN_PARS = /* glsl */`
uniform highp sampler2D tH, tF; uniform highp sampler2D tD; uniform mediump sampler2DArray tM; uniform highp sampler2DArray tDefA; uniform highp vec4 uDef; // 变形图中心 xz、边长 0、边长 1
void bw(float t, out vec4 w){ float s = 1. - t, t2 = t * t, t3 = t2 * t; w = vec4(s * s * s, 3. * t3 - 6. * t2 + 4., -3. * t3 + 3. * t2 + 3. * t + 1., t3) / 6.; }
float spl(highp sampler2D s, vec2 f, int n){ vec2 i = floor(f); vec4 a, b; bw(f.x - i.x, a); bw(f.y - i.y, b); ivec2 q = ivec2(i) - 1; float v = 0.; for (int j = 0; j < 4; j++) { int r = clamp(q.y + j, 0, n - 1); v += b[j] * dot(a, vec4(texelFetch(s, ivec2(clamp(q.x, 0, n - 1), r), 0).r, texelFetch(s, ivec2(clamp(q.x + 1, 0, n - 1), r), 0).r, texelFetch(s, ivec2(clamp(q.x + 2, 0, n - 1), r), 0).r, texelFetch(s, ivec2(clamp(q.x + 3, 0, n - 1), r), 0).r)); } return v; }
vec3 splD(vec2 f){ vec2 i = floor(f); vec4 a, b; bw(f.x - i.x, a); bw(f.y - i.y, b); ivec2 q = ivec2(i) - 1; vec3 v = vec3(0.); for (int j = 0; j < 4; j++) for (int k = 0; k < 4; k++) v += a[k] * b[j] * texelFetch(tD, (q + ivec2(k, j)) & 511, 0).rgb; return v; }
vec4 maskAt(vec2 p, int l){ vec2 f = clamp((p + 3072.) / 4. - .5, 0., 1534.999), i = floor(f), u = f - i; ivec2 q = ivec2(i); return mix(mix(texelFetch(tM, ivec3(q, l), 0), texelFetch(tM, ivec3(q + ivec2(1, 0), l), 0), u.x), mix(texelFetch(tM, ivec3(q + ivec2(0, 1), l), 0), texelFetch(tM, ivec3(q + ivec2(1, 1), l), 0), u.x), u.y); }
vec3 tAmp(vec4 a, vec4 b){ return vec3(1.6 * a.b + .35 * b.b, 1.5 * a.a, b.r); }
float edgeW(vec2 p){ return smoothstep(2944., 3048., max(abs(p.x), abs(p.y))); }
float defAt(float l, vec2 p, float size){ vec2 d = texture(tDefA, vec3(p / size, l)).rg; return -d.r + d.g * (1. - smoothstep(0., .03, d.r)); }
float defH(vec2 p){ vec2 q = abs(p - uDef.xy); float m = max(q.x, q.y); if (m > uDef.w * .48) return 0.; float a = m < uDef.z * .48 ? smoothstep(.48, .42, m / uDef.z) : 0.; float h = a > 0. ? defAt(0., p, uDef.z) * a : 0.; if (a < 1.) h += defAt(1., p, uDef.w) * (1. - a) * smoothstep(.48, .44, m / uDef.w); return h; }
/* 局部补丁（跳台、半管，见 patch.js）：返回 高度差、gx、gz。数据在 tD 的第四通道，uKb 是全部补丁的外框，没有补丁时为 0，直接跳过 */
uniform highp vec4 uPk, uPi, uPl; uniform highp vec4 uK[4], uKs[4], uKc[4], uKb; // uKs：s0, t0, 列数, 行数；uKc：起始列, 每米几行, 是不是半管
void bd(float t, out vec4 d){ float t2 = t * t, s = 1. - t; d = vec4(-s * s, 3. * t2 - 4. * t, -3. * t2 + 2. * t + 1., t2) * .5; }
vec3 kH(vec2 p){ vec3 o = vec3(0.); if (p.x <= uKb.x || p.y <= uKb.y || p.x >= uKb.z || p.y >= uKb.w) return o; for (int q = 0; q < 4; q++) { vec4 k = uK[q]; if (k.z == 0. && k.w == 0.) break; vec2 X = p - k.xy; vec2 f = vec2(dot(X, vec2(-k.w, k.z)) - uKs[q].y, dot(X, k.zw) - uKs[q].x) * vec2(4., uKc[q].y); if (f.x < 1. || f.y < 1. || f.x >= uKs[q].z - 2. || f.y >= uKs[q].w - 2.) continue;
  vec2 i = floor(f); vec4 a, b, da, db; bw(f.x - i.x, a); bw(f.y - i.y, b); bd(f.x - i.x, da); bd(f.y - i.y, db); ivec2 c = ivec2(i) - 1 + ivec2(int(uKc[q].x), 0); float gt = 0., gs = 0.; for (int j = 0; j < 4; j++) { vec4 r = vec4(texelFetch(tD, c + ivec2(0, j), 0).a, texelFetch(tD, c + ivec2(1, j), 0).a, texelFetch(tD, c + ivec2(2, j), 0).a, texelFetch(tD, c + ivec2(3, j), 0).a); float v = dot(r, a); o.x += v * b[j]; gt += dot(r, da) * b[j]; gs += v * db[j]; } o.yz += uKc[q].y * gs * k.zw + 4. * gt * vec2(-k.w, k.z); } return o; }
/* 与 Terrain.height 相同 */
float terrainH(vec2 p, float detail){ float w = edgeW(p), h = 0.; if (w < 1.) { h = spl(tH, (p + 3072.) / 2. - .5, 3072); if (detail > 0.) h += detail * dot(tAmp(maskAt(p, 0), maskAt(p, 1)), splD(p * 2.)); } if (w > 0.) h = mix(h, spl(tF, (p + 12288.) / 12. - .5, 2048), w); return h + kH(p).x; }
`;
