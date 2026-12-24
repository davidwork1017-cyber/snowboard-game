/* 山上的路牌和老秦的纸条：把地点一处一处串起来。纯数据。
   路牌也是地点（kind: 'sign'），立在自然滑下来会经过的地方；模型由 src/app/signs.js 按这份数据立起来。
   TALES：在某个地点发现的一张纸条。text 是纸条上写的，to 是它指向的下一处；会优先成为接下来的指路目标。 */
export const SIGNS = [
  { id: 's-fork', kind: 'sign', r: 38, x: -1925, z: 105, name: '岔路牌', note: '木牌上三个箭头，字都磨掉了。右边那个用红漆重新描过。', hint: '顺着坡往下一点，坡中间立着块木牌。' },
  { id: 's-red', kind: 'sign', r: 38, x: -1938, z: -105, name: '陡坡牌', note: '牌子上写着：陡。下面有人添了一句：真的陡。', hint: '云脊直下的半腰，雪道边上。' },
  { id: 's-park', kind: 'sign', r: 38, x: -1726, z: 116, name: '台子上头', note: '再往下就是第一个跳台。牌子边上插着一把铲雪的铁锹。', hint: '公园道上，第一个跳台前面。' },
  { id: 's-tower', kind: 'sign', r: 38, x: -1740, z: -115, name: '缆塔脚下', note: '头顶就是缆车。抬头招招手，偶尔有人也朝你招手。', hint: '顺着缆车线往下，塔底下有块牌子。' },
  { id: 's-kicker', kind: 'sign', r: 38, x: -1492, z: -186, name: '跳台边', note: '牌子上画了个飞起来的小人，落地的姿势不太好看。', hint: '公园道中段，跳台旁边的坡上。' },
  { id: 's-lower', kind: 'sign', r: 38, x: -1337, z: -386, name: '望站坡', note: '从这儿能看见山脚站的屋顶。', hint: '山脚站往上，最后一段坡的半腰。' },
  { id: 's-bend', kind: 'sign', r: 38, x: -2249, z: -45, name: '大弯牌', note: '绕山线从这儿往外兜。画了只兔子，耳朵特别长。', hint: '绕山线头一个大弯，坡最缓的地方。' },
  { id: 's-west', kind: 'sign', r: 38, x: -2209, z: -407, name: '西坡牌', note: '下午三点以后，这一面就晒不着太阳了。', hint: '绕山线最西边，弯折回来的地方。', say: '绕山线弯折回来的地方。' },
  { id: 's-east', kind: 'sign', r: 38, x: -1180, z: -120, name: '崖脚', note: '崖底下雪又深又缓，拐弯一多就停住了。牌子背后靠着一根旧滑雪杖，谁走累了谁拄。', hint: '雪场东边那道崖的底下，雪很深。', say: '一道崖的底下，雪很深。' },
  { id: 's-open', kind: 'sign', r: 38, x: -985, z: -425, name: '空坡牌', note: '这面坡没有雪道，也没什么人来。往下看得见山脚站的灯。', hint: '崖脚再往下，那片空荡荡的雪坡快到底的地方。', en: { name: 'Open Slope Sign', note: 'No runs here and hardly anyone comes by. You can see the base station lights below.', hint: 'Below the foot of the cliff, near the bottom of the wide empty slope.' } },
  { id: 's-wild', kind: 'sign', r: 38, x: -1966, z: -352, name: '岔道牌', note: '两条雪道中间没人压过的坡，牌子上只写了两个字：随便。', hint: '云脊直下和绕山线中间，那片没压过的雪坡。' },
  { id: 's-far', kind: 'sign', r: 38, x: -1961, z: -547, name: '听风牌', note: '牌子上钻了一排小孔，风大的时候会响。', hint: '绕山线过了西坡，风口上。' },
  { id: 's-edge', kind: 'sign', r: 38, x: -1761, z: -236, name: '脊尾牌', note: '云脊到这儿变宽了，雪也软下来。', hint: '云脊直下的后半段，脊快到头的地方。' },
  { id: 's-steep', kind: 'sign', r: 38, x: -1522, z: -448, name: '缓坡牌', note: '陡的那段过去了。回头看看，真是从上面下来的。', hint: '云脊直下最陡那段的底下。' },
  { id: 's-blue', kind: 'sign', r: 38, x: -1598, z: -641, name: '林边牌', note: '绕山线拐到这里，左边就是林子。冬天能看见狐狸的脚印。', hint: '绕山线快到底的地方，靠着林子。' },
  { id: 's-cliff', kind: 'sign', r: 38, x: -2294, z: 484, name: '矮墙牌', note: '牌子背面刻着一行字：先看，再跳。', hint: '翻过顶站南边的山脊，偏西的坡上。', say: '和雪场隔着一道山脊，在坡上。' },
  { id: 's-snow', kind: 'sign', r: 38, x: -1720, z: 1480, name: '雪埋牌', note: '只露出半截。去年冬天整块都埋在下面。', hint: '南坡雪原上半截露出来的木牌。' },
  { id: 's-bowl', kind: 'sign', r: 38, x: -150, z: 1560, name: '碗中牌', note: '在碗里容易分不清方向，看见这块牌就是到了一半。', hint: '大碗正中间，往下滑到一半的地方。' },
  { id: 's-ridge', kind: 'sign', r: 38, x: 724, z: 831, name: '避风牌', note: '背风的一小块平地。上山的人都在这儿歇脚。', hint: '从大碗上沿往主峰走，半路上。', say: '大碗上沿和主峰之间，半路上。' },
  { id: 's-ice', kind: 'sign', r: 38, x: 1950, z: 1755, name: '测冰杆', note: '杆子上每年划一道线，最高的一道已经比人高了。', hint: '冰川上缘往南，冰面上插着一根杆。', say: '冰面上插着一根杆。' },
  { id: 's-wood', kind: 'sign', r: 38, x: 40, z: -1080, name: '树洞牌', note: '钉在空树干边上。里面塞过信，现在只有松果。', hint: '老林上口往里一点，两棵大树中间。' },
  { id: 's-gorge', kind: 'sign', r: 38, x: -1230, z: -1090, name: '冻河牌', note: '脚下就是河。把耳朵贴在冰上，能听见水声。', hint: '进了峡谷口，沿着谷底走。' },
  { id: 's-shore', kind: 'sign', r: 38, x: 1988, z: -1171, name: '湖岸牌', note: '牌子上记着每年封湖的日子，今年来得早。', hint: '冰湖东岸，坡刚变缓的地方。', say: '冰湖岸边，坡刚变缓的地方。' },
];

