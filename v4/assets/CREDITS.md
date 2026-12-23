# 素材与代码库登记

## 地形高程

| 内容 | 来源 | 授权 | 用在哪里 |
|---|---|---|---|
| 一座雪山及周围山区的高程 | 美国地质调查局（USGS）3D Elevation Program，[官方高程服务](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer) | 美国政府公有领域 | `assets/world/terrain/` |

取样范围全部在美国境内。高程经过缩放、侵蚀，又重塑了峡谷、断崖、雪道和湖面，地名和区域都是原创。取数脚本是 `tools/world/fetch_dem.py`，授权证据在 `licenses/usgs-3dep.txt`。

署名：公有领域数据没有署名义务。服务的版权栏写着「USGS National Map 3D Elevation Program (3DEP)」，USGS 习惯上希望使用者注明来源。

## 贴图和岩石模型

以下素材都来自 [Poly Haven](https://polyhaven.com/license)，授权为 CC0，无需署名。授权页摘录在 `licenses/polyhaven-license.txt`，每个素材的页面是 `https://polyhaven.com/a/<名称>`。

| 名称 | 用在哪里 |
|---|---|
| `marble_cliff_01`、`dark_rock` | 岩壁贴图 |
| `pine_bark` | 树皮（去掉橙红，重调成云杉的灰褐色） |
| `bark_brown_02` | 倒木和木桩的树皮 |
| `namaqualand_boulder_03`、`namaqualand_boulder_05`、`rock_07`、`rock_09`、`rock_moss_set_02` | 岩石模型和贴图，减面后合并 |

## 自制内容

雪面贴图、云噪声、树形、针叶小枝和枝条模型（`art/trees/`）、旗门、小屋、终点门、防护网、雪道牌和缆车都由仓库里的脚本或代码生成，没有用外部素材。

## 人物
| 名称 | 来源 | 授权依据 | 用途 |
|---|---|---|---|
| MakeHuman 人体基础网格、体型目标、默认骨骼权重（随 MPFB 2.0.18 扩展包分发） | https://extensions.blender.org/add-ons/mpfb/ | 基础网格 `base.obj` 文件头写明 “explicitly released as CC0”；`weights.default.json` 的 license 字段为 CC0；官网 https://static.makehumancommunity.org/about/license.html 写明核心素材为 CC0 | 人物体型、骨架位置和初始权重。成品里只留下由它推导出的衣物外形和少量颈部网格 |

衣服、头盔、雪镜、手套、雪靴、固定器、滑雪板和所有贴图均为本项目脚本生成，无第三方图案或品牌。

## 声音

没有使用第三方音频。板声、风声、动作声、环境声和音乐都由 `src/audio/` 里的代码实时合成，属于本项目原创。

调音时测量过维基共享资源上的几段公开录音，只取频谱和起伏的统计数值。这些录音没有进入仓库，也不随游戏分发。

## 代码库

| 库 | 授权 | 许可文件 |
|---|---|---|
| three.js r188 | MIT | `lib/LICENSE-three.txt` |
| SMAA 2.8 | MIT | `lib/LICENSE-smaa.txt` |
| fflate 0.8.4 | MIT | `lib/LICENSE-fflate.txt` |
| meshoptimizer 1.3 解码器 | MIT | `lib/LICENSE-meshoptimizer.txt` |
| Basis Universal 转码器 | Apache-2.0 | 随 three.js，`lib/addons/libs/basis/` |
| ktx-parse、zstddec | MIT | 随 three.js，`lib/addons/libs/` |
