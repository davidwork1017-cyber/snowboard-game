/* 探索内容：地点、线路、活动、装备。纯数据，坐标单位米。
   位置和 places.js 里已有的条目按 id 合并：places.js 有坐标的以它为准，这里只补名字、说明、线索。
   线路的折线、活动的旗门由 tools/explore/bake.mjs 从地形算出来，存在 lines.data.js；改了这里或地形，重跑一遍，再跑 verify.mjs。 */
import { LINES } from './lines.data.js';
import { PAR } from './par.data.js';
import { SIGNS, SOUNDS, TRAIL_ACTS } from './trail.js';
import { STYLE_ACTS } from './styleacts.js';
import { onPiste } from './school.js';
import { t, L } from '../i18n/index.js';

export const DIFF = { green: { name: '绿道', rank: 0 }, blue: { name: '蓝道', rank: 1 }, black: { name: '黑道', rank: 2 }, double: { name: '双黑', rank: 3 } };
export const KIND = { peak: '山峰', view: '观景点', start: '出发点', lift: '缆车站', village: '山脚站', hut: '木屋', landmark: '地标', sign: '路牌', secret: '隐藏地点' };
export const ACT = { gates: '旗门计时', trees: '穿林', cliff: '跳崖', bigair: '大跳', freestyle: '自由式', pipe: '半管', get link() { return t('ac.link'); }, get butter() { return t('ac.butter'); } };

