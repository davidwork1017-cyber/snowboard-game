/* 一天的钟：时刻（0–24）→ 太阳、月亮、谁在打光。纯函数，回放一致。
   约定同 state.js：方位 0 = 正北(-z)，顺时针；高度弧度。 */
const D = Math.PI / 180, LAT = 46 * D, sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function body(ha, dec) { const s = Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(ha), e = Math.asin(s), a = Math.atan2(-Math.sin(ha) * Math.cos(dec), Math.sin(dec) * Math.cos(LAT) - Math.cos(dec) * Math.cos(ha) * Math.sin(LAT)); return [e, (a + 2 * Math.PI) % (2 * Math.PI)]; }
/* 返回 { hour, sunElev, sunAzim, trueElev, trueAzim, night, light }
   sunElev/sunAzim 是正在打光的那个天体（白天太阳、夜里月亮），night 0..1 是月光占比，light 0..1 是直射光强（交接时降到 0，方向在暗处切换） */
export function sunAt(hour) {
  const h = ((hour % 24) + 24) % 24, [te, ta] = body((h - 12.2) / 24 * 2 * Math.PI, -11 * D), [me0, ma] = body((h - 23.6) / 24 * 2 * Math.PI, 14 * D), me = Math.max(me0, 4 * D), night = sm(-3.4 * D, -8.5 * D, te), moon = te < -3.0 * D;
  return { hour: h, trueElev: te, trueAzim: ta, night, sunElev: moon ? me : Math.max(te, .35 * D), sunAzim: moon ? ma : ta, light: moon ? sm(-3.4 * D, -7.5 * D, te) : sm(-1.6 * D, .9 * D, te) };
}
/* 时间流速：白天走得慢，夜里（20 点到次日 6 点）快一倍。u 是一天里的份额 0..1 */
export function hourOf(u) { u = ((u % 1) + 1) % 1 * 19; return u < 14 ? 6 + u : (20 + (u - 14) * 2) % 24; }
export function shareOf(h) { h = ((h % 24) + 24) % 24; return (h >= 6 && h <= 20 ? h - 6 : 14 + ((h > 20 ? h - 20 : h + 4) / 2)) / 19; }