export const TALES = {
  's-fork': { text: '新来的，别急着往底下冲。缆塔底下我也钉了块牌子，先去那儿。老秦', to: 's-tower' },
  's-red': { text: '压雪车也怕这段坡，得用钢缆拽着下。滑累了往左靠，脊尾上有块牌子能歇脚。老秦', to: 's-edge' },
  's-bend': { text: '兔子是我孙女画的，她说兔子就长这样。顺着道往下，西坡还有一块。老秦', to: 's-west' },
  's-west': { text: '我爱在这儿吃午饭，对面一整排山都看得见。吃完接着走，前面风口能听见响。老秦', to: 's-far' },
  's-east': { text: '这片雪吃板子，板头朝着坡下，别拐，一口气就出去了。底下那片空坡上还有一块牌子。老秦', to: 's-open' },
  's-open': { text: '这片坡我留着没压，一个人滑正好。往左走就是山脚站，进屋喝口热的。老秦', to: 'base' },
  's-wild': { text: '没压过的雪才好玩，腿放软，别往后坐。滑出去往左，风口上还有一块牌子。老秦', to: 's-far' },
  's-far': { text: '孔是我一个一个钻的，本来想钻成一首歌，没成。靠着林子往下走。老秦', to: 's-blue' },
  's-edge': { text: '腿软了吧，我头一回滑也是。底下还有一段，滑完就缓了。老秦', to: 's-steep' },
  's-steep': { text: '这块牌子最好钉，因为大家都愿意在这儿停。往左前面走，能望见站房。老秦', to: 's-lower' },
  's-park': { text: '跳之前先慢慢滑过一遍，看好落在哪儿。下一块牌子也在台子边上。老秦', to: 's-kicker' },
  's-tower': { text: '缆车坏过一回，我在这座塔上待了四个钟头，正好把整座山看了一遍。往下滑，跳台边上还有一张。老秦', to: 's-kicker' },
  's-kicker': { text: '这台子是我和徒弟堆的。他第一跳就扎进雪里，只剩两只脚在外面。再往下，望得见站房。老秦', to: 's-lower' },
  's-lower': { text: '站房的炉子一直烧着，进去暖暖手。缆车也从那儿上。老秦', to: 'base' },
  's-blue': { text: '林子里那只狐狸认得我，见了你可能会躲。往右一直滑，就是山脚站。老秦', to: 'base' },
  base: { text: '坐缆车上去，别急着往下滑。顶站西边的山包上，有我待了十一年的老索塔。老秦', to: 'old-tower' },
  resort: { text: '巡山屋的钥匙在门框上头。墙上的日期接着往下记，别断了。老秦', to: 'patrol' },
  patrol: { text: '今年第一场雪，十月十九。备用的绳子我送到崖下小屋去了，要用就去拿。老秦', to: 'cliff-hut' },
  'old-tower': { text: '轮子冻住那年，我就不开缆车，改巡山了。站在这儿往南看，矮墙那边的坡最好滑。老秦', to: 's-cliff' },
  's-cliff': { text: '跳之前我都数三下。数到三还不想跳，就绕过去，不丢人。底下的小屋背靠着崖。老秦', to: 'cliff-hut' },
  'cliff-hut': { text: '雪崩从屋顶过去的时候，声音像火车。炉灰要是还热，就是牧人刚来过，他住在南边。老秦', to: 'herder' },
  herder: { text: '他的羊夏天在草甸，冬天只剩他一个。他说碗底喊一声有人答应，我没敢去试。老秦', to: 'bowl-floor' },
  's-snow': { text: '找不到路就朝那棵松树走，全坡只有它一棵。老秦', to: 'lone-pine' },
  'lone-pine': { text: '我年轻的时候它就这么高。往南走，过了浅沟有间石屋。老秦', to: 'herder' },
  's-bowl': { text: '雪太深，牌子我一年往上拔三回。偏西边的凹处最安静。老秦', to: 'bowl-floor' },
  'bowl-floor': { text: '喊了。答应我的是我自己。歇脚的地方在往主峰的半路上。老秦', to: 's-ridge' },
  's-ridge': { text: '到这儿还不累，就接着往上。山顶的石堆里压着最后一张。老秦', to: 'summit' },
  's-ice': { text: '冰每年往前挪一点，小屋也跟着挪。下回来，它就不在这儿了。老秦', to: 'glacier-hut' },
  'glacier-hut': { text: '气象站的机器还在转，我每个月去抄一次数，抄了也不知道寄给谁。老秦', to: 'station' },
  station: { text: '今天的风，七级。山顶就在南边，挑个没风的日子去。老秦', to: 'summit' },
  's-wood': { text: '徒弟小时候往树洞里塞信，写给山神的。我替山神回过两封。伐木屋在西边。老秦', to: 'logger' },
  logger: { text: '他们走那年，把最粗的那棵留下了，说砍不动。其实是舍不得。老秦', to: 'old-tree' },
  lookout: { text: '在这儿守了三个夏天，一场火也没等到。这样最好。老秦', to: 'logger' },
  'old-tree': { text: '摸一下就好，别靠着，底下是空的。老秦', to: 'canyon' },
  's-gorge': { text: '水还在底下走。往里滑，左手边那面冰是一个晚上冻上的。老秦', to: 'icefall' },
  icefall: { text: '那天晚上我就在这儿，听着水声一点一点没了。再往里，墙会靠到一起。老秦', to: 'narrows' },
  narrows: { text: '正午来，光能照到底，一共七分钟。我数过。老秦', to: 's-wood' },
  's-shore': { text: '打鱼的老何就住岸边。他不爱说话，但会给你盛碗汤。老秦', to: 'fisher' },
  fisher: { text: '他说没风的早上去东北边的小山包，山会倒过来。我去看了，是真的。老秦', to: 'lake-view' },
  'lake-view': { text: '看完了就绕到北岸去，雪地里有个地方是热的。老秦', to: 'spring' },
  spring: { text: '脚泡进去就不想走了。我在这儿想好了退休的事。老秦', to: 'summit' },
  summit: { text: '能上到这儿，这座山你就算认得了。以后的牌子归你钉。老秦', to: null },
};
/* 坐缆车时闲聊几句，每段一句，按次序说，说完从头来 */
export const LIFT_TALK = ['底下那三条雪道，从这儿看分得清清楚楚。', '南边那道山脊后面就是悬崖带，坐到顶翻过去就是。', '山顶那团白的不是云，是风把雪吹起来了。', '北面黑乎乎的一片是老林，树最高的有三十多米。', '脚下这几座塔，每一座老秦都爬过。', '远处那一大片平的白是冰川，看着近，走过去要一天。', '天气好的时候，从这儿能看见冰湖反光。'];