/* cat：雪地车能送到，开局就能从地图上去，不用先发现（全山只有一条缆车，走到主峰要一个多小时）；r 发现半径；note 发现后显示；hint 没找到之前的线索，看地图时用，可以说东南西北；say 滑着的时候指路用，前面已经说了左前方、身后，这里就不再说东南西北 */
export const POIS = [
  // 雪场
  { id: 'resort', kind: 'lift', r: 40, name: '云脊顶站', note: '缆车到这儿为止。三条压雪道从门口分开，往南翻过山脊就没有雪道了。', hint: '坐缆车到头。' },
  { id: 'base', kind: 'village', r: 45, name: '山脚站', note: '滑累了回这儿。缆车一直开着，随时能再上去。', hint: '顺着任何一条压雪道往下滑。' },
  { id: 'patrol', kind: 'hut', r: 40, x: -1632, z: 312, name: '巡山屋', note: '巡逻队的备用屋。门边挂着一卷旧绳子，墙上记着每年第一场雪的日期。', hint: '顶站东边的缓坡上，离压雪道不远。', say: '离压雪道不远，在一片缓坡上。' },
  { id: 'old-tower', kind: 'landmark', r: 38, x: -2568, z: 72, name: '老索塔', note: '第一代缆车只剩这座塔。上面的轮子早就冻住了。', hint: '顶站西边的山包上立着一座铁塔。', say: '山包上立着一座铁塔。' },
  { id: 'halfpipe', kind: 'landmark', r: 34, pipe: true, name: '云脊半管', note: '一百五十米长，墙高五米半。直着上墙，直着下来；倒立、抓板、转体都来这儿练。管尾接绕山线，滑到底再坐缆车上来，或者沿着边上走回去。', hint: '顶站往西，绕山线外侧有一条挖出来的大槽。', say: '绕山线外侧，雪地里挖出来的一条大槽。' },
  { id: 'bigair', kind: 'landmark', r: 34, big: true, name: '云脊大跳台', note: '全山最大的跳台，两周的空翻只有这儿放得下。从牌子那儿直着往下滑就行。', hint: '半管起滑的地方往西，跟着橙色的杆子走。', say: '离半管起滑的地方不远，跟着橙色的杆子走。' },
  // 悬崖带
  { id: 'cliffs', kind: 'start', cat: true, r: 40, name: '断崖顶', note: '站在边上先看落点，再决定跳不跳。往西有几处矮的，适合先练。', hint: '顶站往南，翻过山脊。', say: '和雪场隔着一道山脊。' },
  { id: 'tooth', kind: 'landmark', cat: true, r: 36, x: -1008, z: 864, name: '犬牙石', note: '山脊上最尖的一块石头。绕到南侧能看到整个大碗。', hint: '悬崖带最东头，山脊上有块尖石头。', say: '悬崖带尽头，山脊上有块尖石头。' },
  { id: 'cliff-hut', kind: 'hut', r: 36, x: -2712, z: 552, name: '崖下小屋', note: '背靠崖壁，雪崩从屋顶上过去，屋子没事。炉灰还是新的。', hint: '从断崖顶往西滑到底，贴着林子找。', say: '在悬崖底下，贴着林子找。' },
  // 主峰
  { id: 'summit', region: 'summit', kind: 'peak', r: 45, name: '主峰', note: '全山最高的地方。天气好的时候，能看见大半座山。', hint: '一直往高处走。' },
  { id: 'col', kind: 'view', cat: true, r: 45, name: '北肩雪原', note: '北边脚下是冰湖，西边一路缓下去能滑到山脚站。', hint: '主峰北侧的平肩。', say: '主峰旁边的一块平肩。' },
  { id: 'station', kind: 'landmark', r: 40, x: 1824, z: 648, name: '气象站', note: '仪器还在转，数据不知道发给了谁。风从这里分成两股。', hint: '主峰往北的山脊上，有东西在风里转。', say: '山脊上有东西在风里转。' },
  { id: 'east-ridge', kind: 'peak', r: 38, x: 2401, z: 819, name: '东刀脊', note: '两边都是陡壁，脊顶只有几步宽。', hint: '冰川上缘往正北，看得见一道窄脊。', say: '从冰川上缘看得见，是一道窄脊。' },
  { id: 'eyrie', kind: 'view', r: 36, x: 1344, z: 24, name: '鹰台', note: '三面悬空，冰湖就在正下方。雪面上常有翅膀扫过的印子。', hint: '主峰北壁中段伸出去的一块平台。', say: '主峰壁上伸出去的一块平台。' },
  // 粉雪大碗
  { id: 'bowl', kind: 'start', cat: true, r: 45, name: '大碗上沿', note: '碗里的雪整个冬天都没人压过。从正中下去最深。', hint: '主峰往西，沿山脊走到开阔处。', say: '沿着山脊走，到开阔的地方。' },
  { id: 'fields', kind: 'start', cat: true, r: 45, name: '南坡粉雪原', note: '坡不陡，雪很深。别停，停下来就得自己走出去。', hint: '山的西南面，一大片没有树的坡。', say: '一大片没有树的坡。' },
  { id: 'lone-pine', kind: 'landmark', r: 32, x: -1896, z: 1752, name: '独松', note: '方圆一公里只有这一棵。附近的雪沟都是绕着它走的。', hint: '南坡雪原上有一棵树，只有一棵。' },
  { id: 'herder', kind: 'hut', r: 36, x: -1680, z: 2280, name: '牧人石屋', note: '夏天放羊的人住这里。石墙挡风，屋后还堆着木柴。', hint: '独松往南，过了一道浅沟。', say: '和独松隔着一道浅沟。' },
  { id: 'bowl-floor', kind: 'secret', r: 34, x: 168, z: 1584, name: '碗底', note: '四周都是坡，风吹不进来，喊一声有好几遍回音。', hint: '大碗上沿往下，偏西的凹处特别安静。', say: '大碗底下有一处凹地，特别安静。' },
  // 冰川
  { id: 'glacier', kind: 'start', cat: true, r: 45, name: '冰川上缘', note: '雪薄的地方露着蓝冰，板刃咬不住，提前转弯。', hint: '主峰往东南，一大片平缓的白。', say: '一大片平缓的白。' },
  { id: 'white-sea', kind: 'view', r: 38, x: 1848, z: 2088, name: '白海', note: '起伏的冰面一直铺到山外。傍晚整片会变成橙色。', hint: '冰川中间鼓起来的一块。' },
  { id: 'glacier-hut', kind: 'hut', r: 38, x: 1296, z: 2328, name: '冰川小屋', note: '架在桩子上，因为脚下的冰每年都在往前挪一点。', hint: '冰川西侧的平地，远远能看到屋顶。', say: '冰川边上的平地，远远能看到屋顶。' },
  { id: 'blue-wall', kind: 'secret', r: 36, x: 1104, z: 1392, name: '蓝墙', note: '主峰背后的一整面冰。太阳照进来的时候，影子都是蓝的。', hint: '主峰西南脚下，冰的颜色比别处深。', say: '在主峰脚下，冰的颜色比别处深。' },
  // 老林
  { id: 'forest', kind: 'start', cat: true, r: 40, name: '老林上口', note: '树从这里开始密起来。看树和树之间的空当，别看树。', hint: '山的北面，雪坡和林子交界的地方。', say: '雪坡和林子交界的地方。' },
  { id: 'lookout', kind: 'view', r: 34, x: 264, z: -1248, name: '瞭望台', note: '以前看山火用的。站在这里能把整片林子看完。', hint: '老林上口往北的小山包。', say: '老林上口附近的小山包。' },
  { id: 'logger', kind: 'hut', r: 36, x: -168, z: -1176, name: '伐木屋', note: '锯子还挂在墙上，门口的树桩数不清多少圈。', hint: '林子西边有块空地，中间有间屋子。', say: '林子里有块空地，中间有间屋子。' },
  { id: 'old-tree', kind: 'secret', r: 30, x: -648, z: -1152, name: '老树', note: '比周围的树都粗，几个人都抱不过来。树下的雪是空的，别靠太近。', hint: '伐木屋再往西，林子里有个小鼓包。', say: '林子深处有个小鼓包。' },
  // 峡谷
  { id: 'canyon', kind: 'start', cat: true, r: 45, name: '峡谷口', note: '两边的墙越往里越高。底下是冻住的河，可以左右冲上墙。', hint: '山脚站往东北，地面忽然裂开。', say: '地面忽然裂开的地方。' },
  { id: 'icefall', kind: 'landmark', r: 40, x: -1392, z: -1430, name: '冻瀑', note: '水是冬天第一个晚上冻住的，还保持着往下掉的样子。', hint: '顺着峡谷往里滑，左手边。', say: '在峡谷里，顺着谷底往里滑。' },
  { id: 'narrows', kind: 'secret', r: 28, x: -1489, z: -1848, name: '一线天', note: '抬头只剩一条缝。中午有几分钟太阳能照到底。', hint: '过了冻瀑继续往里，墙会靠拢。' },
  // 冰湖与草甸
  { id: 'lake', kind: 'view', cat: true, r: 60, name: '冰湖', note: '冰有一米厚，风把雪吹走以后能看见冻在里面的气泡。', hint: '主峰北边的山窝里。', say: '主峰下面的山窝里。' },
  { id: 'meadow', kind: 'view', r: 50, name: '北谷草甸', note: '夏天是一片草，现在只看得到动物走过的脚印。', hint: '冰湖的水往北流，跟着它走。', say: '冰湖的水往这边流。' },
  { id: 'fisher', kind: 'hut', r: 38, x: 2070, z: -905, name: '渔人小屋', note: '屋里有把凿冰的钎子。门口的洞口昨晚又冻上了。', hint: '冰湖东南头的岸边。', say: '冰湖岸边有间小屋。' },
  { id: 'lake-view', kind: 'view', r: 34, x: 1896, z: -1464, name: '镜台', note: '看冰湖最好的位置。没风的早上，对面的山整个倒在湖里。', hint: '冰湖东北岸的山包上。', say: '冰湖岸边的山包上。' },
  { id: 'spring', kind: 'secret', r: 32, x: 1224, z: -1656, name: '暖泉', note: '水是热的，周围一圈雪总也积不住。', hint: '冰湖北岸往上，有一处冒白汽。', say: '冰湖岸上，有一处冒白汽。' },
];

