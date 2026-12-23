/* 解锁条件：把存档里的进度换算成几个数，再逐条比。条件写在 content.js 的 need 里 */
import { GEAR, ENV, KIND, DIFF } from './content.js';
import { REGION_NAMES } from './explore.js';
export function progress(data, C) {
  const pois = C.pois.filter((p) => data.seen[p.id]), kinds = {}, all = {}; for (const p of C.pois) all[p.kind] = (all[p.kind] || 0) + 1; for (const p of pois) kinds[p.kind] = (kinds[p.kind] || 0) + 1;
  const lines = C.lines.filter((l) => data.lines[l.id]), reg = {}, regAll = {}; for (const p of C.pois) regAll[p.region] = (regAll[p.region] || 0) + 1; for (const p of pois) reg[p.region] = (reg[p.region] || 0) + 1; const acts = C.activities.filter((a) => data.acts[a.id]);
  return { poi: pois.length, poiAll: C.pois.length, kinds, kindAll: all, lines: lines.length, lineAll: C.lines.length, diffs: lines.reduce((s, l) => ({ ...s, [l.diff]: (s[l.diff] || 0) + 1 }), {}), acts: acts.length, actAll: C.activities.length, gold: [...lines.map((l) => data.lines[l.id].best.grade), ...acts.map((a) => data.acts[a.id].best.grade)].filter((g) => g === 3).length, reg, regAll, drop: data.stats.drop, seen: data.seen };
}
export function met(need, P) {
  if (!need) return true; if (need.all) return P.poi >= P.poiAll && P.lines >= P.lineAll; if (need.id) return !!P.seen[need.id]; if (need.grade) return P.gold >= (need.n || 1); if (need.poi) return P.poi >= need.poi; if (need.lines) return P.lines >= need.lines; if (need.acts) return P.acts >= need.acts; if (need.descent) return P.drop >= need.descent;
  if (need.region) return P.regAll[need.region] > 0 && (P.reg[need.region] || 0) >= P.regAll[need.region]; if (need.kind) return P.kindAll[need.kind] > 0 && (P.kinds[need.kind] || 0) >= P.kindAll[need.kind]; if (need.diff) return (P.diffs[need.diff] || 0) + (need.diff === 'black' ? P.diffs.double || 0 : 0) > 0; return false;
}
/* 条件的说明和进度，例如「找到 4 个地点」2 / 4 */
export function needText(need, P, C) {
  const o = (text, a, b) => ({ text, have: Math.min(a, b), of: b }); if (!need) return null; if (need.all) return o('找到全部地点，滑完全部线路', P.poi + P.lines, P.poiAll + P.lineAll); if (need.id) { const p = C && C.pois.find((q) => q.id === need.id); return o('找到' + (P.seen[need.id] || !p ? (p ? p.name : '一个地方') : '一个' + REGION_NAMES[p.region] + '的地点'), P.seen[need.id] ? 1 : 0, 1); }
  if (need.grade) return o(`拿到 ${need.n || 1} 块金牌`, P.gold, need.n || 1); if (need.poi) return o(`找到 ${need.poi} 个地点`, P.poi, need.poi); if (need.lines) return o(`滑完 ${need.lines} 条线路`, P.lines, need.lines); if (need.acts) return o(`完成 ${need.acts} 个活动`, P.acts, need.acts); if (need.descent) return o(`累计下降 ${need.descent} 米`, Math.floor(P.drop), need.descent);
  if (need.region) return o(`找齐${REGION_NAMES[need.region]}的地点`, P.reg[need.region] || 0, P.regAll[need.region] || 1); if (need.kind) return o(`找齐所有${KIND[need.kind]}`, P.kinds[need.kind] || 0, P.kindAll[need.kind] || 1); if (need.diff) return o(`滑完一条${DIFF[need.diff].name}线路`, met(need, P) ? 1 : 0, 1); return null;
}
/* 新解锁的东西；会写进 data.got */
export function claim(data, P) { const out = []; const chk = (id, need, d) => { if (!data.got[id] && met(need, P)) { data.got[id] = 1; if (need) out.push({ id, ...d }); } }; for (const s in GEAR) for (const g of GEAR[s].items) chk(g.id, g.need, { type: 'gear', slot: s, name: g.name, slotName: GEAR[s].name }); for (const k in ENV) for (const e of ENV[k]) chk(k + ':' + e.id, e.need, { type: k, name: e.name }); return out; }
export function outfit(data) { const o = {}; for (const s in GEAR) { const it = GEAR[s].items.find((g) => g.id === data.gear[s] && data.got[g.id]) || GEAR[s].items[0]; o[s] = { id: it.id, name: it.name, colors: it.c }; } return o; }
