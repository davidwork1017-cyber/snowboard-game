/* 控制量表：主线程每帧发一份 Float32Array，引擎按名字取。tau 是引擎内的平滑时间（秒）。
   平滑放在引擎里，画面掉到 20 帧时声音也不会一级一级地跳。 */
export const SURF = ['groomed', 'windpack', 'crust', 'powder', 'ice', 'lake', 'rock', 'wood'];
export const REGIONS = ['summit', 'bowl', 'glacier', 'forest', 'canyon', 'cliffs', 'resort', 'lake'];
export const SLOTS = 6; // 同时发声的定点声源
export const KINDS = ['none', 'station', 'tower', 'village', 'icefall', 'flag', 'fire', 'rider', 'groomer'];
const D = [
  // 滑行
  ['v', 0.035, 0], ['slipV', 0.03, 0], ['edge', 0.035, 0], ['side', 0.05, 0], ['carve', 0.05, 0], ['load', 0.018, 0], ['ground', 0.012, 0],
  ['sink', 0.05, 0], ['hard', 0.08, 0.65], ['depth', 0.1, 0], ['spray', 0.08, 0], ['cross', 0.06, 0], ['temp', 1, -5], ['pan', 0.08, 0],
  ...SURF.map((s, i) => ['s_' + s, 0.07, i ? 0 : 1]),
  // 风：airU 相对风速，airAz 风从哪边来（相对视线），amb 环境风速
  ['airU', 0.12, 0], ['airAz', 0.15, 0], ['amb', 0.6, 2], ['gust', 0.6, 0.2], ['snowfall', 0.8, 0],
  // 人
  ['effort', 0.4, 0], ['motion', 0.06, 0], ['flap', 0.15, 0], ['breath', 0.3, 1], ['drag', 0.05, 0],
  // 视角与空间
  ['fp', 0.12, 0], ['yaw', 0, 0], ['lift', 0.3, 0], ['trees', 0.6, 0], ['wall', 0.6, 0], ['wallL', 0.4, 0], ['wallR', 0.4, 0], ['day', 2, 1], ['cloud', 2, 0], ['high', 1, 0],
  ...REGIONS.map((s) => ['r_' + s, 0.8, 0]),
  // 音乐
  ['mSpeed', 3, 0], ['mDark', 5, 0], ['mWonder', 2, 0],
  // 音量（已换算成线性增益）
  ['g_master', 0.06, 1], ['g_ride', 0.06, 1], ['g_wind', 0.06, 1], ['g_foley', 0.06, 1], ['g_amb', 0.06, 1], ['g_music', 0.2, 1], ['live', 0.08, 1], ['tier', 0, 2],
  ...Array.from({ length: SLOTS }, (_, i) => [['k' + i, 0, 0], ['a' + i, 0.05, 0], ['d' + i, 0.1, 100], ['q' + i, 0.1, 0]]).flat(),
];
export const NAMES = D.map((d) => d[0]);
export const TAUS = D.map((d) => d[1]);
export const DEFAULTS = Float32Array.from(D.map((d) => d[2]));
export const IDX = Object.fromEntries(NAMES.map((n, i) => [n, i]));