/* 线路。piste：直接用地形里压雪道的中线；via：由选线工具沿这些点找路 */
export const LINE_DEFS = [
  { id: 'around', region: 'resort', diff: 'blue', name: '绕山线', piste: 'blue', note: '压雪道里最长的一条，弯大，适合热身。' },
  { id: 'ridge', region: 'resort', diff: 'black', name: '云脊直下', piste: 'red', note: '压得很硬，从头陡到尾。' },
  { id: 'parkrun', region: 'resort', diff: 'blue', name: '公园道', piste: 'park', note: '一路三个跳台，绕开也行。' },
  { id: 'northface', region: 'summit', diff: 'double', name: '北壁长落', via: [[1824, 640], [1700, -780]], opt: { cap: 42 }, note: '从气象站一直掉到冰湖边，落差一千米。中段要找对出口。' },
  { id: 'long', region: 'summit', diff: 'black', name: '一路到底', via: [[1690, 980], [-900, -800]], opt: { cap: 32 }, note: '近四公里，从北肩滑回山脚站。腿会先受不了。' },
  { id: 'westshoulder', region: 'summit', diff: 'black', name: '西肩', via: [[1000, 1250], [300, -100]], opt: { cap: 38 }, note: '开阔的陡坡，背风面雪更厚。' },
  { id: 'bowlcenter', region: 'bowl', diff: 'black', name: '大碗中线', via: [[359, 1330], [-900, 1900]], opt: { cap: 36 }, note: '深粉，坡度够，可以把弯画到最大。' },
  { id: 'southbowl', region: 'bowl', diff: 'black', name: '南碗长弯', via: [[900, 2050], [-800, 2300]], opt: { cap: 36 }, note: '从冰川西沿翻下来，后半段越来越缓。' },
  { id: 'wander', region: 'bowl', diff: 'green', name: '南坡漫游', via: [[-1945, 1775], [-2780, 1480]], opt: { cap: 26 }, note: '从独松旁边出发，一路缓坡，看看风景。' },
  { id: 'icefield', region: 'glacier', diff: 'blue', name: '冰川大道', via: [[1990, 1420], [2750, 2880]], opt: { cap: 30, ice: 6 }, note: '宽得没有边，留意发蓝的地方。' },
  { id: 'whiteedge', region: 'glacier', diff: 'blue', name: '白海边', via: [[1500, 1900], [1900, 2880]], opt: { cap: 30, ice: 6 }, note: '沿着冰面的起伏走，像在浪里。' },
  { id: 'oldwood', region: 'forest', diff: 'blue', name: '老林西坡', via: [[225, -972], [-1080, -1500]], opt: { cap: 28, tree: 0.6 }, note: '树距刚好够转弯，不用急。' },
  { id: 'northwood', region: 'forest', diff: 'black', name: '北林', via: [[-260, -1850], [-1260, -2150]], opt: { cap: 34, tree: 1 }, note: '树更密，坡更陡，出口在冻河边上。' },
  { id: 'gully', region: 'canyon', diff: 'blue', name: '引水沟', via: [[-321, 110], [-1016, -732]], opt: { cap: 30 }, note: '顺着夏天的水沟滑进峡谷口，两边都能借墙。' },
  { id: 'rim', region: 'canyon', diff: 'black', name: '谷沿缺口', via: [[-700, -1650], [-1060, -1575], [-1160, -1560], [-1270, -1585], [-1375, -1640]], opt: { cap: 36, tree: 0.8 }, note: '穿过林子，从东墙唯一的缺口下到冻河。' },
  { id: 'lakeside', region: 'lake', diff: 'blue', name: '湖东坡', via: [[2650, -1150], [1900, -880]], opt: { cap: 28 }, note: '稀疏的树和缓坡，终点就是冰面。' },
  { id: 'steps', region: 'cliffs', diff: 'double', name: '三级崖', via: [[-1900, 450], [-2700, 900]], opt: { cap: 42 }, note: '一级比一级高。有绕行的路，也有不绕的。' },
];

