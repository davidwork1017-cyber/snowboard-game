/* 装备目录。颜色都是 sRGB 十六进制；swatch 给界面画色块用。
   外套：a 主色、b 肩袖拼色、accent 拉头和布标、lining 里衬、pattern 0 素色 / 1 等高线提花 / 2 斜向渐变（patternColor 是花纹色）。
   裤子：a 主色、b 膝和裤脚拼色、accent 拉头布标。
   头盔：a 主色、b 花色、pattern 0 素色 / 1 双条 / 2 上下分色 / 3 等高线 / 4 斑点、gloss 粗糙度倍数（小于 1 更亮）、gear 雪镜带和固定器的点缀色。
   雪镜：hot 正看的镀膜色、cool 斜看的镀膜色、base 镜片底色、mirror 0–1 镜面强度。
   板面：图案在 assets/rider/board_<board>.ktx2，用到时才下载。 */
export const COSMETICS = {
  jacket: { name: '外套', items: {
    'j-ink': { name: '墨色', swatch: ['#1c242c', '#e2552a'], a: 0x2a323a, b: 0x181c21, accent: 0xe2552a, lining: 0x3a2019, pattern: 0, patternColor: 0 },
    'j-moss': { name: '苔绿', swatch: ['#48553f', '#c9b98a'], a: 0x48553f, b: 0x2c3329, accent: 0xc9b98a, lining: 0x20241f, pattern: 0, patternColor: 0 },
    'j-signal': { name: '信号橙', swatch: ['#dd5427', '#22292f'], a: 0xb03c0e, b: 0x22272d, accent: 0xd9a441, lining: 0x1c1f24, pattern: 0, patternColor: 0 },
    'j-ice': { name: '冰川蓝', swatch: ['#8fb7c8', '#17313f'], a: 0x7ea7ba, b: 0x17313f, accent: 0xe9e4d4, lining: 0x12222b, pattern: 1, patternColor: 0x93bccd },
    'j-dusk': { name: '暮紫', swatch: ['#574a63', '#e0a15c'], a: 0x574a63, b: 0x2b2633, accent: 0xe0a15c, lining: 0x2a1f22, pattern: 2, patternColor: 0x7a5a5f },
    'j-snow': { name: '雪白', swatch: ['#e6eaec', '#8b949b'], a: 0xc9cdce, b: 0x6d767d, accent: 0xc8452a, lining: 0x2a2f34, pattern: 0, patternColor: 0 } } },
  pants: { name: '裤子', items: {
    'p-stone': { name: '岩灰', swatch: ['#5c6167'], a: 0x565b61, b: 0x34383d, accent: 0xb9bec3 },
    'p-ink': { name: '墨色', swatch: ['#1b2127'], a: 0x262c32, b: 0x181b1f, accent: 0x6b747c },
    'p-sand': { name: '沙色', swatch: ['#b29a74'], a: 0x9c8663, b: 0x5f503a, accent: 0x2a2f33 },
    'p-pine': { name: '松绿', swatch: ['#2f463c'], a: 0x2f463c, b: 0x1d2a25, accent: 0xc9b98a },
    'p-rust': { name: '铁锈', swatch: ['#8a4427'], a: 0x7c3b20, b: 0x3e2118, accent: 0xd9b27a },
    'p-frost': { name: '霜灰', swatch: ['#c3c9cc'], a: 0xaeb5b8, b: 0x6b7378, accent: 0x2b5c86 } } },
  helmet: { name: '头盔', items: {
    'h-black': { name: '哑黑', swatch: ['#1a1d20'], a: 0x202327, b: 0x3a3f44, pattern: 0, gloss: 1.55, gear: 0x8a8f94 },
    'h-bone': { name: '骨白', swatch: ['#dcd9d0'], a: 0xcfccc2, b: 0x2a2f33, pattern: 1, gloss: 0.8, gear: 0xb5411f },
    'h-slate': { name: '石板蓝', swatch: ['#46596a'], a: 0x46596a, b: 0x5d7386, pattern: 3, gloss: 1.35, gear: 0xe9e4d4 },
    'h-amber': { name: '琥珀', swatch: ['#c98a2b'], a: 0xb87a20, b: 0x26292d, pattern: 2, gloss: 0.7, gear: 0x26292d },
    'h-red': { name: '巡逻红', swatch: ['#a8271f'], a: 0x98221a, b: 0xe6e2d8, pattern: 1, gloss: 0.6, gear: 0xe6e2d8 } } },
  goggles: { name: '雪镜', items: {
    'g-amber': { name: '琥珀片', swatch: ['#c8742a'], base: 0x1c0f07, hot: 0xf08a2c, cool: 0x9a3f8e, mirror: 0.62 },
    'g-smoke': { name: '烟灰片', swatch: ['#3b4147'], base: 0x0d0f11, hot: 0x9aa3aa, cool: 0x6f7f92, mirror: 0.18 },
    'g-green': { name: '浅绿片', swatch: ['#5e9c82'], base: 0x07140f, hot: 0x54c99a, cool: 0x3a7fd0, mirror: 0.55 },
    'g-blue': { name: '蓝镀膜', swatch: ['#3e74a8'], base: 0x060d16, hot: 0x3f8fe0, cool: 0x7a4dff, mirror: 0.75 },
    'g-rose': { name: '玫瑰片', swatch: ['#b1596b'], base: 0x1a090d, hot: 0xe0708a, cool: 0xe0a14a, mirror: 0.50 } } },
  board: { name: '板面', items: {
    'b-birch': { name: '桦木', swatch: ['#c9ab7c', '#2a2f33'], board: 'birch' }, 'b-contour': { name: '等高线', swatch: ['#e8ecee', '#2b5c86'], board: 'contour' }, 'b-raven': { name: '渡鸦', swatch: ['#191c20', '#7c858c'], board: 'raven' },
    'b-ember': { name: '炭火', swatch: ['#2a1d1a', '#d9552b'], board: 'ember' }, 'b-rime': { name: '雾凇', swatch: ['#b9d3dc', '#ffffff'], board: 'rime' }, 'b-summit': { name: '全山', swatch: ['#12384a', '#f0c14b'], board: 'summit' } } },
};
const pick = (o, ...k) => Object.fromEntries(k.filter((n) => o[n] !== undefined).map((n) => [n, o[n]])), hex = (c) => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c), dark = (h, k) => ((((h >> 16) & 255) * k) << 16) | ((((h >> 8) & 255) * k) << 8) | (((h & 255) * k) | 0);
/* 一组装备 id（或探索模块的 {slot:{id,colors}}）→ 渲染用的外观字段。不认识的 id 有 colors 就按颜色拼一套，没有就跳过 */
export function lookOf(gear) {
  const o = {}; for (const slot in gear) { const C = COSMETICS[slot], g = gear[slot]; if (!C || !g) continue; const id = typeof g === 'string' ? g : g.id, it = Object.hasOwn(C.items, id) ? C.items[id] : null, col = !it && Array.isArray(g.colors) && g.colors.length ? g.colors.map(hex) : null; if (!it && !col) continue; const a = col?.[0], b = col?.[1] ?? (col && dark(a, 0.5));
    if (slot === 'jacket') o.jacket = it ? pick(it, 'a', 'b', 'accent', 'lining', 'pattern', 'patternColor') : { a, b: dark(a, 0.45), accent: b, lining: 0x1c1f24, pattern: 0 };
    else if (slot === 'pants') o.pants = it ? pick(it, 'a', 'b', 'accent') : { a, b: dark(a, 0.55), accent: b };
    else if (slot === 'helmet') { o.helmet = it ? pick(it, 'a', 'b', 'pattern', 'gloss') : { a, b }; if (it) o.gear = it.gear; }
    else if (slot === 'goggles') o.lens = it ? pick(it, 'base', 'hot', 'cool', 'mirror') : { base: dark(a, 0.1), hot: a, cool: b, mirror: 0.5 };
    else if (slot === 'board' && it) o.board = it.board; }
  return o;
}
/* 六套预设搭配。ember、tide 是第一版就有的名字 */
export const SETS = {
  ember: { name: '炭火', jacket: 'j-signal', pants: 'p-ink', helmet: 'h-black', goggles: 'g-amber', board: 'b-ember' }, tide: { name: '冰川', jacket: 'j-ice', pants: 'p-sand', helmet: 'h-bone', goggles: 'g-green', board: 'b-contour' },
  ink: { name: '夜行', jacket: 'j-ink', pants: 'p-stone', helmet: 'h-slate', goggles: 'g-smoke', board: 'b-raven' }, moss: { name: '林线', jacket: 'j-moss', pants: 'p-rust', helmet: 'h-amber', goggles: 'g-rose', board: 'b-birch' },
  dusk: { name: '暮色', jacket: 'j-dusk', pants: 'p-pine', helmet: 'h-amber', goggles: 'g-rose', board: 'b-summit' }, snow: { name: '初雪', jacket: 'j-snow', pants: 'p-frost', helmet: 'h-red', goggles: 'g-blue', board: 'b-rime' },
};
export const OUTFITS = Object.fromEntries(Object.entries(SETS).map(([k, { name, ...g }]) => [k, { name, ...lookOf(g) }]));
export const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && typeof (a[k] ?? {}) === 'object' ? { ...(a[k] || {}), ...b[k] } : b[k]; return o; };
