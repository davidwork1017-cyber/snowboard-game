# sbcore：滑行核心

网页版物理、动作、自动滑行、规则和课程的 C++ 版本，和网页版逐位一致。C++17，不依赖引擎和第三方库，不用异常和 RTTI，没有全局可变状态。

从旧版升级先看 `CHANGES.md`。

## 接入

- 把 `include/` 加进头文件路径，编译 `src/*.cpp`。源文件是 UTF-8，MSVC 要加 `/utf-8 /fp:precise`，gcc 和 clang 要加 `-ffp-contract=off`。不要开快速数学，会对不上。
- 所有名字都在 `sbcore` 命名空间里。`src/*.cpp` 可以合并编译。
- `test/` 是独立的测试程序，不要编进引擎模块。它自己接管了 `operator new`，用来数内存分配。
- 有问题请退回来改，不要在引擎工程里直接改源码。

坐标是 x 东、y 上、z 南，米、秒、弧度，右手系。朝向 0 是 -z（北），往 +x 为正。固定每步 1/240 秒。

## 文件

| 头文件 | 内容 |
|---|---|
| `sbcore.h` | `Sim`：走一步、按帧推进、存取、倒带、换地方；`View`：给画面和姿势用的公开状态 |
| `terrain.h` | `Terrain`：高度、雪质、树石、分区，从一份二进制数据装载 |
| `world.h` | `World` 接口。想换掉地形或碰撞就实现它；`HeightLayer` 是附加高度层 |
| `types.h` | 输入、天气、事件。每种事件带哪些数写在枚举旁边 |
| `moves_table.h` | 48 个动作和 8 个顺手动作的编号与参数（生成的） |
| `pilot.h` | `Pilot`：自动滑行 |
| `rules.h` | `Rules`：计分、连段、弯道评分、活动、线路、奖牌、小任务，附活动和线路表 |
| `school.h` | `School`：基础课和三位教练的课；`Lessons`：12 句上手提示 |

## 一帧怎么走

```cpp
sim.advance(dt, input, frame);                 // 走整数步，frame.prev、frame.cur、frame.alpha 用来插值
rules.update(dt, frame.cur, sim.eventCount() ? &sim.event(0) : nullptr, sim.eventCount());
double x, z; bool on = rules.target(x, z); sim.setLookTarget(on, x, z);
// 读 sim 和 rules 的事件，做声音和界面
if (school.on()) school.update(dt, frame.cur, input, events, n);   // events、n 和 rules.update 用的一样
else lessons.update(dt, frame.cur, input, events, n, info);        // 关掉了提示就不调
// 读 school 和 lessons 的事件。要挪位置的，这一帧的 sim 事件读完再调 school.place(sim)
sim.clearEvents(); rules.clearEvents(); school.clearEvents(); lessons.clearEvents();
```

- `prev.cut` 和 `cur.cut` 不一样，说明位置不连续（换地方、倒带），直接用 `cur`，镜头也要切。
- 姿势只看 `View::move`：动作编号、阶段、进度、转动方向、踩哪条刃。固定器角度在 `footFront`、`footRear`，倒滑看 `switchStance`。
- 下压键填进 `Input::press`，0 到 1，和转向、刹车、加速可以同时按。画面读 `View::press`（身体真正压到几成）和 `View::overPress`（压过头打滑的程度），用法见 `CHANGES.md` 的「下压、转弯和刹车」一节。
- 规则按帧累计，帧长不同，弯道评分会有细小差别。对数时每 4 步调一次，`dt` 传 1/60。
- `Pilot::input()` 固定每 1/60 秒调一次，里面有几个计时是按这个节奏写的。
- 奖牌在 `Result` 和 `LineDone` 事件里，倒带过的一律是 0。旗门漏多了会压档，最多几等用 `medalCap` 查。读档时用 `setBest` 把旧成绩交给 `Rules`，旗门要带上漏了几道门。
- 界面要显示什么、读哪个字段或哪个事件，在 `rules.h` 里有一张表。活动和线路每次开始之后都有一条结束的事件，带原因。`LineVoid`、`TaskLost`、`ChainLost` 三种是网页版没有的，对数时不比，由 `sbtest self` 逐种检查。
- 上缆车看 `boardLift` 的返回值，不是 `Board::Ok` 就没上去：`NotNow` 是现在的状态上不了，`BadLine` 是线不到两个点，`TooLong` 是超过 256 个点。
- `world.bin` 里的碰撞体和网页版的真页面一样：树、石头，加上杆、灯柱、缆车塔、牌子、房子和围网，用 `ColliderKind` 分类型。引擎里摆这些东西时不要再加一遍碰撞。房子是拆成几个圆的。

## 自动小动作