/* 活动。along：沿某条线摆旗门（step 门距、off 摆幅、half 门宽的一半）；at：起点和朝向（跳崖、自由式） */
export const ACT_DEFS = [
  { id: 'gates-blue', kind: 'gates', region: 'resort', name: '绕山线旗门', note: '红蓝门交替，漏一个加 3 秒，漏得多就没有金牌。' },
  { id: 'bigair-park', kind: 'bigair', region: 'resort', name: '公园大跳', note: '三个跳台，三跳的分数加起来。', radius: 500 },
  { id: 'fs-park', kind: 'freestyle', region: 'resort', name: '公园自由式', note: '90 秒，动作不要重复。', at: [-1985, 226], time: 90, radius: 1200 },
  { id: 'bigair-ridge', kind: 'bigair', region: 'resort', name: '云脊大跳', note: '只跳一次。按住 {crouch} 直着滑到台口，别拐弯，能在空中待两秒。', radius: 420, big: true },
  { id: 'pipe-run', kind: 'pipe', region: 'resort', name: '一管到底', note: '一趟里每落稳一个动作，下一个就多算一点。摔了从头累计，已得的分不丢。', pipe: true },
  { id: 'gs-summit', kind: 'gates', region: 'summit', name: '西肩大回转', note: '门距大，速度快，提前一个门看线。', along: 'westshoulder', from: 90, to: 1150, step: 96, off: 4, half: 10 },
  { id: 'cliff-cornice', kind: 'cliff', region: 'summit', name: '雪檐', note: '落地坡很陡，板头对准坡下。', at: [1500, 215] },
  { id: 'cliff-back', kind: 'cliff', region: 'summit', name: '背脊落差', note: '起跳前有一小段缓坡，别冲太快。', at: [462, 1020] },
  { id: 'gs-bowl', kind: 'gates', region: 'bowl', name: '大碗粉雪旗门', note: '深粉里重心靠后，弯画圆一点。', along: 'bowlcenter', from: 120, to: 1150, step: 95, off: 3, half: 10 },
  { id: 'fs-bowl', kind: 'freestyle', region: 'bowl', name: '大碗自由式', note: '100 秒，雪厚，摔了不疼。', at: [366, 1333], time: 100, radius: 1600 },
  { id: 'cliff-bowl', kind: 'cliff', region: 'bowl', name: '碗沿', note: '不高，第一次跳崖可以来这儿。', at: [642, 1830] },
  { id: 'gs-glacier', kind: 'gates', region: 'glacier', name: '冰川速降', note: '门少，坡直，压低身体。', along: 'icefield', from: 80, to: 1500, step: 120, off: 9, half: 9 },
  { id: 'fs-glacier', kind: 'freestyle', region: 'glacier', name: '白海自由式', note: '冰面的起伏就是跳台。', at: [1500, 1900], time: 90, radius: 1400 },
  { id: 'cliff-glacier', kind: 'cliff', region: 'glacier', name: '冰缘', note: '从冰川边上跳进下面的雪盆。', at: [2496, 1344] },
  { id: 'trees-west', kind: 'trees', region: 'forest', name: '西坡穿林', note: '穿过老林滑到底，用时越短越好。', along: 'oldwood', from: 60, to: 1250, step: 100, off: 0, half: 24 },
  { id: 'trees-north', kind: 'trees', region: 'forest', name: '北林穿林', note: '林子更密，一路没有喘气的地方。', along: 'northwood', from: 50, to: 1050, step: 90, off: 0, half: 22 },
  { id: 'cliff-canyon', kind: 'cliff', region: 'canyon', name: '跳进峡谷', note: '从西墙跳到冻河上，谷底是硬雪，收好腿。', at: [-1545, -1663] },
  { id: 'cliff-canyon2', kind: 'cliff', region: 'canyon', name: '西墙', note: '起跳点窄，落点宽。', at: [-1590, -2319] },
  { id: 'trees-rim', kind: 'trees', region: 'canyon', name: '谷沿穿林', note: '穿过林子，从东侧的缺口滑进峡谷。', along: 'rim', from: 45, to: 700, step: 85, off: 0, half: 20 },
  { id: 'cliff-small', kind: 'cliff', region: 'cliffs', name: '矮崖', note: '四五米高，落在斜坡上，练落地用。直着出去，落地前板头朝下坡，腿别绷直。', at: [-1386, 396] },
  { id: 'cliff-mid', kind: 'cliff', region: 'cliffs', name: '二级崖', note: '滞空两秒左右，来得及抓一下板。', at: [-2330, 625] },
  { id: 'cliff-big', kind: 'cliff', region: 'cliffs', name: '高崖', note: '先走到边上看一眼。', at: [-1320, 651] },
  { id: 'gs-lake', kind: 'gates', region: 'lake', name: '湖岸回转', note: '绕着树走，终点在冰面上，记得早点刹。', along: 'lakeside', from: 50, to: 780, step: 70, off: 4, half: 8 },
  { id: 'cliff-lake', kind: 'cliff', region: 'lake', name: '北岸跳台', note: '落点在湖北岸的雪坡上。', at: [1776, -1644] },
  { id: 'trees-lake', kind: 'trees', region: 'lake', name: '草甸林道', note: '湖的北边一条短坡，滑到草甸边上。', line: { via: [[1600, -2130], [1500, -2560]], opt: { cap: 34, tree: 1 } }, from: 66, to: 420, step: 58, off: 0, half: 20 },
];

