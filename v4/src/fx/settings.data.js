/* 「镜头溅雪」设置和按画质的档位。纯数据，界面、存档、雪效共用。 */
export const SPLASH = { key: 'splash', name: '镜头溅雪', def: 'full', options: [{ id: 'off', name: '关' }, { id: 'low', name: '少' }, { id: 'full', name: '正常' }] };
/* 倍率：镜头雪的数量 */
export const SPLASH_K = { off: 0, low: 0.45, full: 1 };
/* 画质：lens 镜头雪的倍率（低只有场景雪），near 朝镜头飞的雪粒，grains 特技颗粒倍率 */
export const TIERS = { low: { lens: 0, near: 0, grains: 0.35 }, mid: { lens: 0.5, near: 0.5, grains: 0.6 }, high: { lens: 1, near: 1, grains: 1 }, ultra: { lens: 1, near: 1.2, grains: 1.4 } };
/* 视野保护：始终干净的中央椭圆（占屏宽、屏高的比例）、整屏覆盖上限 */
export const SAFE = { w: 0.60, h: 0.65, cover: 0.25, center: 0.02 };
