/* 底部那一条（小提示、活动邀请、步行提示、缆车、倒带……）放哪儿：默认在正中，压到人的腿就让开。
   先往下挪；下面不够就挪到人旁边，优先空得多的一侧；两边都放不下，就尽量往下。
   纯计算，单位像素。bar 是居中时的 { x 中心, w, top, bottom }；foot 是 { x, y 板子位置, half 腿和板占的半宽 }；left right 是两侧能用到的边界；floor 是最低能到哪 */
export function lowSpot({ bar, foot, left, right, floor, gap = 10 }) {
  if (!foot || foot.y + gap <= bar.top || Math.abs(foot.x - bar.x) >= bar.w / 2 + foot.half + gap) return { x: 0, y: 0 };
  const down = Math.max(0, floor - bar.bottom), need = foot.y + gap - bar.top; if (need <= down) return { x: 0, y: need };
  const r = foot.x + foot.half + gap, l = foot.x - foot.half - gap - bar.w, okR = r + bar.w <= right, okL = l >= left; if (!okR && !okL) return { x: 0, y: down };
  const roomR = right - r - bar.w, roomL = l - left, to = okR && (!okL || roomR >= roomL) ? r : l; return { x: to + bar.w / 2 - bar.x, y: 0 };
}
/* 腿和板在屏幕上占的地方。a 板子中间，m 离人 0.8 米对应多少像素，ends 板头板尾。板头朝着镜头时，近的那头比中间低得多，按低的那头算 */
export function footBox(a, m, ends = []) {
  const half = Math.max(24, m); let x0 = a.x - half, x1 = a.x + half, y = a.y + m * 0.12; for (const e of ends) { if (!(e.d > 0.6) || !(e.y > a.y) || Math.abs(e.x - a.x) > m * 3) continue; y = Math.max(y, e.y); x0 = Math.min(x0, e.x - m * 0.25); x1 = Math.max(x1, e.x + m * 0.25); } return { x: (x0 + x1) / 2, y, half: (x1 - x0) / 2 };
}
/* 挪过以后的那一条是不是又压到腿了 */
export const onLeg = (b, f) => !!f && f.y > b.top + 2 && Math.abs(f.x - b.x) < b.w / 2 + f.half;
export class LowBar {
  constructor(el, sides) { this.el = el; this.sides = sides; this.x = this.y = 0; this.hold = 0; this.cur = null; }
  /* feet() 给板子在屏幕上的 { x, y, half }，第一人称给 null。挪开以后至少停 0.8 秒，不来回跳；这期间又压到腿了，隔 0.25 秒就能再让；新出来的一条直接出现在该在的地方，不滑过去 */
  frame(dt, feet, u) {
    const c = [...this.el.children].find((e) => e.classList.contains('on')); this.hold -= dt; if (!c) { this.cur = null; return; } const w = c.offsetWidth, h = c.offsetHeight, fresh = this.cur !== c || Math.abs(w - this.w) > 2; const f = feet(); if (!fresh && this.hold > (onLeg(this.at, f) ? 0.55 : 0)) return;
    this.cur = c; this.w = w; this.hold = 0.8; const W = innerWidth, H = innerHeight, bottom = this.el.offsetTop + this.el.offsetHeight; let left = u, right = W - u; for (const e of this.sides) { const r = e.getBoundingClientRect(); if (!r.width || Math.abs((r.left + r.right) / 2 - W / 2) < W * 0.1) continue; if (r.right < W / 2) left = Math.max(left, r.right + u); else if (r.left > W / 2) right = Math.min(right, r.left - u); }
    const s = lowSpot({ bar: { x: W / 2, w, top: bottom - h, bottom }, foot: f, left, right, floor: H - u * 0.4 }); if (!fresh && (this.x || this.y) && (s.x || s.y) && !onLeg(this.at, f)) return; /* 现在的位置还不挡，就不跟着人晃 */ this.at = { x: W / 2 + s.x, w, top: bottom - h + s.y }; if (Math.abs(s.x - this.x) < 3 && Math.abs(s.y - this.y) < 3) return; this.x = s.x; this.y = s.y; this.el.style.transition = fresh ? 'none' : 'transform .25s'; this.el.style.transform = `translate(calc(-50% + ${s.x.toFixed(1)}px), ${s.y.toFixed(1)}px)`;
  }
}
/* 目标标记落在画面上方中间时会和得分、大提示、解锁卡、课程字叠在一起：那几样在的时候标记先收起来。罗盘上还看得到方向 */
export const markBusy = (x, y, W, H, low = 0.46) => Math.abs(x - W / 2) < H * 0.3 && y < H * low;
