/* 流派面板（Tab）和动作册（暂停菜单里）。 */
import { h, swap, icon } from './dom.js';
import { STYLES, ORDER, LIVE, moveName, moveWhat, styleName } from '../game/styles.js';
import { moveNeed } from '../game/rewards.js';
import { t, L } from '../i18n/index.js';
const key = (ui, s) => h('kbd', ui.input.device === 'touch' ? s : ui.input.label(s === 'Q' ? 'act1' : 'act2'));

/* 打开时停住滑行。Tab 换到下一个学过的，点选直接换；没学的写明去哪学 */
export function stylesPage(ui) {
  const A = ui.adv, list = h('div.sts'), hint = h('p.sth'), el = h('section.pg.pg-styles', { 'data-page': 'styles' }, h('div.stp', h('h1', t('st.title')), list, hint)); let keep = null;
  const moves = (s, k) => LIVE.filter((m) => m.style === s && m.slot === k && (A.styles.learned(s) ? A.styles.usable(m) : !m.need) && !A.data.off[m.id]);
  function draw() {
    const S = A.styles, cur = A.data.style, busy = ['air', 'crash', 'getup'].includes(A.sim.state.mode); el.querySelector('h1').textContent = t('st.title');
    swap(list, ORDER.map((s) => { const ok = S.learned(s), on = s === cur, c = !ok && A.C.coaches && A.C.coaches.find((q) => q.style === s); return h('button.stc' + (on ? '.on' : '') + (ok ? '' : '.no'), { type: 'button', 'data-id': s, 'aria-pressed': String(on), 'data-first': on || null, onclick: () => (ok ? pick(s) : c && ui.lesson(s)) }, h('b', styleName(s), ok ? null : icon('lock')), h('p', L(STYLES[s].line)), ['Q', 'E'].map((k) => { const l = moves(s, k); return h('p.mv', key(ui, k), h('span', l.slice(0, 3).map((m) => moveName(m.id)).join(' · '))); }), h('em', on ? t('st.now') : ok ? (busy ? t('st.busy') : t('st.use')) : c ? [t('st.learn', { place: L(c.place) }), h('small', t('st.go'))] : t('st.locked'))); }));
    swap(hint, ui.input.device === 'touch' ? '' : ui.hud.keys(t(!busy && A.styles.next() !== cur ? 'st.hint' : 'st.hint1')) /* 换不了的时候不写 Tab */);
  }
  function pick(s) { if (s === A.data.style) return ui.back(); if (!A.setStyle(s)) return draw(); ui.back(); }
  return { el, open() { draw(); }, key(a) { if (a === 'style') { const n = A.styles.next(); if (n !== A.data.style && A.setStyle(n)) { draw(); keep = el.querySelector(`[data-id="${n}"]`); if (keep) keep.focus({ preventScroll: true }); } else ui.back(); return true; } return false; } };
}

/* 动作册：每个流派的动作、什么时候出现、做过没有、没拿到的怎么拿；常用和关掉也在这里 */
/* 怎么带方向。前翻后翻只有开了进阶操作才能自己选 */
const tip = (ui) => { const d = ui.input.device, k = d === 'key'; return [...(k ? ui.hud.keys(t('bk.tip')) : [t('bk.tips', { steer: ui.input.label('steer') })]), ...(!ui.set.advanced ? [] : k ? ui.hud.keys(t('bk.tipv')) : [' ' + t('bk.tipvs')])]; };
export function movesPage(ui, sheet) {
  let cur = null; const A = ui.adv, tabs = h('div.tabs', { role: 'tablist' }), list = h('div.gl2.mvs'), el = sheet('moves', t('bk.title'), ui, tabs, list), sum = h('span.bkc'); el.querySelector('header').append(sum);
  function draw(keep) {
    const S = A.styles, P = A.prog(), d = A.data, [a, b] = S.count(); el.querySelector('h1').textContent = t('bk.title'); sum.textContent = t('bk.count', { a, b }); swap(tabs, ORDER.map((s) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(s === cur), onclick: () => { cur = s; draw(); list.scrollTop = 0; } }, styleName(s), S.learned(s) ? null : icon('lock'))));
    const has = S.learned(cur); swap(list, LIVE.filter((m) => m.style === cur).sort((p, q) => S.got(q) - S.got(p)).map((m) => {
      const got = S.got(m), use = S.usable(m), r = d.moves[m.id], off = !!d.off[m.id], fav = !!d.fav[m.id], n = got ? null : moveNeed(m, P, A.C), btn = (on, label, f, ic) => h('button.mb', { type: 'button', 'aria-pressed': String(on), 'data-k': m.id + ic, onclick: () => { f(); A.touch(); draw(m.id + ic); } }, label);
      return h('div.mr' + (use ? '' : '.no') + (off ? '.of' : ''), key(ui, m.slot), h('div.mt', h('b', moveName(m.id)), h('span', use || got ? `${moveWhat(m.id)} · ${t(m.kind === 'air' ? 'bk.air' : 'bk.ground')}` : n.text, n && n.of > 1 ? h('em', `${n.have} / ${n.of}`) : null)), use ? h('span.mc', r && r.n ? [t('bk.done', { n: r.n }), r.perfect ? h('i', t('bk.perfect', { n: r.perfect })) : null] : t('bk.never')) : h('span.mc', got && !has ? t('bk.stylelock', { style: styleName(cur) }) : ''), use ? h('div.mo', off ? null : btn(fav, t('bk.fav'), () => S.fav(m.id, !fav), 'f'), off ? null : h('button.mb.ic1', { type: 'button', 'aria-label': t('bk.where', { name: moveName(m.id) }), title: t('bk.where', { name: moveName(m.id) }), onclick: () => ui.open('map', { sel: 'move:' + m.id }) }, icon('pin')), btn(off, off ? t('bk.on') : t('bk.off'), () => S.off(m.id, !off), 'o')) : n && n.sel ? h('div.mo', h('button.mb', { type: 'button', onclick: () => ui.open('map', { sel: n.sel }) }, t('bk.show'))) : null);
    }), h('p.tx', tip(ui))); if (keep) { const e = list.querySelector(`[data-k="${keep}"]`); if (e) e.focus({ preventScroll: true }); }
  }
  return { el, open(o = {}) { cur = o.style || cur || A.data.style; draw(); } };
}