平稳滑行时，核心按流派自己挑小动作做：自由式抬手、轻跳，刻滑在弯里摸雪，平花压板头板尾、搓一下、转半圈再转回来，自由滑松着手时站直看看四周，按着下压拐深弯时偶尔摸雪。松着手滑也会做。不提示、不计分、不影响任务和课程。

- 每帧用 `sim.setScene({上课或计分类活动进行中, 活动或线路进行中, 现在别做})` 说明场合。这三个数不进存档。
- 计分类活动是 `ActKind` 里的 `Freestyle`、`Link`、`Butter`、`BigAir`、`Pipe`、`Cliff` 六类，进行中第一个数要设成真：提示回到上课的密度，也不做自动动作。漏了的话，活动里提示太稀，拿不到分。`Gates`、`Trees` 和线路不算，只设第二个数。
- 开关和强度用 `sim.setAuto(AutoOptions)`，滑行中途也可以改，不进存档。`seed` 每局换一个数，不换的话，每次开局抽到的动作顺序都一样。只想改别的开关时 `seed` 传 0，不重抽，之后 `reset` 还用上次给的；从没给过才用默认种子。关掉 `on` 以后，滑行和没有这个功能时逐位一样。
- 刻滑摸雪有两种频率：`often` 为真时，够条件的弯基本每弯都摸；为假时，四到六个够条件的弯出一次。摸上以后没有固定时长，一直到这个弯开始收才起来。按着下压的自由滑也看这个开关：为真时平均一两个够深的弯一次，为假时四到六个。
- 不想让平花自己变成倒滑，把 `revert` 设成假。
- 动作内容、触发条件和频率在 `moves_table.cpp` 的 `kAuto` 里，提示的疏密在 `params.h` 的 `tips`，自动动作的公共参数在 `autoV`。**现在全是占位值，引擎里不要改。** 想调哪个，写明流派和场合，发回来由核心这边统一改。

## 课程和上手提示

一共四门课：基础课六步，公园、刻滑、平花三位教练各三步。自由式没有教练。怎么开课、什么时候挪位置，`school.h` 开头写了顺序。

- 核心只给文字编号，`kSchoolKey`、`kLessonKey` 是它们在 `words.csv` 里的键。这一刻该显示哪句，看 `SchoolView::text`；动作键亮哪几个，看 `keyQ`、`keyE`。
- 一步没做成会重来：滑过头、摔倒超过 1.5 秒、停着超过 16 秒。多数步骤重来满 5 次就放行，基础课第五步是 3 次；第六步最长 22 秒，重来一次就放行。放行时 `Good` 事件的第三个数是 1。
- 每个 `Start` 之后必有一条 `Done` 或 `Quit`，带原因。
- 提示的 `End` 分两种：说满 11 秒，或者已经用不上了。没显示就自己学会的，也会发一条 `Done`，第二个数是 0，方便存档；网页版不发这种。

## 镜头朝向和起步

每帧把镜头的水平朝向填进 `Input::viewYaw`，`hasView` 设真。算法和 `heading` 一样。只要镜头在，就一直填，要不要用由核心决定。

```cpp
in.hasView = true;
in.viewYaw = std::atan2(camForward.x, -camForward.z); // 核心坐标：x 东、z 南
```

镜头自己可以跟着板头转，不会互相追着打转，因为按一次键只记一次。规则和参数在 `src/face.cpp`、`Params::face`，三段发力在 `src/drive.cpp`、`Params::drive`。转身、后脚和挪板怎么接动作，见 `CHANGES.md` 里的「新字段」。

## 还留在网页版界面层

下面这些不在核心里，要在引擎那边做。右边是网页版的位置，数值照那里抄。

| 要做的 | 网页版在哪 |
|---|---|
| 指路：挑下一处值得去的地方，隔一阵说一句，活动里说下一道门在哪边 | `guide.js` |
| 路过旗门、跳台、线路起点时招呼一声，每处只说一次 | `adventure.js` 的 `_invite` |
| 靠近教练、缆车、活动时给邀请，按交互键接受。先缆车，再教练，最后活动；教练是 26 米内而且这个流派还没学 | `adventure.js` 的 `_publish`、`_offerAct`、`_keepOffer`、`interact` |
| 开课和下课：先停掉活动，等地形装好再开始计步；上完课学会流派并换上，把上手提示里做过的几条记掉 | `adventure.js` 的 `startLesson`、`quitLesson` |
| 解锁动作、装备、天气和出发点，算小任务的总进度 | `rewards.js`、`styles.js` |
| 解锁了新动作，指一处能试的地方 | `tryspot.js` |
| 发现地点、地图上的雾、纸条 | `explore.js`、`trail.js` |
| 自己定的目标点，走到 30 米内收掉 | `adventure.js` 的 `setMarker` 和 `update` |
| 缆车上的闲聊，还剩几秒到顶 | `trail.js` 的 `LIFT_TALK`，`adventure.js` |
| 快到地图边上的提醒 | `adventure.js` 的 `edgeDist` |
| 幽灵：录、存、放 | `ghost.js` |
| 卡住了提醒回安全点，由核心事件 `Stuck` 触发 | 网页版 `hud.js` |
| 几句提示抢同一块地方时谁先谁后，哪些时候先不说 | 网页版 `guidegate.js`、`hud.js` |
| 玩家存档 | `save.js` |