/* 装备：只改外观。need 是解锁条件，见 rewards.js */
export const GEAR = {
  jacket: { name: '外套', items: [
    { id: 'j-signal', name: '信号橙', c: ['#dd5427', '#22292f'] }, { id: 'j-moss', name: '苔绿', c: ['#48553f', '#c9b98a'], need: { poi: 4 } }, { id: 'j-ink', name: '墨色', c: ['#1c242c', '#e2552a'], need: { lines: 3 } }, { id: 'j-ice', name: '冰川蓝', c: ['#8fb7c8', '#17313f'], need: { region: 'glacier' } }, { id: 'j-dusk', name: '暮紫', c: ['#574a63', '#e0a15c'], need: { poi: 20 } }, { id: 'j-snow', name: '雪白', c: ['#e6eaec', '#8b949b'], need: { grade: 3, n: 5 } }] },
  pants: { name: '裤子', items: [
    { id: 'p-sand', name: '沙色', c: ['#b29a74'] }, { id: 'p-ink', name: '墨色', c: ['#1b2127'], need: { descent: 3000 } }, { id: 'p-stone', name: '岩灰', c: ['#5c6167'], need: { region: 'bowl' } }, { id: 'p-pine', name: '松绿', c: ['#2f463c'], need: { region: 'forest' } }, { id: 'p-rust', name: '铁锈', c: ['#8a4427'], need: { acts: 6 } }] },
  helmet: { name: '头盔', items: [
    { id: 'h-black', name: '哑黑', c: ['#1a1d20'] }, { id: 'h-bone', name: '骨白', c: ['#dcd9d0'], need: { tale: 4 } }, { id: 'h-slate', name: '石板蓝', c: ['#46596a'], need: { lines: 6 } }, { id: 'h-amber', name: '琥珀', c: ['#c98a2b'], need: { kind: 'hut' } }, { id: 'h-red', name: '巡逻红', c: ['#a8271f'], need: { tale: 14 } }] },
  goggles: { name: '雪镜', items: [
    { id: 'g-amber', name: '琥珀片', c: ['#c8742a'] }, { id: 'g-smoke', name: '烟灰片', c: ['#3b4147'], need: { kind: 'view' } }, { id: 'g-green', name: '浅绿片', c: ['#5e9c82'], need: { region: 'lake' } }, { id: 'g-blue', name: '蓝镀膜', c: ['#3e74a8'], need: { region: 'summit' } }, { id: 'g-rose', name: '玫瑰片', c: ['#b1596b'], need: { kind: 'secret' } }] },
  board: { name: '板面', items: [
    { id: 'b-birch', name: '桦木', c: ['#c9ab7c', '#2a2f33'] }, { id: 'b-contour', name: '等高线', c: ['#e8ecee', '#2b5c86'], need: { lines: 1 } }, { id: 'b-raven', name: '渡鸦', c: ['#191c20', '#7c858c'], need: { diff: 'black' } }, { id: 'b-ember', name: '炭火', c: ['#2a1d1a', '#d9552b'], need: { region: 'cliffs' } }, { id: 'b-rime', name: '雾凇', c: ['#b9d3dc', '#ffffff'], need: { region: 'canyon' } }, { id: 'b-summit', name: '全山', c: ['#12384a', '#f0c14b'], need: { all: true } }] },
};
/* 天气和时段：自动变化一开始就有，固定某一种要解锁 */
export const ENV = {
  weather: [{ id: 'auto', name: '自动' }, { id: 'clear', name: '晴' }, { id: 'thin', name: '薄云', need: { poi: 3 } }, { id: 'snow', name: '降雪', need: { poi: 6 } }, { id: 'sunset', name: '日落', need: { id: 'white-sea' } }, { id: 'storm', name: '暴风雪', need: { id: 'station' } }],
  time: [{ id: 'auto', name: '自动' }, { id: 'hold', name: '停在现在' }, { id: '7.5', name: '清晨' }, { id: '12', name: '正午', need: { poi: 3 } }, { id: '16.8', name: '傍晚', need: { poi: 6 } }, { id: '21', name: '夜晚', need: { tale: 12 } }],
};

