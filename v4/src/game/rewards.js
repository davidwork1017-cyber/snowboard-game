/* 解锁条件：把存档里的进度换算成几个数，再逐条比。条件写在 content.js 的 need 里 */
import { GEAR, ENV, KIND, DIFF } from './content.js';
import { REGION_NAMES } from './explore.js';
import { TALES } from './trail.js';
import { LIVE, ORDER, STYLES } from './styles.js';
import { t, L } from '../i18n/index.js';
export function progress(data, C) {
  const pois = C.pois.filter((p) => data.seen[p.id]), kinds = {}, all = {}; for (const p of C.pois) all[p.kind] = (all[p.kind] || 0) + 1; for (const p of pois) kinds[p.kind] = (kinds[p.kind] || 0) + 1;
  const lines = C.lines.filter((l) => data.lines[l.id]), reg = {}, regAll = {}; for (const p of C.pois) regAll[p.region] = (regAll[p.region] || 0) + 1; for (const p of pois) reg[p.region] = (reg[p.region] || 0) + 1; const acts = C.activities.filter((a) => data.acts[a.id]);
  return { poi: pois.length, poiAll: C.pois.length, kinds, kindAll: all, lines: lines.length, lineAll: C.lines.length, diffs: lines.reduce((s, l) => ({ ...s, [l.diff]: (s[l.diff] || 0) + 1 }), {}), acts: acts.length, actAll: C.activities.length, gold: [...lines.map((l) => data.lines[l.id].best.grade), ...acts.map((a) => data.acts[a.id].best.grade)].filter((g) => g === 3).length, reg, regAll, drop: data.stats.drop, tales: Object.keys(TALES).filter((k) => data.seen[k]).length, taleAll: Object.keys(TALES).length, seen: data.seen, did: data.acts, task: data.task || {} };
}
export function met(need, P) {
  if (!need) return true; if (need.act) return !!P.did[need.act]; if (need.task) return (P.task[need.task] || 0) >= need.n; if (need.all) return P.poi >= P.poiAll && P.lines >= P.lineAll; if (need.id) return !!P.seen[need.id]; if (need.grade) return P.gold >= (need.n || 1); if (need.poi) return P.poi >= need.poi; if (need.lines) return P.lines >= need.lines; if (need.acts) return P.acts >= need.acts; if (need.descent) return P.drop >= need.descent; if (need.tale) return P.tales >= need.tale;
  if (need.region) return P.regAll[need.region] > 0 && (P.reg[need.region] || 0) >= P.regAll[need.region]; if (need.kind) return P.kindAll[need.kind] > 0 && (P.kinds[need.kind] || 0) >= P.kindAll[need.kind]; if (need.diff) return (P.diffs[need.diff] || 0) + (need.diff === 'black' ? P.diffs.double || 0 : 0) > 0; return false;
}
/* 条件的说明和进度，例如「找到 4 个地点」2 / 4 */
export function needText(need, P, C) {
  const o = (text, a, b) => ({ text, have: Math.min(a, b), of: b }); if (!need) return null; if (need.all) return o(L('找到全部地点，滑完全部线路'), P.poi + P.lines, P.poiAll + P.lineAll); if (need.id) { const p = C && C.pois.find((q) => q.id === need.id); return o(!p ? L('找到一个地方') : P.seen[need.id] ? L('找到{at}', { at: p.name }) : L('找到{at}的一个地点', { at: REGION_NAMES[p.region] }), P.seen[need.id] ? 1 : 0, 1); }
  if (need.grade) return o(L('拿到 {n} 块金牌', { n: need.n || 1 }), P.gold, need.n || 1); if (need.poi) return o(L('找到 {n} 个地点', { n: need.poi }), P.poi, need.poi); if (need.lines) return o(L('滑完 {n} 条线路', { n: need.lines }), P.lines, need.lines); if (need.acts) return o(L('完成 {n} 个活动', { n: need.acts }), P.acts, need.acts); if (need.descent) return o(L('累计下降 {n} 米', { n: need.descent }), Math.floor(P.drop), need.descent); if (need.tale) return o(L('看过 {n} 张老秦的纸条', { n: need.tale }), P.tales, need.tale);
  if (need.region) return o(L('找齐{at}的地点', { at: REGION_NAMES[need.region] }), P.reg[need.region] || 0, P.regAll[need.region] || 1); if (need.kind) return o(L('找齐所有{kind}', { kind: KIND[need.kind] }), P.kinds[need.kind] || 0, P.kindAll[need.kind] || 1); if (need.diff) return o(L('滑完一条{diff}线路', { diff: DIFF[need.diff].name }), met(need, P) ? 1 : 0, 1); return null;
}
/* 新解锁的东西；会写进 data.got */
export function claim(data, P) { const out = []; for (const m of LIVE) if (m.need && !data.got['mv:' + m.id] && met(m.need, P)) { data.got['mv:' + m.id] = 1; out.push({ id: 'mv:' + m.id, type: 'move', move: m }); } const chk = (id, need, d) => { if (!data.got[id] && met(need, P)) { data.got[id] = 1; if (need) out.push({ id, ...d }); } }; for (const s in GEAR) for (const g of GEAR[s].items) chk(g.id, g.need, { type: 'gear', slot: s, name: g.name, slotName: GEAR[s].name }); for (const k in ENV) for (const e of ENV[k]) chk(k + ':' + e.id, e.need, { type: k, name: e.name }); return out; }
export function outfit(data) { const o = {}; for (const s in GEAR) { const it = GEAR[s].items.find((g) => g.id === data.gear[s] && data.got[g.id]) || GEAR[s].items[0]; o[s] = { id: it.id, name: it.name, colors: it.c }; } return o; }
/* 动作怎么拿到：一句话，先说做什么。地点直接写名字，走近就学会 */
export function moveNeed(m, P, C) {
  const n = m.need, o = (text, a = 0, b = 1) => ({ text, have: Math.min(a, b), of: b }); if (!n) return o(t('bk.start', { style: L(STYLES[m.style].name) })); if (n.id) { const p = C.pois.find((q) => q.id === n.id); return { ...o(t('nd.poi', { name: L(p.name) }), met(n, P) ? 1 : 0), sel: 'poi:' + n.id }; }
  if (n.act) { const a = C.activities.find((q) => q.id === n.act); return { ...o(t('nd.act', { name: L(a.name) }), met(n, P) ? 1 : 0), sel: 'act:' + n.act }; } if (n.lines) return o(t('nd.lines', { n: n.lines }), P.lines, n.lines); return o(t('nd.' + n.task, { n: n.n }), P.task[n.task] || 0, n.n);
}
/* 眼下最好拿的一个动作：只看会用的流派，近的地点优先。指路只推荐这一个 */
export function nextMove(data, P, C, pos, height) { let b = null, bc = 1e9; for (const m of LIVE) { if (!m.need || data.got['mv:' + m.id] || !data.styles[m.style]) continue; const n = m.need, q = n.id ? C.pois.find((p) => p.id === n.id) : n.act ? (C.activities.find((a) => a.id === n.act) || {}).start : null; const c = q ? Math.hypot(q.x - pos.x, q.z - pos.z) + Math.max(0, height(q.x, q.z) - pos.y) * 9 : 2600; if (c < bc) { bc = c; b = { move: m, x: q && q.x, z: q && q.z, cost: c }; } } return b; }
export { ORDER };