## 存档和版本

- `Snapshot`、`Rules::save`、`SchoolState`、`LessonsState` 的开头都是格式版本。读的时候版本不对，`load` 返回假，原来的状态不动。`Rules::load` 还要传大小，大小不对也返回假。调用的地方要看返回值。
- 快照只用于倒带、换线程推演，以及同一次运行里的保存和恢复。它是内存的原样拷贝，换了编译器或核心版本都不能指望还能读。`Rules::save` 存的那块也一样，里面的活动和线路是按编号排的。
- 跨版本的玩家存档，存规则数据和位置：成绩用 `Rules::best` 取出来，按活动的 `id` 字符串存，读档时用 `setBest` 交回去；位置存 x、z 和朝向，读档时用 `Sim::reset`。上手提示存哪几条做过了，按 `kLessonId` 存，读档时用 `Lessons::mark`，对照见下表。线路成绩不在核心里，由 `LineDone` 事件带出来，要自己存。
- 改了要存的结构，就把对应的版本号加一。`sbtest self` 会把这些结构的源码和编号顺序算成校验值，和 `test/self_format.cpp` 里记的比，漏改就失败。

上手提示的编号、存档 id 和文字的键。存档只用 id，`kLessonKey` 只用来查文字：

| 编号 | `Lesson` | `kLessonId` | `kLessonKey` |
|---|---|---|---|
| 0 | `Steer` | `steer` | `tip.steer` |
| 1 | `Brake` | `brake` | `tip.brake` |
| 2 | `Crouch` | `crouch` | `tip.crouch` |
| 3 | `Jump` | `jump` | `tip.jump` |
| 4 | `Push` | `push` | `tip.push` |
| 5 | `Hike` | `hike` | `ui.ls.wk1` |
| 6 | `Unhike` | `unhike` | `ui.ls.wk2` |
| 7 | `Lift` | `lift` | `tip.lift` |
| 8 | `LiftLook` | `liftlook` | `tip.liftlook` |
| 9 | `Map` | `map` | `tip.map` |
| 10 | `Rewind` | `rewind` | `tip.rewind` |
| 11 | `View` | `view` | `tip.view` |

## 样本流和快照的排列

现在样本流格式号是 2，`Snapshot` 版本是 4。两边的排列写在 `tools/sim/coreflat.mjs` 和 `test/replay.cpp`，改了就把两边的格式号一起加一。格式号对不上或者没有，`sbtest replay` 直接报错退出。

| 哪里 | 排列 |
|---|---|
| 流的开头 | `F`，然后是格式号 |
| 输入，24 个数 | 0 到 18 和格式 1 一样；19 `press`；20 有没有 `viewYaw`；21 `viewYaw`；22、23 占位 0 |
| 公开状态的末尾，加 12 个数 | `press`、`overPress`、`revert`、`revertT`、`revertDir`、`rearOut`、`move.auto_`、`move.amount`、4 个占位 0 |
| `Move`、`MoveAdd` | `v[9]` 是 auto |
| `MoveMiss` | `v[4]` 是 auto |
| `MoveDone` | `v[9]` 是 auto |
| `Drive` | 末尾加 `Shuffle` = 4 |
| `State` | 新字段一律接在 `SB_STATE` 最后 |

## 内存和线程

- `School`、`Lessons` 不分配内存。`Sim`、`Rules`、`Pilot` 在构造时分配，之后走步、出事件、查询都不再分配。`Snapshot` 是 44280 字节，里面的 `State` 是 34144 字节，倒带存的 12 秒共约 4 MB，`Pilot` 约 30 MB。单个函数最多用约 29 KB 栈。
- 一个 `Sim` 同一时刻只能在一个线程里用。`World` 的查询和 `Sim::predictLanding` 是只读的，可以多线程一起调。
- 想在别的线程往前推演：另建一个 `Sim`，装同一份 `Snapshot`，关掉 `setRecording`，再走步。

## 固定上限

数组大小都是固定的，走步时不分配内存。装不下时会丢东西，丢了会留下标记：`Sim::overflowed()`、`Rules::overflowed()`、`Pilot::overflowed()`。正常内容不会碰到，为真就是错，开发版里请每帧查一次并报出来。

