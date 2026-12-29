# 探索玩法和界面：接入说明

地图上去哪、发现了什么、滑了哪条线、存档和全部界面都在这里。规则在 `src/game/`，不依赖浏览器；界面在 `src/ui/`，只依赖规则层和一个由主程序提供的 `host` 对象。两边都没有第三方库，不发外部请求。

每个页面有什么、提示何时出何时收、规则和数值，写在 `docs/game.md`。

## 先看效果

```bash
python3 -m http.server 8123           # 在仓库根目录起，打开 http://localhost:8123/
```

## 接到主程序

```js
import { Sim } from './sim/index.js';
import { Game } from './game/index.js';
import { Store } from './game/save.js';
import { buildContent } from './game/content.js';
import { Adventure, SIM_PARAMS } from './game/adventure.js';
import { UI } from './ui/index.js';

const T = await loadTerrain();
const content = buildContent(T);
const sim = new Sim({ terrain: T, params: SIM_PARAMS });
const game = new Game({ sim, terrain: T, activities: content.activities });
const store = new Store();
const adv = new Adventure({ sim, terrain: T, game, store, content });
const ui = new UI({ root: document.querySelector('#ui'), adv, host, name: '滚落线' });
await ui.title();                     // 载入出生点附近的地形，停在主菜单

function frame(dt) {                  // dt 用固定步长，比如 1/60
  ui.step(dt);                        // 读输入，推进物理、玩法、探索和界面，最后清空事件
  // 之后按 sim.state 摆人物和镜头，渲染
}
```

页面里要有一个占满画面的容器和样式表：

```html
<link rel="stylesheet" href="src/ui/ui.css">
<div id="ui" style="position:fixed"></div>
```

想自己控制每一步，就把 `ui.step(dt)` 拆开写。`ui.begin(dt)` 返回 `null` 时，这一帧物理不要走（暂停、传送、倒带中）。

```js
const input = ui.begin(dt);
if (input) { sim.step(dt, input); game.update(dt); adv.update(dt, input); }
ui.after(dt);                         // 必须在清空事件之前调
sim.events.length = game.events.length = adv.events.length = 0;
```

### host：主程序要提供什么

每一项都可以不写，不写就没有对应的效果。

| 名字 | 什么时候调 | 说明 |
|---|---|---|
| `project(x, z, y)` | 每帧 | 地图上一点在屏幕上的位置 `{ x, y, on, hid, d }`，画面里的方向标用。不写就没有方向标 |
| `yaw()` | 每帧 | 返回镜头朝向（弧度，0 朝北，向东为正），指南针按它画。不写就用人物朝向 |
| `look(dx, dy)` | 拖动画面或推右摇杆 | 像素量，灵敏度和上下反转都已算好，直接加到镜头上 |
| `scene(名字, 部位)` | 换页面 | `title`、`play`、`pause`、`map`、`gear` 等。`gear` 时把镜头转到人物，人物最好偏右，左侧有面板 |
| `start()` | 主菜单点了开始 | 把镜头从主菜单机位接回人物 |
| `apply(键, 值, 全部设置)` | 改了设置 | 画质、视角、晃动、雪镜、音量等由主程序生效。开局时自己读一遍 `ui.set` |
| `setGear(装备)` | 开局、换装 | `{ jacket: { id, name, colors }, pants, helmet, goggles, board }` |
| `setEnv({ weather, time })` | 开局、改天气时间 | `auto` 表示由主程序自己变化 |
| `rewind(开关)` | 倒带开始和结束 | 倒带时可以清掉雪粉、压低声音 |
| `arrived()` | 传送之后、画面淡回之前 | 可以返回 Promise，等画面准备好再淡回 |
| `events(sim, game, adv)` | 每帧 | 三组事件，给音效和粒子用，清空之前调。只有用 `ui.step` 时才会调 |
| `photo` | 拍照模式 | 见下 |

`host.photo` 有四个方法：

- `enter()` 返回当前镜头 `{ x, y, z, yaw, pitch, fov }`，`fov` 是竖直视角的度数。
- `set({ x, y, z, yaw, pitch, roll, fov, mm, fstop, focus })` 每次变化都调，角度用弧度，对焦距离用米。
- `capture()` 返回 `Promise<Blob>`，PNG 图片。
- `exit()` 还原镜头。

### 幽灵

`adv.ghost` 不为空而且 `adv.ghost.on` 为真时，用 `adv.ghost.pose` 摆一个半透明的人。最佳成绩的回放会自动录、自动放，界面不用管。

### 建议的物理参数

`SIM_PARAMS` 现在是空的。步行速度由 `params.js` 的 `walk` 按坡度和雪深定，这里不改。

