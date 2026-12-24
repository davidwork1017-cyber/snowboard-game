# 和第一次交付（697ba5c）相比改了什么

数据和参数来自网页版冻结提交 c4acb61。升级时 `core/`、`data/world.bin` 和 `samples/` 要一起换，新旧混用对不上。

## 会编不过或行为变了，必须改

| 接口 | 原来 | 现在 | 要做什么 |
|---|---|---|---|
| `Sim::boardLift` | 返回 `bool` | 返回 `Board`：`Ok`、`NotNow`、`BadLine`、`TooLong` | 和 `Board::Ok` 比。`Ok` 的值是 0，强转成真假会正好反过来 |
| `Sim::load` | 无返回值 | 返回 `bool`，格式版本不对返回假，状态不变 | 看返回值 |
| `Rules::load` | `load(in)`，无返回值 | `load(in, size)`，返回 `bool` | 把 `stateSize()` 传进去，看返回值 |
| `Rules::setBest` | 四个参数 | 多一个 `missed`，默认 0 | 旗门的旧成绩要把漏了几道门也传进来，不然比不出哪趟更好 |
| `Snapshot`、`Rules` 存的数据 | 没有版本 | 开头是格式版本 | 旧数据都不能用，直接丢掉 |
| `world.bin` 的碰撞体 | 只有树和石头 | 多了 551 个：灯柱、缆车塔、牌子、房子、横幅立柱、围网、边杆 | 引擎里摆这些东西时不要再加碰撞，已经加的要去掉。旗门杆在网页版里不碰撞，也不要加 |

## 枚举加了值

有 `switch` 的地方要补上，新值都加在最后，旧值没有变。

- `ColliderKind`：`Pole`（细杆）、`Net`（围网）。
- `Cause`：`Pole`、`Net`，撞到这两样时摔倒原因用它们。
- `GameEventKind`：`LineVoid`、`TaskLost`、`ChainLost`。

## 新的查询和事件

- `GameView::lineRun` 是正在跟的线路：用时、过到第几个检查点、漏了几个、三条奖牌线、离线多久、每段用时。`GameView::lineDone` 是最近滑完的那条。
- `LineVoid` 带原因 `LineEnd`。每条 `LineOn` 之后，必有一条 `LineDone` 或 `LineVoid`。
- `TaskLost` 带原因 `TaskEnd`，小任务断了时发。`ChainLost` 在活动里的连段断了时发。
- `Rules::start` 在正玩着别的活动时，会先发一条 `Abort`。
- `Rules::clearLines`：传送或上课之前调，正在跟的线路全部丢掉。
- `Rules::best`：取某个活动的最好成绩，存玩家存档用。
- `medalCap(活动, 漏门数)`：漏了这么多门最好能拿几等。
- `Rules::overflowed`、`Pilot::overflowed`：固定大小的数组装不下时为真。`Sim::overflowed` 原来就有，现在步行绕路的折点装不下也算。
- `RunView::trees` 是贴着擦过几棵树。`Near` 事件多了第三个数（第几棵），`Result` 事件多了最后一个数（一共几棵）。
- `rules.h` 里加了一张表，写明界面每样东西读哪个字段、哪个事件。

## 新的部分

`school.h`：四门课和 12 句上手提示，用法见头文件开头和 README。

## 规则和数据变了，接口没变

- 倒带过的活动和线路，奖牌一律是 0。旗门漏门超过两成没有金牌，超过三成没有银牌。
- 缆车线最多 256 个点，原来是 64 个，三条真缆车里有装不下的。`Snapshot` 变成 43232 字节，按大小分配的地方要用 `sizeof`。
- 固定器角度和站宽换了一组，四个流派都变了。姿势要读 `footFront`、`footRear`，不要抄常数。
- 四个动作换了抓板的位置：慢转 360 抓板、后空翻抓板、偏轴 720、双周偏轴 1080。英文名换了三个：慢转 360 抓板、后空翻抓板、转体 720。都以 `kMoves` 为准。
- 几个活动的说明文字改了，其中云脊大跳的说明里有 `{crouch}`，显示前要换成加速键的名字。
- 岔路小回转改了路线。金牌时间和分数线改过几处，以 `kActivities`、`kLines` 为准。
