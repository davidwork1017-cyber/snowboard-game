# 来源和许可

包里没有许可不清楚的第三方素材。

## 总表

| 内容 | 来源 | 许可 |
|---|---|---|
| 人体的形状（不在包里，下面几项由它推导） | MakeHuman 的人体基础网格和体型目标，随 MPFB 2.0.18 扩展包分发 | CC0 |
| 骨架的关节位置、初始蒙皮权重 | MakeHuman 默认骨架和默认权重，合并、改名后重新算过 | CC0 |
| 外套、裤子、帽子、手套、靴子、护颈、头盔、雪镜、固定器 | 本项目的脚本生成，贴着上面的人体裁剪 | 本项目原创 |
| 四种板 | 本项目的脚本生成 | 本项目原创 |
| 13 张贴图，含六张板面图案 | 本项目的脚本计算出来，没有用照片、字体或外部图案 | 本项目原创 |
| 48 个动作、5 个附带动作、基础片段、关键姿势 | 本项目的代码算出来，没有用动作捕捉或外部动画 | 本项目原创 |
| 导出脚本和说明 | 本项目 | 本项目原创 |

「本项目原创」的部分，网页版仓库目前没有写明对外用什么许可。自己的 UE5 项目可以直接用；要让别人使用，得先由项目所有者定一份许可。

## 人体网格和骨架的证据

下载自 Blender 官方扩展站：`https://extensions.blender.org/add-ons/mpfb/`。

文件：`add-on-mpfb-v2.0.18.zip`

SHA-256：`c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad`

| 用到的文件 | 许可写在哪 |
|---|---|
| `data/3dobjs/base.obj` | 文件头：This asset was explicitly released as CC0 in september 2020 |
| `data/rigs/standard/weights.default.json` | `license` 字段：CC0 |
| `data/targets/macrodetails/` 里的 6 个体型目标 | 文件里没有单独写，依据是官方许可页 |
| `data/rigs/standard/rig.default.json` | 文件里没有单独写，依据是官方许可页 |

官方许可页 `https://static.makehumancommunity.org/about/license.html`，2026-12-24 查看，原文：

> All core assets are shared under Creative Commons, CC0. The effective consequence of this is that you are free to do as you see fit with the asset or derivates of the assets. You do not need to pay anything, include any copyright notices nor give attribution.

同一页写明 MPFB 的源代码是 GPL，扩展包清单里登记的也是 GPL-3.0-or-later。我们只读了上面的数据文件，没有使用或分发它的代码。

生成脚本在网页版仓库的 `art/rider/`：`body.py` 做人体和骨架，`garment.py`、`hood.py`、`gear.py`、`board.py` 做装备，`paint_cloth.py`、`paint_gear.py` 画贴图。

## 工具

生成和核对时用过 Blender、Python、NumPy、SciPy、Pillow、Node.js。它们的代码不在包里。`make_glb.py` 和 `example.py` 只用 Python 自带的库。
