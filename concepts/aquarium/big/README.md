# S09～S11 · 大地图交接

按 role/design 的 abe14b3 制作。只交资产、坐标和静态评审工具。旧单屏场景的五张导出图移至 [归档目录](../archive/)，仍供 pack 取材。共用的 ripple.webp 保留在原运行目录。本文所附场景预览沿用调亮前版本。

[无战斗全图](world.png) · [双子边光及箭头](arrows.png) · [女王灯位及箭头](queen.png)

| 镜头左上 | 全图 3600×2280 | 视野 2400×1520 | 灰度 |
|---|---|---|---|
| 0,0 | [冲锋](dash-world.webp) | [彩色](dash.png) | [灰度](dash-gray.png) |
| 600,0 | [换位](swap-world.webp) | [彩色](swap.png) | [灰度](swap-gray.png) |
| 300,190 | [星弹](stars-world.webp) | [彩色](stars.png) | [灰度](stars-gray.png) |
| 0,380 | [出场](spawn-world.webp) | [彩色](spawn.png) | [灰度](spawn-gray.png) |
| 600,380 | [击杀](kill-world.webp) | [彩色](kill.png) | [灰度](kill-gray.png) |

## 动作岗位读取

[layout.json](../../../game/public/assets/aquarium/big/layout.json) 使用世界逻辑像素。按同目录键名加载 WebP。前四层跟随世界，后两层固定屏幕。视野左上角限制到 [0,600] × [0,380]。

1. floor 从 (52,68) 起填满 1696×1024，period 为 982×506。用独立重复纹理，首末行列相同，内侧裁掉多余部分。移动时保持纹理坐标绑定世界。
2. marks 每行是 [键,中心 x,中心 y,宽,高,alpha]。排水口、地裂、编号线、键盘、检修盖和风机都不参与判定。新增地标在水下。原有 ripple 可沿用，增亮上限 8 个百分点，静态样张未叠动态水纹。
3. walls 每行是 [键,左,上,宽,高]。四角为透明 L 形，四边各三个中段，按给出的尺寸拼接。边界与可走内框完全相接。镜头平移时整体变换，勿分段取整。
4. lights 共 49 处，沿用 boss-fx.json 的 border 语义，替换旧坐标。每行 [类型,中心 x,中心 y,宽,高,顺时针度]。tank 用同名空缸，strip、rack 加后缀 _amber 或按世界 x 小于 900 用 _yellow、其余 _orchid。只在 Boss 战叠加。
5. edge 向下淡出，贴顶拉到屏宽，顺时针旋转可复用其余三边。厚 40，按 32e705a 的 S11 使用图层 alpha 0.20。贴图峰值 164/255，乘图层系数后实际峰值约 12.86%，符合 10%～15% 要求，各角以对角线裁切避免叠亮。女王琥珀，双子左上金右下紫粉。画在弹和预警下面。
6. arrow 默认向右，中心锚点，显示 24×17。女王 #ff4d6d、双子 #fbbf24 和 #e879f9 乘色，沿屏内缩 28px 摆放。仅身体完全离屏时显示，越远越淡，最低 60%。敌弹盖住箭头。单独用 queen 和 arrows 图核对。

## 复核与开销

根目录复用 hero-v2/tools 依赖和本工作区的 Vite。review 只在 Chrome 预览请求中隐藏旧场地，借用原五组演员和游戏渲染的主角、敌弹、掉落、预警。评审场景用于构图，未接入镜头逻辑。

```sh
export HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890
node concepts/aquarium/big/pack.cjs
HERO_DEV=http://127.0.0.1:61650/ node concepts/aquarium/big/review.cjs
node concepts/aquarium/big/check.cjs
```

25 张独立纹理共 1,286,330 字节，布局 6,621 字节，RGBA8 7,332,016 字节，全开 mipmap 9,770,080 字节。未重复计入已有 S04 灯贴片。Chrome 159 静态图可走区按 sRGB 系数 0.2126、0.7152、0.0722 算平均亮度 11.78%，按 64×64 逻辑像素分块的最高均值 13.72%。整数镜头位置逐点检查，每个视野至少完整包含一处地标。

## 生图记录

landmarks.png 参考旧 floor.webp，hud.png 为透明独立原稿。地板和墙体取自已交付的 S01、S02。

Transparent background. Large landscape 3 columns by 2 rows of exactly six isolated flat ground decals, each separated by empty space. Painted anime arcade RPG game assets matching the supplied dark navy aquarium server room floor, seen directly from above. Muted blue metal, cold monochrome navy steel with subtle desaturated pale blue highlights and ink contours. Low contrast. All decals completely flat and submerged. Top left a large round ribbed industrial storm drain with parallel grille bars, top middle a dark branching hairline crack network without any tile underneath, top right a long worn segmented painted double line with three diagonal faded rectangular stencil bars, no letters. Bottom left a submerged abandoned dark computer keyboard with loose curled cable and unlabeled keys, bottom middle an oblong rectangular access hatch with two inset recessed handles and hinges, bottom right a sunken fan vent with corroded mesh. No glow, no yellow or red, no readable characters, no decorations, no background panels or frames, each object fully visible with transparent margins.

On transparent background, TWO separate assets stacked with plenty of space between for video game UI. TOP: one simple small bright WHITE solid double chevron pointing RIGHT with thick navy ink contour, like two consecutive > > marks, angular open ends, no enclosing circle, monochrome, for directional indicator. BOTTOM: one long narrow horizontal strip of soft white misty light with maximum light along its straight top edge, smoothly fading to transparent downwards, uniform along its length, for a subtle white-tintable screen edge highlight. No logos, no stars, no other objects.
