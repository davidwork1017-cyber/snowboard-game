/* 流派和动作总表。纯数据，物理、人物、界面共用。改名字和数值只改这里。
   STYLES[id].params：相对「自由滑」的倍率和覆盖，由 sim.setStyle 合进物理参数。free 是空的，手感和以前完全一样。
     mul 里的键是 params.js 的路径（assist.* 指当前辅助档），值是倍数：基础手感改了，四个流派跟着变。
   玩家看得到的文字都是 { zh, en } 两份；state 和事件里只带 id，界面按语言来这里取。
   MOVES 每项：
     id / clip  动作编号和人物片段名（现在两者相同）
     slot       Q 或 E；kind 空中 air、地面 ground；batch 没做完的批次不出提示
     what       按下会发生什么（≤ 14 字）
     need       解锁条件，null = 学会流派就有。id 找到地点、act 完成活动、lines 滑完几条线路、task 小任务（n 次 / 米）
     size       档位的下限：1 小 2 中 3 大
     air        空中动作：half 转几个半圈、flip 翻几周、tilt 偏轴时身体最多歪多少度、grab 抓法（同 input.grab）、
                min 至少要多少秒滞空、tweak 板相对身体的摆幅（度，pitch 板头抬、roll 板底翻向一侧、yaw 横摆）、press 先压板再弹
     ground     地面动作：act 走哪一套（arc 压弯、hop 弹起换刃、press 压板、spin 板上转、slide 横板），其余是那一套的参数 */
const DEG = Math.PI / 180;

export const STYLES = {
  free: { id: 'free', name: { zh: '自由滑', en: 'Freeride' }, line: { zh: '哪儿都能滑', en: 'Ride anywhere' }, board: 'allmtn', stance: { front: 15, rear: -9, width: 0.55 }, params: {} },
  carve: {
    id: 'carve', name: { zh: '刻滑', en: 'Carving' }, line: { zh: '高速立刃，身体贴着雪面拉弧', en: 'High edge, high speed, body to the snow' }, board: 'carve', stance: { front: 39, rear: 27, width: 0.48 },
    params: {
      mul: { 'board.sidecut': 1.28, 'board.EI': 1.375, 'board.length': 1.051, 'board.effEdge': 1.111, 'board.waist': 0.937, 'board.drift': 0.364, 'board.detwist': 0.72, 'assist.gmax': 1.3, 'assist.leanAcc': 1.3, 'assist.lean': 1.04, 'snap.angle': 1.14, 'snap.freq': 1.22, 'body.cdaTuck': 0.88, 'edge.kShear': 1.25, 'body.cdaStand': 0.88, 'assist.rmin': 1.15, 'assist.travMax': 1.12, 'push.speed': 0.8, 'push.Lspin': 0.72, 'push.Lflip': 0.7, 'body.twist': 0.85 },
    },
  },
  flat: {
    id: 'flat', name: { zh: '平花', en: 'Butters' }, line: { zh: '慢速在板头板尾上转、按、弹', en: 'Slow presses, spins and pops' }, board: 'flat', stance: { front: 15, rear: -15, width: 0.51 },
    params: {
      mul: { 'board.sidecut': 0.841, 'board.EI': 0.542, 'board.length': 0.936, 'board.effEdge': 0.897, 'board.waist': 0.992, 'board.yawInertia': 0.731, 'assist.gmax': 1.06, 'assist.rmin': 0.6, 'push.Lspin': 1.15, 'snap.angle': 1.5, 'snap.slow': 1.5, 'snap.freq': 1.4, 'body.cdaTuck': 1.2, 'assist.twistK': 1.45, 'edge.kShear': 0.72, 'keys.start': 1.25, 'push.charge': 0.62, 'push.speed': 1.04, 'push.pop': 1.7, 'body.cdaStand': 1.25, 'assist.glide': 0.7 },
    },
  },
  park: {
    id: 'park', name: { zh: '自由式', en: 'Freestyle' }, line: { zh: '跳台、半管、天然小包上翻和转', en: 'Spin and flip off anything' }, board: 'park', stance: { front: 15, rear: -13, width: 0.6 },
    params: {
      mul: { 'board.sidecut': 0.951, 'board.length': 0.981, 'board.effEdge': 0.966, 'assist.gmax': 1.08, 'assist.rmin': 0.85, 'snap.angle': 1.25, 'snap.freq': 1.25, 'push.speed': 1.22, 'push.pop': 1.25, 'push.charge': 0.82, 'push.Lspin': 1.45, 'push.Lflip': 1.3, 'air.shapeRate': 1.2, 'assist.tol': 1.15, 'assist.leg': 1.12, 'assist.twistK': 1.15 },
    },
  },
};
export const ORDER = ['free', 'carve', 'flat', 'park'];