## 操作

| 动作 | 键盘 | 手柄 | 触屏 |
|---|---|---|---|
| 转弯 | A D | 左摇杆 | 左侧摇杆 |
| 加速、刹车 | W、S | RT、LT | 摇杆往上、往下 |
| 起跳（按住蓄力） | 空格 | A | 跳跃 |
| 做动作 | Q、E | X、Y | 屏幕上的提示 |
| 开始活动、上缆车、和教练说话 | E | Y | 点提示条 |
| 看四周 | 鼠标 | 右摇杆 | 拖动画面 |
| 步行、上板 | F | 按下左摇杆 | 慢下来时出现的按钮 |
| 换流派 | Tab | RB | 点屏幕下方的流派名 |
| 倒带（按住） | R | LB | 倒带 |
| 重来 | G | 十字键右 | 点结算里的「再来一次」 |
| 地图、暂停 | M、Esc | 视图键、菜单键 | 右上角 |
| 换视角 | C | 按下右摇杆 | 暂停菜单 |

回安全点、拍照、换指路目标、换装备都在暂停菜单里。五个抓板键 J K L U I 要先在设置里打开「进阶操作」。

步行时四个方向跟着镜头走，E 不上下板。走路和上下板时不出动作提示。踩着板站定 2 秒后，只出「看看风景」和「摆个姿势」；步行提示亮着时，这两个也让位。

键位可以在设置里改。玩家已经把 F 或 G 绑给别的动作时，步行和重来依次改用后面空着的键（`input.js` 的 `SPARE`），不动玩家自己的设置。坐缆车时按住起跳键 0.45 秒直接到顶。

## 流派、动作和课程

有四个流派：自由滑、刻滑、平花、自由式。每个流派、每个动作叫什么，写在 `src/game/styles.data.js`，触发条件由物理判断。

- **动作提示**：物理在 `sim.state.offers` 里给出现在做得了的动作，一个键最多一个。界面（`src/ui/prompt.js`）据此显示按键和动作名，外圈收到底时按下最准。
- **能用哪些动作**：`src/game/styles.js` 的 `Styles` 按存档算出来，交给 `sim.setMoves()`。48 个动作都开放。`BATCH` 改回 1 就只开第一批 25 个，其余的在界面上也看不到。
- **学新动作**：条件写在动作的 `need` 里，有找到地点、完成活动、滑完几条线路、小任务四种。前两种的地方插着一块旧滑雪板（`src/app/boards.js`）。学到后，指南针会标出附近一处能试的地方（`src/game/tryspot.js`），做成一次、过了一段时间或走远了就不再标。时间和距离的上限看那个地方有多远，近的是 4 分钟、900 米。
- **动作在哪能做**：`src/game/spots.data.js` 由 `tools/sim/places.mjs` 用真物理普查得出。动作册里每个会的动作都有地图按钮，点了会打开地图并标到指南针上。地形改过以后要重新普查。
- **老存档**：第一次进来先用一页说清新按键（`src/ui/pages.js` 的 `newsPage`），只出现一次。
- **一跳只算一次分**：Q、E 做的一跳按动作计分，不再另算一份旧的抓板、转体分。同一个动作连着做，分数会变少。
- **文字不抢着出**：纸条、上手提示和活动邀请一次只出现一样；连着做动作时不出上手提示；计时滑线路时不邀请别的活动。
- **底部提示条让腿**：小提示、活动邀请、步行、缆车、倒带共用一套位置（`src/ui/lowbar.js`）。压到腿时先往下挪，不够就挪到人旁边空得多的一侧；第一人称不动。
- **课程**：`src/game/school.js`。新存档从基础课开始，另外三门课各有一位教练站在坡上。每一步做到了才进下一步，做不到就原地重来，太久没做成会放行。课程可以跳过，也能从暂停菜单重上。上完一门课就学会对应的流派，并且当场换上。 上课时只亮这一步要用的键，写在每一步的 `keys` 里。
- **流派活动**：`src/game/styleacts.js`，8 个。开始时会自动换成需要的流派。

## 内容清单

写在 `src/game/content.js`。

