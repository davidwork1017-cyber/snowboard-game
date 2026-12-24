/* 树的骨架。卡片树（中景）、公告板和近景真枝条都用这一张枝条表，远近切换时每根枝都在原位，轮廓才对得上 */
import { hash } from './scatter.js';
export const SHAPE = [{ r: .175, p: .82, lo: .06, w: 30 }, { r: .140, p: .95, lo: .03, w: 32 }, { r: .200, p: .74, lo: .09, w: 27 }, { r: .160, p: .66, lo: .15, w: 27 }, { r: .15, p: .8, lo: .25, w: 13 }, { r: .128, p: .60, lo: .24, w: 40 }];

/* 单位高的树。属性 aX = (风权重, 遮蔽, 图集类型 0 枝 1 树皮, 随机) */
export function conifer(v, lod) {
  const P = [], N = [], U = [], X = [], I = [], B = []; let s = 100 * v + 7; const R = () => hash(s++, 31, 5), dead = v === 4, shape = SHAPE[v];
  const put = (p, n, u, w, x) => { P.push(...p); N.push(...n); U.push(u, w); X.push(...x); return P.length / 3 - 1; };
  const sides = lod ? 4 : 7, rings = lod ? 2 : 6, tr = .0105; let last = -1; for (let j = 0; j <= rings; j++) { const y = j / rings, r = tr * (1 - y * .93) * (j ? 1 : lod ? 1.12 : 1.35), b = P.length / 3; for (let i = 0; i <= sides; i++) { const a = i / sides * 6.2832; put([Math.cos(a) * r, y * .985 - .02 * !j, Math.sin(a) * r], [Math.cos(a), 0, Math.sin(a)], i / sides * 2, y * 14, [0, .55 + .3 * y, 1, .5]); if (j && i < sides) I.push(last + i, b + i, last + i + 1, last + i + 1, b + i, b + i + 1); } last = b; }
  /* 老树下半截：断枝残桩 */
  if (v === 5) for (let k = 0; k < (lod ? 5 : 16); k++) { const y = .05 + .2 * R(), a = R() * 6.2832, L = .02 + .035 * R(), hw = L * .22, b = P.length / 3, ca = Math.cos(a), sa = Math.sin(a); for (const [r, e] of [[.006, -1], [.006, 1], [L, -1], [L, 1]]) put([ca * r - sa * e * hw, y - r * .25, sa * r + ca * e * hw], [ca * .4, .9, sa * .4], (3.5 + e * .45) / 4, .02 + r / L * .95, [.02, .5, 0, .4]); I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  const W = Math.round(shape.w * (lod ? .62 : 1)), per = dead ? 3 : lod ? 5 : 6;
  for (let k = 0; k < W; k++) {
    const q = (k + R() * .5) / W, y = shape.lo + (.985 - shape.lo) * Math.pow(q, .93), up = (y - shape.lo) / (1 - shape.lo), n = Math.max(3, Math.round(per * (1 - up * .45))), a0 = k * 2.399 + R();
    for (let i = 0; i < n; i++) {
      if (dead && R() < .3) continue; const a = a0 + (i + (R() - .5) * .55) / n * 6.2832, L = (shape.r * Math.pow(1 - up, shape.p) * (.74 + .42 * R()) + .022) * (up < .1 ? .72 + up * 2.8 : 1) * (lod ? 1.06 : 1), droop = (.62 - .55 * up + (R() - .5) * .25) * L, rise = (.10 + .62 * up * up) * L, hw = L * (dead ? .40 : .325) * (lod ? 1.25 : 1) * (1 + .5 * up), fold = dead ? .1 : .52 + .2 * R(), roll = (R() - .5) * .7, seg = lod ? 1 : 3, cell = dead ? 3 : up > .82 ? 2 : R() < .55 ? 0 : 1, ca = Math.cos(a), sa = Math.sin(a), rnd = R(); let pb = -1; B.push({ y, a, L, rise, droop, hw, up, rnd, cell, fold, roll });
      for (let j = 0; j <= seg; j++) {
        const t = j / seg, r = L * t, yy = y + rise * t - droop * t * t, taper = 1, b = P.length / 3; for (const e of [-1, 0, 1]) { const o = e * hw * taper, dy = -Math.abs(e) * hw * fold + o * roll, x = ca * r - sa * o, z = sa * r + ca * o; const nx = ca * (.35 + .55 * t) - sa * e * .62, nz = sa * (.35 + .55 * t) + ca * e * .62, ny = .85, l = Math.hypot(nx, ny, nz); put([x, yy + dy, z], [nx / l, ny / l, nz / l], (cell + .5 + e * .49) / 4, .012 + .975 * t, [t * t * L * 3 + .02, Math.min(1, .30 + .62 * t + .22 * up), 0, rnd]); }
        if (j) for (const o of [0, 1]) I.push(pb + o, b + o, pb + o + 1, pb + o + 1, b + o, b + o + 1); pb = b;
      }
      /* 侧枝：从主枝两侧斜着伸出来，一高一低，近看才有层次 */
      if (!lod && !dead && up < .8) for (const e of [-1, 1]) { const t0 = .28 + .22 * R(), a2 = a + e * (.55 + .3 * R()), l2 = L * (.46 + .2 * R()), r0 = L * t0, y0 = y + rise * t0 - droop * t0 * t0 + e * .06 * L, h2 = hw * .55, c2 = Math.cos(a2), s2 = Math.sin(a2), b = P.length / 3, cl = R() < .5 ? 0 : 1; for (const t of [0, 1]) for (const o of [-1, 1]) { const rr = l2 * t; put([ca * r0 + c2 * rr - s2 * o * h2, y0 - .28 * l2 * t * t - (o * e > 0 ? .5 : 0) * h2, sa * r0 + s2 * rr + c2 * o * h2], [c2 * .5 - s2 * o * .4, .78, s2 * .5 + c2 * o * .4], (cl + .5 + o * .49) / 4, .012 + .975 * t, [(t0 + t * .5) * L * 2 + .02, .42 + .5 * t, 0, rnd * .6 + .3]); } I.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
  }
  return { B, P: new Float32Array(P), N: new Float32Array(N), U: new Float32Array(U), X: new Float32Array(X), I: P.length / 3 > 65535 ? new Uint32Array(I) : new Uint16Array(I) };
}

/* 中景卡片树的枝条表：{y 高, a 朝向, L 长, rise 抬, droop 垂, hw 半宽, up 冠内高度, rnd}，都按单位树高 */
const SK = []; export const skeleton = (v) => SK[v] || (SK[v] = conifer(v, 1).B);

export const DITH = 'float bh(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); } float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(bh(i), bh(i + vec2(1, 0)), f.x), mix(bh(i + vec2(0, 1)), bh(i + vec2(1, 1)), f.x), f.y); } /* 远近切换用：按枝簇大小成团地出现 / 消失，看着像枝叶疏密，不是网点 */ float clump(vec3 p){ return clamp((bn(p.xz * 1.9 + p.y * 1.3) * .6 + bn(vec2(p.x - p.z, p.y * 1.7) * 5.) * .4 - .18) * 1.55, .01, .99); }\n';
/* 雪和针叶统一着色：m 雪量，a 遮蔽 */
export const FOL_LIGHT = /* glsl */`
  { vec3 V = normalize( uCam - vWp ); float fs = max( dot( V, -uSunDir ), 0. ); float nl = dot( Nw, uSunDir ); float wr = clamp( nl * .5 + .5, 0., 1. ); vec3 sc = uSunCol * gSun * RECIPROCAL_PI; reflectedLight.directDiffuse += sc * mix( leaf * vec3( .036, .046, .019 ) * ( pow( fs, 3. ) * 1.3 + .12 ) * ( 1. - max( nl, 0. ) ), snowTint * ( wr * wr * .45 + pow( fs, 4. ) * .35 ) * ( 1. - max( nl, 0. ) ), sm ) * ao; ao = mix( ao, mix( .80, 1., ao ), sm ); { /* 林冠下面的天光：低处暗、偏冷，走远了淡掉 */ float cn = uCan * smoothstep( 190., 60., length( vWp - uCam ) ) * smoothstep( 16., 2., vHt ); reflectedLight.indirectDiffuse *= mix( vec3( 1. ), vec3( .50, .55, .62 ), cn * ( 1. - .5 * sm ) ); reflectedLight.directDiffuse *= 1. - .35 * cn * ( 1. - sm ); } reflectedLight.indirectDiffuse *= ao; reflectedLight.directDiffuse *= mix( 1., 1.12, sm ); reflectedLight.indirectDiffuse *= mix( vec3( 1. ), vec3( .87, 1.03, 1.03 ), sm * ( 1. - uFogCol.a ) ); reflectedLight.indirectDiffuse += uGround * snowTint * sm * .32 * ( .6 + .4 * Nw.y ); reflectedLight.indirectDiffuse += uGround * alb * ao * .75 * max( .55 - Nw.y, 0. ); reflectedLight.indirectSpecular *= .3 * ao; }`;
/* 中景卡片树的枝叶和树皮着色。近景真枝条走到远端时也用这两段，切换那一刻两套树颜色才一样 */
export const FAR_SHADE = /* glsl */`
void farBark(vec2 uv_, float ax_, float sn_, float sd_, inout vec3 alb, inout vec3 Nw, inout float ao, inout float sm){ vec3 bk = texture2D(tBk, uv_).rgb; float bl = dot(bk, vec3(.33)); alb = mix(vec3(bl), bk, .35) * vec3(1.05, .97, .90) * 1.1; vec2 bg = vec2(dFdx(bl), dFdy(bl)) * 9.; Nw = normalize(Nw - (dFdx(vWp) / max(length(dFdx(vWp)), 1e-6) * bg.x + dFdy(vWp) / max(length(dFdy(vWp)), 1e-6) * bg.y) * smoothstep(40., 8., length(vWp - uCam))); ao = ax_; { vec2 bq = vec2(uv_.x * 4.4 + sd_ * 30., vWp.y); float pl = bn(bq * vec2(1.3, 1.1)) * .5 + bn(bq * vec2(4., 3.) + 5.) * .3 + bn(bq * vec2(13., 10.)) * .2; alb *= .72 + .5 * bn(bq * vec2(4., .5) + 9.); alb = mix(alb, vec3(.20, .23, .15), smoothstep(.62, .8, bn(bq * vec2(1.1, .8) + 21.)) * .45); sm = smoothstep(.60, .74, pl + smoothstep(.0, .9, cos((uv_.x - sd_ * 2.) * 3.14159)) * .34 - .20) * .8 * sn_; } }
/* 整枝图的透明边。针叶和雪各有各的边：没雪的地方只剩针叶，雪边被针叶和细噪声咬碎；从下面看，针叶缝里露出背光的雪底，不再是一整片实心的深绿。
   fSn 雪量，fGap 缝里露出的雪底，fThin 透光程度，fUnd 是否看到枝条背面，fSoft 透明边放软的程度 */
const vec3 SNOW_UND = vec3(.085, .105, .115); /* 枝缝里背光的雪底 */ float fSn = 0., fG = 0., fGap = 0., fThin = 0., fSoft = 0.; bool fUnd = false;
float farAl(vec2 uv_, vec4 mk, float rn_, float ts_, float gt_){
  vec2 z = fwidth(uv_ * vec2(2048., 1024.)); float lod = max(0., log2(max(max(z.x, z.y), 1e-4))), nd = texture2D(tNr, uv_).b, g = mix(mk.g, texture2D(tMk, uv_, 2.5).g, .55);
  vec3 Ng = cross(dFdx(vWp), dFdy(vWp)); if (dot(Ng, uCam - vWp) < 0.) Ng = -Ng; fUnd = Ng.y < 0.;
  float cl_ = bn(vWp.xz * 2.3 + vWp.y * 1.7) * .6 + bn(vWp.xz * 7. + vWp.yy * 5.) * .4, fi = bn(vWp.xz * 31. + vWp.y * 19.) * smoothstep(40., 12., length(vWp - uCam));
  float sn = (ts_ * .72 + uFresh * .5) * mix(1., .62, gt_), s = g * .80 + sn * .42 + (rn_ - .5) * .28 + (cl_ - .5) * .55 - .16 + (nd - .5) * .46 * (1. - .7 * smoothstep(.6, .95, g)) + (fi - .5) * .30 * step(.001, fi);
  fSn = smoothstep(.40, .72, s) * smoothstep(.02, .22, g); fG = g; fSoft = smoothstep(.5, 2.5, lod); float na = nd * (1. + clamp(lod * .26, 0., .85)); /* 越远针叶占的像素越少，补粗一点，树冠才不显瘦 */ fThin = 1. - smoothstep(.15, .7, g);
  if (uv_.x > .75) { fThin = 0.; fSoft = 0.; fGap = fUnd ? mk.g * (1. - smoothstep(.25, .65, na)) : 0.; if (fUnd) fSn = 0.; return mk.r * (1. + clamp(length(z) * .22, 0., .9)); } /* 枯枝本来就稀，轮廓照旧 */
  if (fUnd) { fGap = fSn * smoothstep(.62, .92, g) * (1. - smoothstep(.25, .65, na)); fSn = 0.; return max(na, fGap * .9); }
  fGap = 0.; return max(na, smoothstep(.12, .6, fSn)); }
void farLeaf(vec2 uv_, float ax_, float rn_, float ts_, float gt_, inout vec3 alb, inout vec3 Nw, inout float ao, inout float sm){ vec4 mk = texture2D(tMk, uv_); alb = texture2D(tC, uv_).rgb * mix(vec3(.75, .85, .8), vec3(1.15, 1.08, .95), rn_); vec2 t = texture2D(tNr, uv_).rg * 2. - 1.; Nw = normalize(Nw + vec3(t.x, 0., -t.y) * .9); ao = mk.b * ax_; sm = fSn; { /* 小簇深浅不一，枝里暗、枝梢亮 */ float tn = bn(vWp.xz * 5.3 + vWp.y * 6.1) * .6 + bn(vWp.xz * 17. + vWp.yy * 13.) * .4; alb *= mix(.66, 1.30, tn) * mix(.80, 1.14, mk.b); alb = mix(alb, SNOW_UND, fGap); } if (!fUnd) sm *= smoothstep(-.05, .45, Nw.y); ao *= mix(1., .55 + .45 * ax_, .7); if (fUnd) { alb *= .82; ao = mix(ao, 1., .2) * .72; Nw = normalize(vec3(Nw.x, -Nw.y * .45, Nw.z)); } else { { /* 雪边往下圆，厚处亮、边上暗 */ vec3 px = dFdx(vWp), py = dFdy(vWp); vec3 gd = px / max(dot(px, px), 1e-8) * dFdx(fG) + py / max(dot(py, py), 1e-8) * dFdy(fG); float l = length(gd); Nw = normalize(Nw - gd / max(l, 1e-4) * min(l * .10, .8) * sm); ao *= mix(1., mix(.72, 1.05, smoothstep(.25, .95, fG)), sm); } alb = mix(alb, vec3(.42, .47, .47), .16 * smoothstep(.2, .7, mk.g) * ts_ * mix(1., .4, gt_) * smoothstep(.0, .4, Nw.y)); Nw = normalize(mix(Nw, vec3(Nw.x * .75, 1., Nw.z * .75), sm * .6)); } }
`;
