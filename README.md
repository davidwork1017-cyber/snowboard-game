# 滚落线：给 UE5 版的交接

网页版滑雪游戏的物理核心、数据、人物动作和说明。这个分支只用来交接，不合进主分支，也不影响线上网页。

内容对应网页版最后一次更新，公开仓 main 的 7aaecc5。网页版从这一版起不再改，这里的规则、数字和手感就是定稿。

| 目录 | 内容 |
|---|---|
| `core/` | 滑行、空中、摔倒、步行、动作、自动滑行、计分、活动规则、课程和上手提示的 C++17 源码和测试程序。接入办法看 `core/README.md`，和第一次交付相比改了什么看 `core/CHANGES.md` |
| `samples/` | 从网页版录下来的对数样本 |
| `data/world.bin.xz` | 整张地图的高度、雪质、分区和全部碰撞体，核心直接读 |
| `data/game/` | 中英文字表、地点、线路、活动、流派、解锁、课程、存档、按键、动作、计分。每份 JSON 开头写了字段说明、单位和范围 |
| `data/anim/` | 骨架、53 个动作、45 段基础片段、叠加规则、模型和贴图。先看里面的 `README.md` |
| `docs/` | 网页版的说明：地形、物理、人物、特效、规则、声音、探索、界面。动手前先看 `pitfalls.md`，里面是容易搬错的地方；`pages.md` 写了每一页从哪进、怎么退回 |
| `tools/sim/` | 录样本、生成参数表和地图数据的脚本，要配合网页版源码用 |
| `check.py` | 一条命令核对核心 |
| `manifest.json` | 对应的网页版提交，每个文件的大小和 sha256 |

## 先核对

```bat
cmake -S core -B build -A x64
cmake --build build --config Release
python check.py build\Release\sbtest.exe
```

最后一行是 `ALL OK` 才算过。它会比数学函数、地形，再逐步比五段录像：平时乱按、专练动作、自动滑行、活动规则、上课和提示。每一步的状态和事件都要和网页版逐位相同，差一位就算不过。不过的话，把整段输出发回来。

`check.py` 会把样本解开放进 `out/`，已经有的不会重新解。从第一次交付升级时，先把旧的 `out/` 删掉。

Linux 上用 g++ 12.2（编译参数 `-O3 -ffp-contract=off`）、Windows 上用 MSVC 都编过、对过，结果逐位一致。MSVC 要用 `/fp:precise`，`core/CMakeLists.txt` 里已经写好。

## 从第一次交付升级

1. `core/`、`data/world.bin.xz`、`samples/` 要一起换，新旧混用对不上。
2. 接口有几处变了，照 `core/CHANGES.md` 开头的表改。
3. 灯柱、缆车塔、牌子、房子、横幅立柱、围网和边杆的碰撞已经在 `world.bin` 里，引擎里不要再加一份。旗门杆不碰撞。
4. 房子的朝向和旗门杆脚的高度，以公开仓 main 的 `v4/src/world/sitetable.js` 为准。

## 录更长的样本

仓库里的样本只有几十秒。要更长的，把 `tools/sim/` 复制到网页版源码根目录的 `tools/sim/`，`core/` 复制成 `cpp/`，再跑：

```sh
MODE=moves node tools/sim/corecheck.mjs 144 8 0 <sbtest 的路径>
```

`MODE` 可以是 `moves`、`pilot`、`rules`、`school`，不写就是平时乱按。后面依次是段数、每段秒数、起始编号。

## 两边故意不一样的地方

- 按住倒带，说明里写的是 3 倍速。网页版因为取整，实际约 5 倍；UE5 版按 3 倍做，每次按实际退掉的时间扣。其余几处写在 `docs/pitfalls.md`。

## 还没放进来的

- 界面截图。`docs/pages.md` 和 `data/game/pages.json` 里提到的 screens 目录现在是空缺的。
- 声音。网页版没有音频文件，全是实时合成的，说明在 `docs/audio.md`。