| 区域 | 地点 | 线路 | 活动 |
|---|---|---|---|
| 雪场 | 云脊顶站、山脚站、巡山屋、老索塔 | 绕山线（蓝）、云脊直下（黑）、公园道（蓝） | 绕山线旗门、公园大跳、公园自由式 |
| 主峰刀脊 | 主峰、气象站、东刀脊、鹰台 | 北壁长落（双黑）、一路到底（黑）、西肩（黑） | 西肩大回转、雪檐、背脊落差 |
| 粉雪大碗 | 大碗上沿、南坡粉雪原、独松、牧人石屋、碗底 | 大碗中线（黑）、南碗长弯（黑）、南坡漫游（绿） | 大碗粉雪旗门、大碗自由式、碗沿 |
| 冰川 | 北肩雪原、冰川上缘、白海、冰川小屋、蓝墙 | 冰川大道（蓝）、白海边（蓝） | 冰川速降、白海自由式、冰缘 |
| 老林 | 老林上口、瞭望台、伐木屋、老树 | 老林西坡（蓝）、北林（黑） | 西坡穿林、北林穿林 |
| 峡谷 | 峡谷口、冻瀑、一线天 | 引水沟（蓝）、谷沿缺口（黑） | 跳进峡谷、东墙、谷沿穿林 |
| 悬崖带 | 断崖顶、犬牙石、崖下小屋 | 三级崖（双黑） | 矮崖、二级崖、高崖 |
| 冰湖草甸 | 冰湖、北谷草甸、渔人小屋、镜台、暖泉 | 湖东坡（蓝） | 湖岸回转、北岸跳台、草甸林道 |

合计 33 个地点、17 条线路、23 个活动。另有路牌 23 处、雪场短活动 4 个，写在 `src/game/trail.js`；流派活动 8 个，写在 `src/game/styleacts.js`。

标了 `cat: true` 的 9 个地点是雪地车站点，没去过也能从地图直接过去。缆车只到 665 米，主峰 1386 米，全靠走要一个多小时，所以加了这个入口。

### 改地形或改内容之后

```bash
node tools/explore/bake.mjs           # 重算自然线路的走法，写 lines.data.js
node tools/explore/verify.mjs # 自动驾驶把全部内容滑一遍，看都走得通
node tools/play/times.mjs --write # 普通和熟练两种玩家各滑几趟，更新金牌时间
node --test test/explore/*.test.mjs
```

`verify.mjs` 后面可以跟编号，只验几项。金牌时间由 `times.mjs` 量：熟练玩家没摔的中位用时，银牌、铜牌再依次放宽，普通玩家的中位至少有铜牌。

## 规则

- **迷雾**：整张图分成 96×96 格，每格 64 米。经过时点亮周围 200 米，站得越高看得越远，最多 360 米。观景点点亮 850 米，山峰点亮 1300 米。
- **发现**：走进 80 米就算（隐藏地点 48 米）。165 米以内，目标在前方约 53 度的范围里、正越来越近、中间没有山挡着，持续 0.9 秒也算。发现后给出附近没去过的地方，地图上用虚线圈标出大概范围。
- **纸条**：多数地点有一张老秦留的纸条（`src/game/trail.js` 的 `TALES`），写着下一处在哪。纸条指的地方优先成为指路目标，已看过的纸条在地图里能重读。看过的张数能解锁头盔和夜晚。
- **路牌**：`kind: 'sign'` 的地点，立在雪道旁自然会经过的地方。`src/app/signs.js` 按数据画模型。
- **指路**：`src/game/guide.js`。开局 4 秒给第一个目标，之后自动从没发现的地点、没滑过的线路、没玩过的活动里挑，远、要爬坡、在身后的往后排；滑到底了指最近的缆车。滑过头不催，悄悄换下一个。约 36 秒重提一次，最多 3 次。玩家自己在地图上定了标记就不说话。这句话被连段得分盖住时停止计时，露出来以后接着显示。`adv.hud.guide` 是当前目标，`guide` 事件在每次开口时发。
- **招呼**：滑过旗门、跳台、线路起点时说一句，每处一次（`invite` 事件）。活动在 22 米内随时能按键开始，不用停下；自由式和新手旗门放宽到 58 米。自由式、平花、连弯和跳崖的邀请至少显示 5 秒，中途被别的提示打断，之后会补满。
- **缆车**：路上每隔 26 秒聊一句山上的事（`talk` 事件）。
- **识别线路**：每条线约 130 米一个检查点，左右各宽 45 米，按顺序经过就开始计时，不用先选线。
- **成绩**：记最佳用时、最高得分、最高速度、最长滞空。用过倒带的那一趟不计入最佳，也不给奖牌。旗门、穿林和线路比用时，其余活动比得分。自由式、大跳、半管和平花的成绩带计分版本 `sv`：老存档里旧规则的分数不拦新纪录，已经拿到的奖牌保留。
- **奖牌线**：计时活动按参考时间；计分活动的金牌线写在 `src/game/adventure.js` 的 `GOLD`，银牌是六成，铜牌是三成。目标是普通玩家够得着铜牌，熟练玩家够得着金牌。物理或计分改过以后，用下面两个工具重新量。
- **跳崖**：第一次落差超过 2 米后再等 5 秒，取总分最高的一跳。总分是落差分加这一跳里做成的动作分，直着跳没有动作分，没站住不算。起跳前小颠一下不会直接结算。
- **上手提示**：共 12 条，做到对应的动作后不再出现。课程另见「流派、动作和课程」。

