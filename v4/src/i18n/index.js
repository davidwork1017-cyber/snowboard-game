/* 语言。t('键', {量}) 取文字；数据表里的 { zh, en } 用 L() 取。两张表的键必须一一对应，测试会查。
   setLang 立即生效：换 <html lang>、标题，再通知 onLang 的订阅者重画。?lang=zh|en 强制。
   READY：老文字还没全部译完，先不按浏览器语言自动切英文，也不在界面上放开关；?lang=en 可以提前看。全译完改成 true。 */
import zh from './zh.js';
import en from './en.js';
import words from './words.en.js';
export const TABLES = { zh, en }, LANGS = [['zh', '中文'], ['en', 'English']], READY = false;
let cur = 'zh'; const subs = new Set();
export const lang = () => cur;
export function t(k, v) { const s = TABLES[cur][k]; if (s === undefined) throw new Error(`缺文字 ${cur} ${k}`); return v ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : s; } // 没给值的 {动作} 留给界面换成键帽
/* 中文原文就是键：L('海拔 {n} 米', { n }) 在英文下查 words.en.js，中文下原样用。数据表里的 { zh, en } 也用它取。
   填进去的值要是文字，也一起翻。英文里分单复数写 {n|次|次} 这样的形式：{n|run|runs}。查不到的记进 MISS，浏览器检查会读。
   dom.js 的 h()、put() 已经替所有静态文字和名字调过它，页面里直接写中文即可；只有拼接的句子要自己调。 */
export const WORDS = words, MISS = new Set(), hasWord = (s) => Object.hasOwn(words, s);
export function L(o, v) { if (o && typeof o === 'object') return o[cur]; let s = o; if (typeof s !== 'string') return s; if (cur !== 'zh') { if (hasWord(s)) s = words[s]; else if (/[\u4e00-\u9fff]/.test(s)) MISS.add(s); }
  return v ? s.replace(/\{(\w+)(?:\|([^|}]*)\|([^}]*))?\}/g, (m, k, one, many, at) => (!(k in v) ? m : one !== undefined ? (Number(v[k]) === 1 ? one : many) : /[a-z,] $/.test(s.slice(0, at)) ? mid(L(v[k])) : L(v[k]))) : s; }
/* 填进英文句子中间的地名，开头的 The 改成小写；写在句首的照旧 */
const mid = (s) => (cur === 'zh' ? s : String(s).replace(/^The (?=[A-Z])/, 'the '));
/* 整句的头一个字母大写，给「方向和距离打头」的句子用 */
export const cap = (s) => (cur === 'zh' ? s : s.replace(/^[a-z]/, (c) => c.toUpperCase()));
/* 开局用哪种：地址栏 > 记住的 > 浏览器 */
export function pickLang({ query, saved, nav } = {}) { if (TABLES[query]) return query; if (!READY) return 'zh'; if (TABLES[saved]) return saved; return /^zh/i.test(nav || '') ? 'zh' : 'en'; }
export function setLang(l) { if (!TABLES[l]) return cur; const ch = l !== cur; cur = l; if (typeof document !== 'undefined') { document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en'; document.title = t('app.name'); const d = document.querySelector('meta[name=description]'); if (d) d.content = t('app.desc'); } if (ch) for (const f of subs) f(l); return cur; }
export const onLang = (f) => { subs.add(f); return () => subs.delete(f); };
