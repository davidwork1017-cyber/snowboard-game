# sbcore：滑行核心

网页版物理、动作、自动滑行和规则的 C++ 版本，和 `src/sim`、`src/game` 逐位一致。C++17，不依赖引擎和第三方库，不用异常和 RTTI，没有全局可变状态。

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

## 一帧怎么走

```cpp
sim.advance(dt, input, frame);                 // 走整数步，frame.prev、frame.cur、frame.alpha 用来插值
rules.update(dt, frame.cur, sim.eventCount() ? &sim.event(0) : nullptr, sim.eventCount());
double x, z; bool on = rules.target(x, z); sim.setLookTarget(on, x, z);
// 读 sim 和 rules 的事件，做声音和界面
sim.clearEvents(); rules.clearEvents();
```

- `prev.cut` 和 `cur.cut` 不一样，说明位置不连续（换地方、倒带），直接用 `cur`，镜头也要切。
- 姿势只看 `View::move`：动作编号、阶段、进度、转动方向、踩哪条刃。固定器角度在 `footFront`、`footRear`，倒滑看 `switchStance`。
- 规则按帧累计，帧长不同，弯道评分会有细小差别。对数时每 4 步调一次，`dt` 传 1/60。
- `Pilot::input()` 固定每 1/60 秒调一次，里面有几个计时是按这个节奏写的。

## 内存和线程

- `Sim`、`Rules`、`Pilot` 在构造时分配，之后走步、出事件、查询都不再分配。`Snapshot` 约 38 KB，`Pilot` 约 30 MB。
- 一个 `Sim` 同一时刻只能在一个线程里用。`World` 的查询和 `Sim::predictLanding` 是只读的，可以多线程一起调。
- 想在别的线程往前推演：另建一个 `Sim`，装同一份 `Snapshot`，关掉 `setRecording`，再走步。

## 生成的文件和数据

网页版的参数、动作、活动或地形改了，要重跑：

```sh
node tools/sim/coregen.mjs     # params.h、moves_table.h、moves_table.cpp
node tools/sim/rulegen.mjs     # rules_table.cpp
node tools/sim/coredata.mjs    # out/world.bin，地形和碰撞数据，不进仓库
```

## 测试

```sh
cmake -S cpp -B out/build && cmake --build out/build -j
out/build/sbtest self out/world.bin          # 不靠网页版：内存、存取、按帧推进、多线程
node tools/sim/corecheck.mjs 24 40           # 和网页版逐步对数，MODE=moves、pilot、rules 各对一部分
```

目前只在 Linux 上用 g++ 验过，MSVC 还没有编过。