## 存档

localStorage 的键都以 `luoxian.` 开头。

| 键 | 内容 |
|---|---|
| `luoxian.a`、`luoxian.b` | 主存档，两份轮流写，带校验。一份坏了自动用另一份 |
| `luoxian.bad` | 两份都坏时，坏掉的原文留在这里 |
| `luoxian.v版本号` | 升级之前的旧存档 |
| `luoxian.gi`、`luoxian.g.编号` | 幽灵的目录和回放 |

`store.status` 有三项：`persistent` 为假表示浏览器存不了，只在内存里记；`recovered` 是 `backup` 或 `reset`，表示用了前一份或从头开始；`error` 是最近一次的错误。主菜单会按这三项给出提示。

改存档结构时，把 `save.js` 的 `VERSION` 加一，在 `MIGRATE` 里写从旧版到新版的转换。

幽灵每秒记 5 个点，5 分钟的回放不到 12 KB。全部回放合计上限 150 万字符，超了先删最旧的。

## 探索事件

`adv.events` 里会出现这些：

| 类型 | 主要字段 |
|---|---|
| `discover` | `poi`、`region: { have, of }`、`clues` |
| `region` | `name`、`first` |
| `lineOn`、`lineOff` | `id` |
| `lineCp` | `delta`，和最佳相比的秒数 |
| `lineDone` | `time`、`score`、`top`、`air`、`grade`、`best`、`prev`、`valid` |
| `result` | 活动结算，在 `game` 的结果上加了 `grade`、`best`、`prev`、`kindName` |
| `unlock`、`gear`、`env` | 拿到、换上、改天气时间。`unlock` 的 `of` 写着拿到的是哪一类 |
| `lesson`、`lessonDone`、`lessonEnd` | 上手提示 |
| `schoolGood`、`schoolAgain`、`schoolDone`、`schoolQuit` | 课程里做到了、重来、上完、退出 |
| `style` | 换了流派 |
| `marker`、`arrive` | 地图标记、传送到达 |

## 检查

```bash
node --test test/explore/*.test.mjs           # 规则和存档
node tools/explore/gamedoc.mjs --write        # 改了内容或数值以后，更新 docs/game.md 里的表格
node tools/check/enshots.mjs out/zh low 1920x1080 zh   # 各页面截图，查文字超框和折行
node tools/play/flow.mjs                      # 正式页面走主要流程
node tools/play/medals.mjs 8                  # 计分活动：普通、熟练、高手三档玩家各滑 8 局，看分数落在哪、几成拿金
node tools/play/cliffs.mjs 40                 # 跳崖：每处换 40 种冲法，看分数分布
```

截图和走流程两条要用浏览器，用的是 `/usr/bin/chromium`。

## 中文和英文

代码里直接写中文，英文放在 `src/i18n/words.en.js`，拿中文原句当键。页面用 `src/ui/dom.js` 的 `h()` 和 `put()` 写字，会自动查表；其他地方用 `L('找到 {n} 个地点', { n })`。英文要分单复数时写成 `{n|place|places}`。早先写的一部分界面文字在 `zh.js` 和 `en.js`，用 `t('键')` 取，两张表的键必须一样。

动作的中英文名写在 `src/game/styles.data.js`，对照表是 `src/i18n/moves.md`，由 `node tools/check/movenames.mjs --write` 生成，不要手改。

开局用哪种语言，按这个顺序定：网址里的 `?lang=`，玩家选过的语言，有进度的旧存档用中文，剩下的新玩家看浏览器语言。脚本还没下载完时，`index.html` 里有一小段内联脚本按同样的顺序换加载页的字。

设置页第一行可以换语言，不用重开。页面和提示会自己重写；木牌这类画在贴图上的字，要用 `onLang()` 登记一个重画的函数。英文的速度可以选 km/h 或 mph。

改了文字之后跑这几条：

```bash
node --expose-internals tools/check/words.mjs        # 漏译的、没人用的英文
node tools/check/langswitch.mjs out/lang low         # 当场来回换语言，看有没有剩下的字，拍换前换后
node tools/check/enshots.mjs out/en low 1920x1080 en # 逐页量文字有没有超框、折行
node tools/check/hudpics.mjs out/hud high            # 滑行画面的定稿图
```

自己写的脚本如果另开浏览器窗口，记得加 `locale: 'zh-CN'` 或 `?lang=zh`，不然会按机器的语言显示英文。