/* 有声音的地点：冻瀑滴水开裂、屋里烧着炉子。空屋（冰川小屋、伐木屋）没有火 */
export const SOUNDS = { icefall: 'icefall', patrol: 'fire', herder: 'fire', fisher: 'fire' };
/* 半山腰的两个活动，滑着滑着就会碰上 */
export const TRAIL_ACTS = [
  { id: 'gates-fork', kind: 'gates', region: 'resort', name: '岔路小回转', note: '六道门，坡缓，门宽，随便绕绕。', pts: [[-1920, 96], [-1910, 74], [-1898, 56], [-1876, 22], [-1853, -11], [-1834, -46], [-1821, -83], [-1806, -118], [-1770, -168], [-1736, -210], [-1700, -250]], from: 40, to: 365, step: 42, off: 4, half: 8, par: 34, wide: true },
  { id: 'gates-red', kind: 'gates', region: 'resort', name: '陡坡回转', note: '八道门，坡陡，早点转。', along: 'ridge', from: 285, to: 640, step: 48, off: 5, half: 8, par: 36, wide: true },
  { id: 'fs-mid', kind: 'freestyle', region: 'resort', name: '半坡自由式', note: '60 秒，跳一下、转半圈都算分。', at: [-1722, -128], time: 60, radius: 900, wide: true },
  { id: 'fs-open', kind: 'freestyle', region: 'resort', name: '空坡自由式', note: '45 秒，雪厚，摔了不疼，想怎么跳都行。', at: [-1060, -320], time: 45, radius: 600, wide: true, en: { name: 'Open Slope Jam', note: '45 seconds in deep, soft snow. Try anything.' } },
];
/* 路过时的招呼 */
export const INVITE = { gates: '有一排旗门，靠过去就能开始', trees: '林子里有条穿林的路，靠过去就能开始', cliff: '前面有个能跳的崖，靠过去看看', bigair: '有跳台，靠过去就能开始', freestyle: '这片坡适合玩动作，靠过去就能开始', line: '一条线路从这儿开始，顺着滑就会计时' };