const air = (o) => ({ kind: 'air', air: { half: 0, flip: 0, tilt: 0, grab: 0, min: 0.5, ...o } }), ground = (o) => ({ kind: 'ground', ground: o });
const zhen = ([zh, en]) => ({ zh, en });
const T = [ // 流派、键、编号、名字、说明、批次、档位、解锁、动作参数
  ['free', 'Q', 'indy', ['抓前刃', 'Indy'], ['收腿，后手抓住前刃', 'Tuck up, back hand on the toe edge'], 1, 1, null, air({ grab: 1, min: 0.42, tweak: { roll: 10 } })],
  ['free', 'Q', 'melon', ['抓后刃', 'Melon'], ['收腿，前手抓住后刃', 'Tuck up, front hand on the heel edge'], 1, 1, null, air({ grab: 2, min: 0.46, tweak: { roll: -12, yaw: 10 } })],
  ['free', 'E', 'sp180', ['转体 180', '180'], ['跳起转半圈，倒滑落地', 'Pop a half spin, land switch'], 1, 1, null, air({ half: 1, min: 0.42 })],
  ['free', 'E', 'sp360', ['转体 360', '360'], ['跳起转一整圈', 'Pop and spin all the way around'], 1, 2, null, air({ half: 2, min: 0.72 })],
  ['free', 'Q', 'nose', ['抓板头', 'Nose grab'], ['板头抬高，前手抓住', 'Lift the nose and grab it'], 1, 2, { id: 'lone-pine' }, air({ grab: 3, min: 0.55, tweak: { pitch: 20 } })],
  ['free', 'Q', 'tail', ['抓板尾', 'Tail grab'], ['板尾抬高，后手抓住', 'Lift the tail and grab it'], 2, 2, { id: 'eyrie' }, air({ grab: 5, min: 0.55, tweak: { pitch: -20 } })],
  ['free', 'Q', 'method', ['直腿拉板', 'Method'], ['挺身把板拉到背后', 'Arch back, board pulled up behind you'], 2, 2, { id: 'col' }, air({ grab: 2, min: 0.7, tweak: { roll: -34, yaw: 26 } })],
  ['free', 'E', 'sw360', ['倒滑 360', 'Switch 360'], ['倒滑起跳转一整圈', 'Take off switch, spin all the way round'], 2, 2, { task: 'switch', n: 100 }, air({ half: 2, min: 0.72, switch: true })],
  ['free', 'E', 'sp540', ['转体 540', '540'], ['跳起转一圈半', 'One and a half spins'], 1, 3, { lines: 3 }, air({ half: 3, min: 1.02 })],
  ['free', 'Q', 'stretch', ['崖跳大伸展', 'Laid-out air'], ['空中整个人舒展开', 'Stretch out and float the drop'], 2, 3, { act: 'cliff-small' }, air({ min: 0.95, open: true, tweak: { pitch: 8 } })],
  ['free', 'E', 'slow360', ['慢转 360 抓板', 'Slow 360 Stalefish'], ['抓着板慢慢转一圈', 'One lazy spin, holding the grab'], 2, 3, { act: 'cliff-mid' }, air({ half: 2, grab: 4, min: 1.1 })],
  ['free', 'Q', 'treesweep', ['树梢扫雪', 'Treetop tap'], ['擦过树顶，伸手扫雪', 'Clear a tree, brush snow off the top'], 2, 2, { id: 'old-tree' }, air({ grab: 1, min: 0.5, tree: true, tweak: { roll: 16 } })],

  ['carve', 'Q', 'toe_drag', ['前刃扫雪', 'Toeside hand drag'], ['前刃压弯，手扫过雪面', 'Toeside turn, hand skims the snow'], 1, 1, null, ground({ act: 'arc', side: 1, g: 1.3, low: 0.55, edge: 9, dur: [0.9, 1.7], v: 7 })],
  ['carve', 'Q', 'heel_drag', ['后刃扫雪', 'Heelside hand drag'], ['后刃压弯，手扫过雪面', 'Heelside turn, hand skims the snow'], 1, 1, null, ground({ act: 'arc', side: -1, g: 1.3, low: 0.55, edge: 9, dur: [0.9, 1.7], v: 7 })],
  ['carve', 'E', 'swap', ['弹起换刃', 'Pop edge change'], ['借回弹离地，换到另一刃', 'Rebound off the snow onto the new edge'], 1, 1, null, ground({ act: 'hop', half: 0, h: 0.24, v: 7 })],
  ['carve', 'E', 'deep', ['深弯压板', 'Deep compression'], ['压低身体，拉一个深弯', 'Get low and hold one long, deep turn'], 1, 1, null, ground({ act: 'arc', side: 0, g: 1.05, low: 0.75, edge: 8, dur: [0.9, 1.9], v: 6 })],
  ['carve', 'Q', 'toe_lay', ['前刃贴地', 'Laid-out toeside'], ['整个人贴着雪面拉弧', 'Lay your whole body into a toeside arc'], 1, 2, { task: 'carve', n: 6 }, ground({ act: 'arc', side: 1, g: 1.9, low: 0.2, edge: 14, dur: [1.2, 2.2], v: 9 })],
  ['carve', 'Q', 'heel_lay', ['后刃躺倒', 'Laid-out heelside'], ['向后躺到雪面上拉弧', 'Lie back into a heelside arc'], 2, 2, { id: 'glacier-hut' }, ground({ act: 'arc', side: -1, g: 1.9, low: 0.2, edge: 14, dur: [1.2, 2.2], v: 9 })],
  ['carve', 'Q', 'push2', ['双手推雪', 'Two-hand toeside'], ['前刃压弯，双手推开雪', 'Toeside arc, both hands on the snow'], 2, 2, { act: 'gates-blue' }, ground({ act: 'arc', side: 1, g: 1.65, low: 0.3, edge: 14, dur: [1.1, 2], v: 8.5 })],
  ['carve', 'E', 'carve360', ['刻滑 360', 'Carved 360'], ['沿一条弧线转满一整圈', 'Ride one arc all the way around'], 1, 3, { act: 'gs-summit' }, ground({ act: 'loop', g: 1.6, low: 0.4, edge: 10, v: 10.5 })],
  ['carve', 'E', 'swap180', ['换刃转 180', '180 edge change'], ['弹起半圈，倒滑接弯', 'Pop a 180 and carve away switch'], 2, 2, { id: 'station' }, ground({ act: 'hop', half: 1, h: 0.3, v: 7.5 })],
  ['carve', 'E', 'layspin', ['贴地转一圈', 'Layback spin'], ['躺低身体，在雪上转一圈', 'Lie low and spin a full turn'], 2, 2, { id: 'white-sea' }, ground({ act: 'layspin', half: 2, dur: 1.5, v: 6, side: -1, lay: 61, edge: 13 })],
  ['carve', 'Q', 'ice_arc', ['冰面长弧', 'Ice arc'], ['在冰上拉一道长弧', 'Hold one long edge on ice'], 2, 2, { act: 'gs-glacier' }, ground({ act: 'arc', side: 0, g: 0.8, dur: [1.6, 2.6], v: 7, snow: 'ice' })],
  ['carve', 'Q', 'wall', ['雪墙大弯', 'Powder slash'], ['猛压一弯，扬起整面雪', 'Bury the edge, throw a wall of snow'], 2, 3, { task: 'bowl', n: 5 }, ground({ act: 'arc', side: 0, g: 1.3, slash: 24, dur: [0.8, 1.4], v: 9, snow: 'soft' })],

  ['flat', 'Q', 'press_nose', ['板头压板', 'Nose press'], ['压住板头，板尾翘起来', 'Weight on the nose, tail up'], 1, 1, null, ground({ act: 'press', end: 1, dur: 1.1, v: 2.5 })],
  ['flat', 'E', 'press_tail', ['板尾压板', 'Tail press'], ['压住板尾，板头翘起来', 'Weight on the tail, nose up'], 1, 1, null, ground({ act: 'press', end: -1, dur: 1.1, v: 2.5 })],
  ['flat', 'Q', 'nose180', ['板头转 180', 'Nose butter 180'], ['踩着板头转半圈', 'Half a turn on the nose'], 1, 1, null, ground({ act: 'spin', end: 1, half: 1, dur: 0.85, v: 2.5 })],
  ['flat', 'E', 'tail180', ['板尾弹起 180', 'Tail pop 180'], ['压板尾弹起，空中转半圈', 'Press the tail, pop a half spin'], 1, 1, null, air({ half: 1, min: 0.36, press: -1 })],
  ['flat', 'Q', 'nose360', ['板头转 360', 'Nose butter 360'], ['踩着板头转一整圈', 'Full turn on the nose'], 1, 2, { id: 'meadow' }, ground({ act: 'spin', end: 1, half: 2, dur: 1.35, v: 3 })],
  ['flat', 'E', 'tail360', ['板尾转 360', 'Tail butter 360'], ['踩着板尾转一整圈', 'Full turn on the tail'], 1, 2, { id: 'fisher' }, ground({ act: 'spin', end: -1, half: 2, dur: 1.35, v: 3 })],
  ['flat', 'Q', 'nosepop360', ['板头弹起 360', 'Nose pop 360'], ['压板头弹起，转一整圈', 'Press the nose, pop a full spin'], 2, 2, { task: 'flat', n: 4 }, air({ half: 2, min: 0.6, press: 1 })],
  ['flat', 'E', 'swaproll', ['换脚连转', 'Nose-tail roll'], ['板头板尾轮流踩着转', 'Roll nose to tail, turning all the way'], 2, 2, { task: 'flat', n: 6 }, ground({ act: 'spin', end: 1, half: 2, dur: 1.7, roll: true, v: 3 })],
  ['flat', 'Q', 'boardslide', ['横板滑转', 'Flat-spin slide'], ['板横过来滑，再转回去', 'Slide sideways, then bring it back'], 2, 1, { id: 'lake-view' }, ground({ act: 'slide', dur: 1.3, v: 3 })],
  ['flat', 'E', 'hand_spin', ['单手撑雪转', 'One-hand spin'], ['一手撑雪，板绕着手转', 'Plant a hand and spin around it'], 2, 2, { id: 'herder' }, ground({ act: 'layspin', half: 2, dur: 1.4, v: 2.5, side: 1, lay: 27, edge: 5, hand: true })],
  ['flat', 'Q', 'nose_flip', ['板头弹起后空翻', 'Nose pop backflip'], ['压板头弹起，向后翻一周', 'Press the nose, pop a backflip'], 2, 3, { id: 'spring' }, air({ flip: -1, min: 0.72, press: 1 })],
  ['flat', 'E', 'ice720', ['冰上连转 720', 'Ice 720'], ['在冰面上连转两圈', 'Two full spins on the ice'], 2, 2, { act: 'gs-lake' }, ground({ act: 'spin', end: 0, half: 4, dur: 2.3, v: 3, snow: 'ice' })],

  ['park', 'Q', 'backflip', ['后空翻', 'Backflip'], ['向后翻一整周', 'One full flip backward'], 1, 2, null, air({ flip: -1, min: 0.78 })],
  ['park', 'Q', 'frontflip', ['前空翻', 'Frontflip'], ['向前翻一整周', 'One full flip forward'], 1, 2, null, air({ flip: 1, min: 0.78 })],
  ['park', 'E', 'sp360g', ['转体 360 抓板', '360 Indy'], ['抓着前刃转一整圈', 'Full spin with an indy grab'], 1, 1, null, air({ half: 2, grab: 1, min: 0.64 })],
  ['park', 'E', 'sp540g', ['转体 540 抓板', '540 Melon'], ['抓着后刃转一圈半', 'One and a half spins with a melon'], 1, 2, null, air({ half: 3, grab: 2, min: 0.88 })],
  ['park', 'Q', 'backflip_g', ['后空翻抓板', 'Tail grab backflip'], ['后空翻，翻的时候抓板', 'Backflip, grab while upside down'], 1, 3, { act: 'bigair-park' }, air({ flip: -1, grab: 5, min: 0.95 })],
  ['park', 'Q', 'cork540', ['偏轴 540', 'Corked 540'], ['身体斜着转一圈半', 'Off-axis, one and a half spins'], 1, 2, { id: 'tooth' }, air({ half: 3, tilt: 88, grab: 2, min: 1.0 }) /* 人物是前手抓前刃（mute），五种编号里没有它 */],
  ['park', 'Q', 'handplant', ['倒立翻转 180', 'Handplant 180'], ['在墙顶单手倒立，转身下来', 'One-hand stall on the lip, turn back in'], 2, 3, { task: 'pipe', n: 3 }, air({ half: 1, tilt: 128, plant: true, min: 0.5, wall: true })],
  ['park', 'E', 'sp720', ['转体 720', '720 Stalefish'], ['抓着板转两整圈', 'Two full spins, holding the grab'], 1, 3, { act: 'fs-park' }, air({ half: 4, grab: 4, min: 1.12 })],
  ['park', 'Q', 'cork720', ['偏轴 720', 'Corked 720'], ['斜着翻一周，转两圈', 'Off-axis, two full spins'], 2, 3, { id: 'icefall' }, air({ half: 4, tilt: 118, grab: 5, min: 1.25 })],
  ['park', 'E', 'sp900', ['转体 900', '900'], ['转两圈半，倒滑落地', 'Two and a half spins, land switch'], 2, 3, { id: 'narrows' }, air({ half: 5, grab: 1, min: 1.4 })],
  ['park', 'Q', 'dbackflip', ['双周后空翻', 'Double backflip'], ['向后连翻两周', 'Two flips backward'], 2, 3, { act: 'cliff-big' }, air({ flip: -2, min: 1.5 })],
  ['park', 'E', 'dcork1080', ['双周偏轴 1080', 'Double cork 1080'], ['斜翻两周，转三圈', 'Two off-axis flips, three spins'], 2, 3, { id: 'east-ridge' }, air({ half: 2, flip: 2, count: 3, axis: 50, grab: 3, min: 1.7 }) /* 歪着轴翻两周、自转一圈，合起来看是 1080 */],
];
export const MOVES = T.map(([style, slot, id, name, what, batch, size, need, m]) => ({ id, style, slot, name: zhen(name), what: zhen(what), batch, size, need, clip: id, unlock: need ? null : 'start', ...m }));
/* 顺手动作：不在 48 个里，不用解锁、不计分，地形或时机正好时给 */
export const EXTRA = [
  { id: 'bonk', slot: 'Q', name: { zh: '蹭一下', en: 'Bonk' }, what: { zh: '用板头蹭过去', en: 'Tap it with the nose' }, kind: 'air', air: { half: 0, flip: 0, tilt: 0, grab: 0, min: 0.34, tweak: { pitch: -8 } } },
  { id: 'save_spin', slot: 'E', name: { zh: '撑一把转出来', en: 'Hand-drag save' }, what: { zh: '手撑雪，顺势转半圈站住', en: 'Hand down, spin it out, ride away' }, kind: 'ground', ground: { act: 'spin', end: 0, half: 1, dur: 0.85, v: 2.5, hand: true } },
  { id: 'kipup', slot: 'E', name: { zh: '弹起来', en: 'Kip-up' }, what: { zh: '从雪里一下弹起来接着滑', en: 'Snap back up and keep riding' }, kind: 'ground', ground: { act: 'kip', dur: 0.6 } },
  { id: 'pose_a', slot: 'Q', name: { zh: '看看风景', en: 'Take it in' }, what: { zh: '停下来站一会儿', en: 'Stop for the view' }, kind: 'ground', ground: { act: 'pose', dur: 3.2 } },
  { id: 'pose_b', slot: 'E', name: { zh: '摆个姿势', en: 'Strike a pose' }, what: { zh: '停下来摆个姿势', en: 'Stop and pose' }, kind: 'ground', ground: { act: 'pose', dur: 2.6 } },
  /* 前面有树石、原来的动作做不成了：提示当场换成它。不计分，也不断连段 */
  { id: 'dodge_l', slot: 'Q', clip: null, name: { zh: '← 闪开', en: '← Dodge' }, what: { zh: '往左拐，让开前面的东西', en: 'Cut left, clear of what’s ahead' }, kind: 'ground', ground: { act: 'dodge', side: -1, dur: 1.2 } },
  { id: 'dodge_r', slot: 'E', clip: null, name: { zh: '闪开 →', en: 'Dodge →' }, what: { zh: '往右拐，让开前面的东西', en: 'Cut right, clear of what’s ahead' }, kind: 'ground', ground: { act: 'dodge', side: 1, dur: 1.2 } },
  { id: 'check', slot: 'E', clip: null, name: { zh: '刹一下', en: 'Speed check' }, what: { zh: '两边都没空，横板减速', en: 'No way round: skid and slow down' }, kind: 'ground', ground: { act: 'check', dur: 0.7 } },
].map((m) => ({ style: 'free', size: 1, batch: 1, need: null, clip: m.id, extra: true, unlock: null, ...m }));
export const EXTRAS = Object.fromEntries(EXTRA.map((m) => [m.id, m]));
export const MOVE = Object.fromEntries(MOVES.map((m) => [m.id, m]));
export const STARTERS = MOVES.filter((m) => !m.need).map((m) => m.id);
export { DEG };
