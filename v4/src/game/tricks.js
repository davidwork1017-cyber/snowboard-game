/* 动作识别与打分：输入 sim 的 trick 事件，输出名字、基础分。只看物理结果，不看按了什么键。 */
import { L, lang } from '../i18n/index.js';
const DEG = Math.PI / 180;
/* 序号同 sim 的 input.grab 和人物动作：1 后手抓前刃、2 前手抓后刃、3 前手抓板头、4 后手绕到身后抓后刃、5 后手抓板尾 */
export const GRABS = ['', '抓前刃', '抓后刃', '抓板头', '反手抓后刃', '抓板尾'];
export const TRICK = {
  minAir: 0.35, // 短于它的离地不算动作 s
  half: 100, flip: 320, grab: 90, airSec: 90, height: 45, // 每半圈转体、每圈空翻、抓板、每秒滞空、每米高度
  offAxis: 1.25, switchTake: 1.15, repeat: [1, 0.7, 0.45, 0.3], // 离轴、倒滑起跳加成；最近做过同样动作时的折扣
  slack: 55 * DEG, // 转体差多少还算转满
};

/* 英文只有打头的词大写，抓板的专名除外：Switch frontside 360 Indy */
const join = (p) => p.map((s, i) => (i && lang() !== 'zh' && !/^(Indy|Melon|Stalefish)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s)).join(' ').replace(/(?<=\S )(Front|Back)flip/g, (m) => m.toLowerCase());

export function describe(e, stance = 'regular') {
  const half = Math.floor((Math.abs(e.spin) + TRICK.slack) / Math.PI), flips = Math.floor((Math.abs(e.flip) + 60 * DEG) / (2 * Math.PI)), off = half > 0 && flips > 0;
  // 右转为正。左脚在前、正滑时向左转先露出胸口一侧，叫前侧；倒滑或右脚在前时相反
  const front = (e.spin < 0) === (stance !== 'goofy') !== !!e.takeSwitch, g = e.grabTime > 0.25 ? e.grab : 0, p = [];
  if (e.takeSwitch && (half || flips)) p.push('倒滑');
  if (flips) p.push(L(['', '{f}', '两周{f}', '三周{f}'][Math.min(3, flips)], { f: e.flip > 0 ? '前空翻' : '后空翻' }));
  if (half) p.push(L(front ? '前侧' : '后侧') + ' ' + half * 180);
  if (g) p.push(GRABS[g]);
  if (!p.length) p.push(e.height > 2.5 || e.time > 1.2 ? '大跳' : '直跳');
  return { name: join(p.map((s) => L(s))), key: [e.takeSwitch ? 's' : 'n', flips * Math.sign(e.flip || 1), half * (front ? 1 : -1), g].join(':'), half, flips, grab: g, off };
}

export function score(e, d, recent = 0) {
  const T = TRICK; let s = T.airSec * e.time + T.height * e.height + T.half * d.half * (1 + 0.12 * Math.max(0, d.half - 1)) + T.flip * d.flips * (1 + 0.3 * Math.max(0, d.flips - 1));
  if (d.grab) s += T.grab * Math.min(2, 0.5 + e.grabTime * 1.5);
  if (d.off) s *= T.offAxis; if (e.takeSwitch && (d.half || d.flips)) s *= T.switchTake;
  return Math.round(s * (0.35 + 0.65 * e.quality) * T.repeat[Math.min(recent, T.repeat.length - 1)]);
}