/* 半管的位置来自地形数据（T.meta.pipe）。没有补丁文件时没有这条管，地点和活动也就不出现 */
/* 地点、传送落点和活动起点：管口上方 20 m，偏一侧 4 m，斜 15° 对着第一面墙。照提示玩的玩家一趟上墙近 5 次，四分之三是中、大动作；起点放到 30 m 以上进管太快，只够上三四次 */
const PIPE_IN = [-20, 4, -.26], PIPE_POI = [-17, 0, -.26]; // 地点和传送落点往下挪 3 m：起滑处坡 30°，地点不放在 28° 以上
/* 超大跳台的起滑处（T.meta.bigair，来自 bigair.js） */
const bigStart = (T) => { const k = T.meta && T.meta.bigair; return k ? { x: k.x + k.dx * k.start, z: k.z + k.dz * k.start, yaw: k.heading } : null; };
const pipeAt = (T, s, t = 0, turn = 0) => { const p = T.meta && T.meta.pipe; if (!p) return null; const g = p.grid; return { x: g.x + g.dx * s - g.dz * t, z: g.z + g.dz * s + g.dx * t, tx: g.dx, tz: g.dz, yaw: p.yaw + turn, len: p.len }; };
const hyp = Math.hypot, fallYaw = (T, x, z) => { const f = T.fall ? T.fall(x, z) : { x: 0, z: -1 }; return Math.atan2(f.x, -f.z); };
/* 折线：按路程取点，返回 {len, at(d) → {x,z,tx,tz}} */
export function polyline(p) {
  const s = [0]; for (let i = 1; i < p.length; i++) s.push(s[i - 1] + hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); const len = s[s.length - 1];
  const raw = (d) => { d = Math.max(0, Math.min(len, d)); let lo = 0, hi = p.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= d) lo = m; else hi = m - 1; } const f = (d - s[lo]) / (s[lo + 1] - s[lo] || 1), a = p[lo], b = p[lo + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  return { len, at(d) { const [x, z] = raw(d), a = raw(d - 14), b = raw(d + 14), l = hyp(b[0] - a[0], b[1] - a[1]) || 1; return { x, z, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l }; } };
}
export function gatesAlong(pts, { from, to, step, off, half, end: wide = 0 /* 终点半宽，不写就是 14 和门宽里大的那个 */ }) { const L = polyline(pts), out = [], end = Math.min(to, L.len - 30); for (let d = from, i = 0; d <= end; d += step, i++) { const g = L.at(d), o = off * (i % 2 ? 1 : -1); out.push({ i, x: g.x - g.tz * o, z: g.z + g.tx * o, tx: g.tx, tz: g.tz, half, color: i % 2 ? 'blue' : 'red' }); } return { gates: out, start: L.at(Math.max(0, from - 36)), finish: { ...L.at(end + Math.min(step, L.len - end - 4)), half: wide || Math.max(14, half) } }; }

