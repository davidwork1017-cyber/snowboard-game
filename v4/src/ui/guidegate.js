/* 指路的话什么时候露面。连段、地名、解锁卡之间的空当不到 0.6 秒就先不出；出了至少留 1.2 秒，免得一闪而过。
   连段一直不断的话，憋满 12 秒照样出，得分往下挪一格（见 ui.css）。 */
export class GuideGate {
  constructor() { this.calm = 0; this.wait = 0; this.up = 0; this.on = false; }
  /* 刚露面、还没留够时间 */
  get fresh() { return this.on && this.up < 1.2; }
  /* want 有话要说；combo 正在连段；block 地名或解锁卡占着地方；off 整个收起（倒带、摔倒、页面） */
  frame(dt, { want, combo, block, off }) {
    this.calm = combo || block ? 0 : this.calm + dt; this.wait = want ? this.wait + (combo ? dt : 0) : 0; this.up = this.on ? this.up + dt : 0;
    const keep = this.fresh; return (this.on = !off && !block && (keep || (want && (this.on && !combo || this.calm > 0.6 || this.wait > 12))));
  }
}
