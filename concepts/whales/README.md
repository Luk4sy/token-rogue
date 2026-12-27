# 会飞的鲸鱼 · 动作接入说明

[两把武器四阶](tiers.png) · [灰度](tiers-gray.png) · [六炮齐发](dense.png) · [灰度](dense-gray.png) · [半径](radius.png) · [四倍拆件](parts-4x.png)

四阶图按列为白、蓝、紫、红，按行是水炮、回旋去程、回旋回程。中央鲸影用整组 30% 不透明度加色混合，压在杂兵下。六炮图有冲锋预警，按 F03 不出鲸影。两张均为在 1200×760 实际渲染场地上按逻辑尺寸拼的静态示意。没有接管游戏动作代码。

## 加载和坐标

game/public/assets/whales/ 下的 whales.png 为 1024×720，27 件共 726944 字节，RGBA8 含 mipmap 约 3.75 MiB。可见区域合计超过 53 万像素，512 方图放不下。whales.json 沿用第三批 parts、poses，画布扩大到 2048 方形，中心读 center，即 (1024,1024)。图集每逻辑像素 4 像素，原件坐标每逻辑像素 8 单位。默认朝右，x 向右，y 向下。

- 取 left、top、w、h 为子纹理矩形。局部 anchor 为 [(pivot[0]-x)/(2w), (pivot[1]-y)/(2h)]。每件基准 scale 为 0.25。
- poses 每项依次是键、X、Y、顺时针度数、左右翻转，后两项默认 0 和 false。按数组先后从后往前画，局部位置为 ([X,Y]-center)/8。joints 挂点减本件 pivot 再除 8 得局部逻辑偏移，旋转和缩放随父件。
- 核对图绿色圆取自 gameContent.weapons 的 projectileRadius。水炮四阶半径 10、11、12、14，回旋 22、24、26、30。容器缩放用快照 radius 除本武器红阶半径。尾鳍、背鳍和水效可超出圆，位置以身体为准。

## 四阶共用

按 tiers[tier-1] 取 tint、wakeLength、bubbles、stars。先将同一姿势所有部件对应的 _rim 白色剪影按 tint 染色，随后整体覆盖蓝色原件，避免关节露边。白阶浅灰白边配少量 impact。蓝阶短 wake，紫阶长 wake 加 bubble，红阶仍是水蓝主体，细红边与两枚 star。wake 原长 52，右端为锚点，可沿 x 缩放。line 是 24×4 的连续水线段，两端逐行 RGBA 一致，沿 x 接续或拉长。白色遮罩、气泡、尾迹和星点按同一规则复用于后续武器。

| 用途 | 零件与时机 |
| --- | --- |
| F01 whale_gun | dart 身、dart_tail 尾鳍、dart_fin 胸鳍。尾和鳍在各自 root 摆。掌心 jet，命中 impact。 |
| F04 boom_whale | ball 身、ball_tail 尾，整体转动。arc 放在去程后方，回程换 dashes，额外在品阶边下面放略放大的浅青剪影，红阶回程加 vortex。去回拍击各复用一次 ring。 |
| F03 spirit | spirit 头身、stock 尾柄、fluke 尾鳍、pectoral 胸鳍。静姿宽约 200。先合成整鲸再统一降透明度，局部搭接处已留过渡。整场最多每 4 秒一条，持续 0.6 秒，上限 30%，在怪和预警下，Boss 预警时不出。 |
| F06 暴击 | spike_1、spike_2、spike_3 从击中处向外扇开，配 star，数字沿用现有字体。命中品阶看 enemy_hit。 |

原稿为 whaleparts.png、whalefx.png，鲸影颜色来自 holo.png。根目录运行 node concepts/whales/pack.cjs 导出图集。用本地 Vite 地址设置 HERO_DEV（末尾带斜杠），运行 node concepts/whales/proof.cjs 复现示意图。依赖沿用 concepts/deepseek/hero-v2/tools。实际层级、动画、时间限制、连续暴击和压力帧率留待动作接入验收。
