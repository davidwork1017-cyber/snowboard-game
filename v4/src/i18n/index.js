/* 语言。t('键', {量}) 取文字；数据表里的 { zh, en } 用 L() 取。两张表的键必须一一对应，测试会查。
   setLang 立即生效：换 <html lang>、标题，再通知 onLang 的订阅者重画。?lang=zh|en 强制。
   READY：老文字还没全部译完，先不按浏览器语言自动切英文，也不在界面上放开关；?lang=en 可以提前看。全译完改成 true。 */
import zh from './zh.js';
import en from './en.js';
export const TABLES = { zh, en }, LANGS = [['zh', '中文'], ['en', 'English']], READY = false;
let cur = 'zh'; const subs = new Set();
export const lang = () => cur;
export function t(k, v) { const s = TABLES[cur][k]; if (s === undefined) throw new Error(`缺文字 ${cur} ${k}`); return v ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : s; } // 没给值的 {动作} 留给界面换成键帽
/* 数据表里的文字：{ zh, en }；还没译的老数据是普通字符串，原样返回 */
export const L = (o) => (o && typeof o === 'object' ? o[cur] : o);
/* 开局用哪种：地址栏 > 记住的 > 浏览器 */
export function pickLang({ query, saved, nav } = {}) { if (TABLES[query]) return query; if (!READY) return 'zh'; if (TABLES[saved]) return saved; return /^zh/i.test(nav || '') ? 'zh' : 'en'; }
export function setLang(l) { if (!TABLES[l]) return cur; const ch = l !== cur; cur = l; if (typeof document !== 'undefined') { document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en'; document.title = t('app.name'); const d = document.querySelector('meta[name=description]'); if (d) d.content = t('app.desc'); } if (ch) for (const f of subs) f(l); return cur; }
export const onLang = (f) => { subs.add(f); return () => subs.delete(f); };
