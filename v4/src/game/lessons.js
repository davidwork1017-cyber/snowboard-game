/* 上手提示：看玩家正在干什么，碰到用得上的时候才说一句；自己做过的就不再提。没有教学关，也不拦人。
   when：现在适不适合说；done：看状态和事件，返回 true 表示学会了。text 里的 {动作} 由界面换成当前设备的按键 */
export const LESSONS = [
  { id: 'steer', text: '{steer} 转弯', when: (c) => c.st.mode === 'ride' && c.rode > 1 && c.st.speed > 2, done: (c) => (c.m.steer = (c.m.steer || 0) + (Math.abs(c.inp.steer) > 0.4 && c.st.speed > 2 ? c.dt : 0)) > 1.6 },
  { id: 'brake', text: '按住 {brake} 把板横过来，减速', when: (c) => c.st.mode === 'ride' && c.st.speed > 9, done: (c) => (c.m.brake = (c.m.brake || 0) + (c.inp.brake > 0.5 && c.st.speed > 3 ? c.dt : 0)) > 0.8 },
  { id: 'crouch', text: '按住 {crouch} 压低身体，滑得更快', when: (c) => c.st.mode === 'ride' && c.rode > 14 && c.st.speed > 4 && c.st.speed < 13, done: (c) => (c.m.crouch = (c.m.crouch || 0) + (c.inp.crouch > 0.5 && c.st.speed > 4 ? c.dt : 0)) > 1.5 },
  { id: 'jump', text: '按住 {jump} 蓄力，松开起跳', when: (c) => c.st.mode === 'ride' && c.rode > 22 && c.st.speed > 5 && c.has('steer'), done: (c) => c.ev('land', (e) => !e.minor && c.m.pop) || (c.ev('pop') && ((c.m.pop = 1), false)) },
  { id: 'spin', text: '起跳后按 {steer} 转体，按 {grab} 抓板', when: (c) => c.has('jump') && c.st.mode === 'ride' && c.st.speed > 6 && c.rode > 40, done: (c) => c.ev('trick', (e) => Math.abs(e.spin) > 2 || e.grab) },
  { id: 'push', text: '停下来了。按住 {push} 蹬着走', when: (c) => c.st.mode === 'ride' && c.slow > 2.5 && c.st.normal.y > 0.985, done: (c) => (c.m.push = (c.m.push || 0) + (c.st.mode === 'skate' ? c.dt : 0)) > 1.2 },
  { id: 'hike', text: '往上走：按 {interact} 把板扛起来', when: (c) => c.st.mode === 'ride' && c.slow > 5 && c.st.normal.y <= 0.985, done: (c) => c.st.mode === 'hike' },
  { id: 'unhike', text: '再按一次 {interact} 穿板，接着滑', when: (c) => c.st.mode === 'hike' && c.hiked > 9, done: (c) => c.ev('hike', (e) => !e.on) },
  { id: 'lift', text: '这里能坐缆车，按 {interact} 上去', when: (c) => c.nearLift, done: (c) => c.st.mode === 'lift' },
  { id: 'liftlook', text: '{look} 四处看看。按住 {jump} 直接到顶', when: (c) => c.st.mode === 'lift', done: (c) => c.ev('lift', (e) => !e.on) },
  { id: 'map', text: '新地方会记在地图上。按 {map} 打开', when: (c) => c.found >= 1 && c.st.mode !== 'air' && c.sinceFind > 7, done: (c) => c.opened.map },
  { id: 'rewind', text: '摔了也没事。按住 {rewind} 往回倒几秒', when: (c) => c.crashed > 0 && c.sinceCrash < 9 && c.sinceCrash > 1.2, done: (c) => c.ev('rewind') },
  { id: 'view', text: '按 {view} 换成第一人称看看', when: (c) => c.st.mode === 'ride' && c.rode > 100, done: (c) => c.opened.view },
];
export class Lessons {
  constructor(data) { this.data = data; this.m = {}; this.rode = this.slow = this.hiked = 0; this.crashed = 0; this.sinceCrash = 1e3; this.sinceFind = 1e3; this.now = null; this.gap = 1.5; this.tries = {}; this.opened = {}; this.events = []; }
  opened_(k) { this.opened[k] = true; }
  step(dt, st, inp, simEvents, info, emit) {
    if (['ride', 'air'].includes(st.mode) && st.speed > 1.5) this.rode += dt; this.slow = st.mode === 'ride' && st.speed < 0.8 ? this.slow + dt : 0; this.hiked = st.mode === 'hike' ? this.hiked + dt : 0; this.sinceCrash += dt; this.sinceFind += dt; for (const e of simEvents) if (e.type === 'crash') { this.crashed++; this.sinceCrash = 0; } if (info.justFound) this.sinceFind = 0;
    const c = { st, inp, dt, m: this.m, rode: this.rode, slow: this.slow, hiked: this.hiked, crashed: this.crashed, sinceCrash: this.sinceCrash, sinceFind: this.sinceFind, found: info.found, nearLift: info.nearLift, opened: this.opened, has: (k) => !!this.data[k], ev: (t, f) => simEvents.some((e) => e.type === t && (!f || f(e))) };
    for (const l of LESSONS) if (!this.data[l.id] && l.done(c)) { this.data[l.id] = 1; if (this.now && this.now.id === l.id) { emit('lessonDone', { id: l.id }); this.now = null; this.gap = 2.5; } }
    if (this.now) { this.now.t += dt; if (this.now.t > 11 || (this.now.t > 4 && !LESSONS.find((l) => l.id === this.now.id).when(c))) { emit('lessonEnd', { id: this.now.id }); this.now = null; this.gap = 9; } return; }
    if ((this.gap -= dt) > 0 || info.busy) return; const l = LESSONS.find((q) => !this.data[q.id] && (this.tries[q.id] || 0) < 3 && q.when(c)); if (l) { this.tries[l.id] = (this.tries[l.id] || 0) + 1; this.now = { id: l.id, text: l.text, t: 0 }; emit('lesson', { id: l.id, text: l.text }); }
  }
}