/* 把内容接到地形上。不改 T；返回 {pois, lines, activities, lifts}，活动格式和 Game / Run 要的一致 */
export function buildContent(T) {
  const base = new Map((T.pois || []).map((p) => [p.id, p])), pois = [], lines = [], activities = [];
  for (const p of [...POIS, ...SIGNS]) { const b = base.get(p.id), k = p.pipe ? pipeAt(T, ...PIPE_POI) : p.big ? bigStart(T) : null, x = b ? b.x : k ? k.x : p.x, z = b ? b.z : k ? k.z : p.z; if (x === undefined) continue; pois.push({ ...p, ...(SOUNDS[p.id] ? { sound: SOUNDS[p.id] } : {}), ...(p.id === 'icefall' ? { sx: -1422, sz: -1419 } : {}), x, z, yaw: k ? k.yaw : b && b.yaw !== undefined ? b.yaw : fallYaw(T, x, z), region: p.region || regionOf(T, x, z) }); base.delete(p.id); }
  for (const b of base.values()) pois.push({ r: 40, note: '', hint: '', ...b, region: regionOf(T, b.x, b.z) }); // places.js 新加的条目，没写说明也照样能发现
  const pistes = new Map(((T.meta && T.meta.pistes) || []).map((p) => [p.id, p]));
  for (const d of LINE_DEFS) { const baked = LINES[d.id], pts = d.piste && pistes.has(d.piste) ? pistes.get(d.piste).line.slice(0, -2) : baked && baked.pts; if (!pts) continue; lines.push(makeLine(T, { ...d, pts, par: PAR[d.id] })); }
  const acts = new Map((T.activities || []).map((a) => [a.id, a]));
  for (const d of [...ACT_DEFS, ...TRAIL_ACTS]) {
    const b = acts.get(d.id); acts.delete(d.id); const o = { id: d.id, kind: d.kind, name: d.name, note: d.note, region: d.region, par: PAR[d.id], ...(d.radius ? { radius: d.radius } : {}), ...(d.time ? { time: d.time } : {}), ...(d.gold ? { gold: d.gold } : {}), ...(d.par ? { par: d.par } : {}), ...(d.wide ? { wide: true } : {}) };
    if (b) { activities.push({ ...b, ...o, par: b.par || o.par }); continue; }
    if (d.pipe) { const s = pipeAt(T, ...PIPE_IN); if (s) { const f = pipeAt(T, s.len + 16); activities.push({ ...o, start: { x: s.x, z: s.z, yaw: s.yaw }, checkpoints: [], finish: { x: f.x, z: f.z, tx: f.tx, tz: f.tz, half: 24 } }); } continue; }
    if (d.big) { const s = bigStart(T), k = T.meta && T.meta.bigair; if (s) activities.push({ ...o, start: s, checkpoints: [{ i: 0, x: k.x, z: k.z, h: k.h, table: k.table }] }); continue; }
    if (d.at) activities.push({ ...o, start: { x: d.at[0], z: d.at[1], yaw: fallYaw(T, ...d.at) }, checkpoints: [] });
    else if (d.along || d.line || d.pts) { const l = d.pts ? d : d.along ? lines.find((q) => q.id === d.along) : LINES[d.id]; if (!l) continue; const g = gatesAlong(l.pts, d), s = g.start; activities.push({ ...o, start: { x: s.x, z: s.z, yaw: Math.atan2(s.tx, -s.tz) }, checkpoints: g.gates, finish: g.finish }); }
  }
  for (const d of STYLE_ACTS) { const s = onPiste(T, d.along, d.d, d.side || 0); if (!s) continue; const { name, note, along, d: at, side, kicker, ...o } = d, k = kicker !== undefined && T.meta.kickers && T.meta.kickers[kicker], a = { ...o, start: s, checkpoints: k ? [{ x: k.x, z: k.z, tx: k.dx, tz: k.dz }] : [] }; Object.defineProperties(a, { name: { get: () => L(name), enumerable: true }, note: { get: () => L(note), enumerable: true } }); activities.push(a); }
  for (const b of acts.values()) activities.push({ note: '', region: regionOf(T, b.start.x, b.start.z), ...b });
  return { pois, lines, activities, lifts: T.lifts || [] };
}
const regionOf = (T, x, z) => (T.region ? T.region(x, z).id : 'resort');
/* 线路的检查点：每 130 m 左右一个，左右各宽 45 m，允许自己找线 */
export function makeLine(T, d) {
  { const L = polyline(d.pts); let k = 0, h = T.height(...d.pts[0]) + 1; for (let q = 5; q <= Math.min(80, L.len / 4); q += 5) { const g = L.at(q), y = T.height(g.x, g.z); if (y > h) { h = y; k = q; } } if (k) { const g = L.at(k); let s = 0; d = { ...d, pts: [[g.x, g.z], ...d.pts.filter((p, i, a) => { if (i) s += hyp(p[0] - a[i - 1][0], p[1] - a[i - 1][1]); return s > k + 4; })] }; } } // 起点前面有个小坎就挪到坎顶，免得一上来先爬坡
  const L = polyline(d.pts), n = Math.max(3, Math.round(L.len / 130)), cps = []; for (let i = 1; i <= n; i++) { const g = L.at(L.len * i / n); cps.push({ x: g.x, z: g.z, tx: g.tx, tz: g.tz, half: i === n ? 55 : 45, d: L.len * i / n }); }
  const s = L.at(0), e = L.at(L.len), h0 = T.height(s.x, s.z), h1 = T.height(e.x, e.z); return { ...d, start: { x: s.x, z: s.z, yaw: Math.atan2(s.tx, -s.tz) }, end: { x: e.x, z: e.z }, cps, len: Math.round(L.len), drop: Math.round(h0 - h1), path: L };
}
