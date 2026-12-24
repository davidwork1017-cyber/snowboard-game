/* 小工具：建元素、图标、数字格式。图标全部自己画，24 格，线宽统一。
   文字在这里统一换成当前语言（L），所以页面里直接写中文；元素记着原文，换语言时 relang() 就地重写。 */
import { L, t, keyOf, hasWord } from '../i18n/index.js';
export function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.'), e = document.createElement(tag || 'div'); if (cls.length) e.className = cls.join(' '); if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const k in props || {}) { const v = props[k]; if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k === 'style' && typeof v === 'object') for (const s in v) e.style.setProperty(s, v[s]); else if (k in e && k !== 'type' && typeof v !== 'string') e[k] = v; else { if (k === 'aria-label' && hasWord(v)) e.zhLabel = v; e.setAttribute(k, v === true ? '' : k === 'aria-label' ? L(v) : v); } }
  put(e, kids); return e;
}
export function put(e, kids) { for (const c of [kids].flat(9)) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : word(c)); return e; }
function word(c) { const n = document.createTextNode(L(c)); if (hasWord(c)) n.zh = c; else if (typeof c === 'string') n.key = keyOf(c); return n; }
/* index.html 里写死的文字：认得的记下原文，换成当前语言 */
export function adopt(root) { const w = document.createTreeWalker(root, 4); for (let n; (n = w.nextNode());) { const z = n.zh || n.nodeValue; if (hasWord(z)) { n.zh = z; n.nodeValue = L(z); } } }
export function relang(root) { const go = (n) => { if (n.nodeType === 3) { if (n.zh) n.nodeValue = L(n.zh); else if (n.key) n.nodeValue = t(n.key); return; } if (n.zhLabel) n.setAttribute('aria-label', L(n.zhLabel)); for (const c of n.childNodes) go(c); }; go(root); }
export const swap = (e, ...kids) => { e.replaceChildren(); return put(e, kids); };
const P = {
  peak: '<path d="M2.500 19.500 9.300 7l3.400 5.800L15 9.500l6.500 10z"/>', view: '<path d="M12 21V10M7 21l5-8 5 8"/><path d="M5 9.500 17.500 5l1.300 3.600L6.300 13z"/>', sign: '<path d="M11 21.500V3M11 4.500h7l2.500 2.250L18 9h-7M11 11H6l-2.500 2L6 15h5"/>', start: '<path d="M6 21V4M6 4.500h12l-3 4 3 4H6"/>', lift: '<path d="M2.500 6.800 21.500 2.700M12 4.800v5.700"/><path d="M5.500 10.500h13M6.500 10.500v5.500h11v-5.500M6.500 16l-1.500 4M17.500 16l1.500 4"/>', village: '<path d="M3 20V11l5-4.500 5 4.500v9zM13 20v-6.500l4-3.500 4 3.500V20M6.700 20v-4.500h2.600V20"/>', hut: '<path d="M2.500 12 12 4l9.500 8M5 10.500V20h14v-9.500M10 20v-5.500h4V20"/>', landmark: '<path d="M9 21 10.500 4h3L15 21M5.500 21h13M8 10h8"/>', secret: '<path d="M12 3.500l2.300 6.200L20.500 12l-6.200 2.300L12 20.500l-2.300-6.200L3.500 12l6.200-2.300z"/>',
  coach: '<circle cx="12" cy="6" r="3.200"/><path d="M6.500 21v-5a5.500 5.500 0 0 1 11 0v5M12 13v4"/>',
  link: '<path d="M7 3c9 2 9 7 5 9s-5 7 5 9"/>', butter: '<path d="M3 18.500 19 9.500M3 18.500c2 1.500 5 2 8 2M19 9.500c-.5-2-1.500-3.500-3-4.500"/>',
  gates: '<path d="M6 21V4l7 3-7 3M18 21V9"/>', trees: '<path d="M8 3 3.500 10H6l-3.500 6h11L10 10h2.500zM8 16v5M17.500 8l-2.300 4h1.600L14.500 17h6.500l-2.500-5H20zM17.700 17v4"/>', cliff: '<path d="M2.500 7H12v13.500h9.500"/><path d="M15 5.500c2.500 1.500 3.500 4.500 3.500 8M16 11.500l2.500 2.500 2.500-2.500"/>', bigair: '<path d="M2.500 19.500h19M2.500 19.500c5 0 8-2 9.500-8"/><path d="M13.500 8c2-3 5.500-3 7.500 1"/>', freestyle: '<path d="M12 4a8 8 0 1 0 8 8"/><path d="M20 5.500V12h-6.500"/>',
  pipe: '<path d="M3 5v6a8.500 8.500 0 0 0 8.500 8.500h1A8.500 8.500 0 0 0 21 11V5M1.500 5H3M21 5h1.500"/><path d="M8 9.500 12 6l4 3.500"/>',
  map: '<path d="M3 6.500 9 4l6 2.500L21 4v13.500L15 20l-6-2.500L3 20zM9 4v13.500M15 6.500V20"/>', pause: '<path d="M8 5v14M16 5v14"/>', rewind: '<path d="M11.500 6 4 12l7.500 6zM20 6l-7.500 6 7.500 6z"/>', camera: '<path d="M3 8h4l1.800-2.500h6.400L17 8h4v11H3z"/><circle cx="12" cy="13.200" r="3.600"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', close: '<path d="M5.500 5.500l13 13M18.500 5.500l-13 13"/>', back: '<path d="M14.500 5 7.500 12l7 7"/>', next: '<path d="M9.500 5l7 7-7 7"/>', lock: '<path d="M6 11h12v9.500H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>', pin: '<path d="M12 21.500S5 14.500 5 9.500a7 7 0 0 1 14 0c0 5-7 12-7 12z"/><circle cx="12" cy="9.500" r="2.300"/>', me: '<path d="M12 3l6.500 17L12 16.200 5.500 20z"/>', view2: '<path d="M2 12s3.700-6.500 10-6.500S22 12 22 12s-3.700 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', grab: '<path d="M4 17c4 2.500 12 2.500 16 0M7.500 13V7.500M11 12.500V5.500M14.500 12.500V6.500M18 13V9"/>', check: '<path d="M4.500 12.500l5 5 10-11"/>',
};
export const ICON = P;
export const icon = (k, c = '') => h('span.ic' + (c ? '.' + c : ''), { 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24">${P[k] || ''}</svg>` });
/* 雪道难度的通行符号：绿圆、蓝方、黑菱、双黑菱 */
export const DIFF_PATH = { green: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', blue: 'M5.500 5.500h13v13h-13z', black: 'M12 3.500 20.500 12 12 20.500 3.500 12z', double: 'M7 4.500 13 12 7 19.500 1 12zM17 4.500 23 12 17 19.500 11 12z' };
export const diff = (d) => h('span.df.' + d, { 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24"><path d="${DIFF_PATH[d]}"/></svg>` });
export const MEDAL = ['', '铜牌', '银牌', '金牌'];
export const medal = (g, text) => (g ? h('span.md.m' + g, h('i'), text === false ? '' : MEDAL[g]) : null);

export const clock = (t, d = 2) => { if (!Number.isFinite(t)) return '—'; const s = Math.max(0, t), m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (d ? r.toFixed(d).padStart(3 + d, '0') : String(Math.floor(r)).padStart(2, '0')); };
export const delta = (t) => (t < 0 ? '−' : '+') + Math.abs(t).toFixed(1);
export const UNITS = { kmh: { get 0() { return L('公里/时'); }, 1: 3.6 }, mph: { get 0() { return L('英里/时'); }, 1: 2.23694 }, ms: { get 0() { return L('米/秒'); }, 1: 1 } };
export const speed = (v, u = 'kmh') => Math.round(v * UNITS[u][1]);
export const dist = (m) => (m < 950 ? L('{n} 米', { n: Math.round(m / 10) * 10 }) : L('{n} 公里', { n: (m / 1000).toFixed(1) }));
export const int = (n) => Math.round(n).toLocaleString('en-US');
export const ago = (min) => L('约 {n} 分钟', { n: min < 1.5 ? 1 : Math.round(min) });