缆车线的点抄进状态里，没有改成存编号或指针。这样一份 `Snapshot` 自己就够用，倒带和换线程都不用管那条线还在不在，代价是每份多 4.6 KB。

| 东西 | 最多用到 | 上限 | 超了会怎样 |
|---|---|---|---|
| 缆车线的点 | 218 | 256 | `boardLift` 返回 `TooLong`，不上车 |
| 活动 | 37 | 64 | 多出来的不收，`Rules` 标记 |
| 一个活动的门，含终点 | 37 | 64 | 多出来的不算，`Rules` 标记 |
| 线路 | 17 | 32 | 多出来的不收，`Rules` 标记 |
| 一条线路的检查点 | 30 | 64 | 多出来的不记用时，`Rules` 标记 |
| 攒着没清的核心事件 | 4 | 400 | 丢最旧的，`Sim::eventsLost()` 记数 |
| 攒着没清的规则事件 | 5 | 200 | 丢最旧的 50 条，`Rules` 标记 |
| 攒着没清的课程或提示事件 | 3 | 32 | 丢最旧的，`School`、`Lessons` 标记 |
| 一步里做成的动作 | 2 | 64 | 多的不算，`Rules` 标记 |
| 大跳的跳数 | 2 | 96 | 多的不算，`Rules` 标记 |
| 穿林擦过的树 | 25 | 1024 | 从头覆盖，`Rules` 标记 |
| 同时给出的动作提示 | 2 | 2 | 按键就两个，不会更多 |
| 板子周围 12 米的碰撞体 | 49 | 192 | `Sim` 标记 |
| 避障名单，前方约 29 米内 | 178 | 384 | `Sim` 标记 |
| 撞树预判，35 米每秒时 43 米内 | 356 | 384 | `Sim` 标记 |
| 一次碰撞查询，60 米内 | 639 | 4096 | `Sim` 标记 |
| 步行绕路的折点 | 30 | 512 | `Sim` 标记 |
| 自动滑行：周围 40 米的碰撞体 | 308 | 512 | `Pilot` 标记 |
| 自动滑行：路线折点 | 315 | 8192 | 去掉离起点近的，`Pilot` 标记 |
| 自动滑行：待查的格子 | 48748 | 1048576 | 用已找到的最好的路，`Pilot` 标记 |

“最多用到”是把全部活动、线路、48 个动作、三条缆车和自动滑行都跑一遍量出来的。树石几项另外在全图最密的树林里数过，表里取大的那个数。撞树预判离上限最近，不过那要以 35 米每秒冲进最密的林子，实际滑行里最多见过 38 个。自己加了内容要重量，编译时加上 `-DSBCORE_PEAKS`，`sbtest replay` 结束时会打出每一项。

## 生成的文件和数据

网页版的参数、动作、活动或地形改了，要重跑：

```sh
node tools/sim/coregen.mjs     # params.h、moves_table.h、moves_table.cpp
node tools/sim/rulegen.mjs     # rules_table.cpp、school_table.cpp
node tools/sim/colliders.mjs tools/sim/statics.json   # 从真页面导出后加的碰撞体，要用浏览器
node tools/sim/coredata.mjs    # out/world.bin，地形和碰撞数据，不进仓库
```

## 测试

```sh
cmake -S cpp -B out/build && cmake --build out/build -j
out/build/sbtest self out/world.bin          # 不靠网页版：内存、存取、按帧推进、多线程
node tools/sim/corecheck.mjs 24 40           # 和网页版逐步对数，MODE=moves、pilot、rules、school 各对一部分
RUNS=400000,400001,400002 node tools/sim/corecheck.mjs 1   # 真缆车：坐到顶、半路跳下、倒带。十位换缆车
MODE=rules RUNS=500000,500001 node tools/sim/corecheck.mjs 1 110   # 把线路滑废。十位起换线路，个位换办法
node tools/sim/corecheck.mjs 12 60 600000   # 平稳地滑，自动小动作多。MODE=moves 从 600000 起是平时的提示密度
MODE=school node tools/sim/corecheck.mjs 32 110         # 四门课，八种上法。编号从 100000 起只比上手提示
node tools/sim/coresamples.mjs out/samples   # 录一整套样本，录哪些段写在 coresamples.json
out/build/sbtest replay out/world.bin < out/samples/ride.bin   # 核对样本，不用装 node
```

样本每 120 步留两步完整状态，用来查单步误差；其余每步只存输入、事件和状态指纹。指纹对不上时，会报出是第几段第几步，再用下一份完整状态重新对齐，最后给出走散以后最远差多少米。这时查不出具体是哪一项先错，要用 `corecheck.mjs` 从头比。

Linux 上的 g++ 和 Windows 上的 MSVC 都编过、对过，结果逐位一致。
