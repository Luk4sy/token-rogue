# 第五批 · 水刀、分身炮台与主角事件

采用 role/design 90a435e 的美术清单。这里只交零件、数据和静态目标图。游戏不加载此目录。

| 示意 | 彩色 | 灰度 |
| --- | --- | --- |
| 上排水刀，下排分身，左至右白蓝紫红 | [四阶](tiers.png) | [灰度](tiers-gray.png) |
| 四武器、敌弹和预警 | [混战](dense.png) | [灰度](dense-gray.png) |
| 受击 | [撞击星](hit.png) | [灰度](hit-gray.png) |
| 即时升级 | [脚下水柱](level.png) | [灰度](level-gray.png) |
| 合成红武 | [汇流](merge.png) | [灰度](merge-gray.png) |

[四倍拆件](parts-4x.png) · [判定圆与像素标注](radius.png)。示意图在当前 1200×760 画布上用测试快照拼装，保留主角、场地、红球与预警。受击图只展示新增水珠与撞击星，保留原有闪烁、伤害数字和震屏逻辑。合成图借用同一场地作对比，实机请在新一波开始时触发。

## 图集读法

game/public/assets/surge/surge.png 与 surge.json 共 908317 字节。21 件占 655984 像素，512 方图放不下。图集 1024×1008，RGBA8 含 mipmap 约 5.25 MiB。沿用 whales.json 坐标，左上原点，x 向右，y 向下。四阶直接读 whales.json 的 tiers[tier-1]，用第四批 wake、bubble、star 和三套白色剪影 gem_rim、base_rim、barrel_rim。先染剪影再盖本体，炮管和底座剪影都放在本体下层。水弹主体始终为蓝色，红阶的串珠只作尾迹。

- parts 中 left、top、w、h 为图集像素。局部 anchor 为 [(pivot[0]-x)/(2w), (pivot[1]-y)/(2h)]。纹理基准缩放 0.25，四个图集像素等于一个逻辑像素。
- poses 从后往前，每项为 [键, X, Y, 顺时针角度, 左右镜像]，角度和镜像默认 0、false。局部位置为 ([X,Y]-center)/8，center 为 (1024,1024)。joints 减本件 pivot 再除 8 得局部逻辑坐标。姿势为参考，运动跟随事件与状态。

## 动作接入

- F02 用 gem 点亮额前。tip 锚在尖端，左端正放、右端水平镜像，分别占 32 逻辑像素。中段 blade 每段 16，可重复或单段拉伸，短于 64 时两尖各缩到全长一半。左右各留了 3px 采样扩边。目标挂 hoop。爆破中心和半径按 explosion 事件，不依据弹丸猜测。
- F05 用 landing 表示落地。base 的 barrel 关节对应炮管轴，barrel 默认朝右，沿 aimY、aimX 计算角度，muzzle 为喷口。红阶在 crown 关节装皇冠。orb 为水弹，命中用小尺寸 spray 与 drop。串珠不增加碰撞。
- F08 在 player_hit 来源侧放 impact、spray、drop，避开判定中心，敌弹置顶。
- F09 在 level_gained 当下触发，移动也播，不等庆祝动作。pool 放脚下，column 以底端为轴纵向伸缩，crest 跟着柱顶。复用第四批 bubble 分散上升。站姿示意中柱高 26，柱顶低于判定点。高水柱放角色后层，0.5 秒内散完。
- F10 两件 stream 相差 180° 绕向武器，汇合时用新品阶染 flash，红阶可复用第四批 spirit，按 F03 限频。商店多次合成只在下一波开始时播一次最高阶，0.5 秒内结束。合成图中鲸影按 30% 加色混合放在下层。

## 圆边坐标

circles 给的是子图内像素坐标，边界以像素格边计，采样点为 (x+0.5,y+0.5)。两件均按中心锚定。圆内的水刺、串珠和光效不能改变判定。

| 件 | 左上 | 子图中心 | 图集中心 | 边缘半径 | Sprite 缩放 |
| --- | --- | --- | --- | --- | --- |
| burst | (3,3) | (280,280) | (283,283) | 280px | 事件 radius / 280 |
| orb | (951,153) | (28,28) | (979,181) | 28px | 快照 radius / 28 |

核对图从 gameContent 读取水爆 70 与四阶水弹 7，绿色线标出真实圆边。外圈水刺向内收，圆外没有非透明像素。

仓库根目录执行 node concepts/surge/pack.cjs 导出，node concepts/surge/verify.cjs 检查图集、引用、圆边与水刀接缝。将 HERO_DEV 指向本地 Vite 地址，带尾斜杠，运行 node concepts/surge/proof.cjs 重建截图。依赖沿用 concepts/deepseek/hero-v2/tools。动态效果、帧率、真实事件顺序及游戏加载仍待动作岗位验证。

### 红阶射线的叠色次序

tip 和 blade 的刀身保持原图青白，白色 tint、alpha 1。只染色后方的轮廓副本。红阶示意中后层纵向比例 0.96、颜色 #fb5660、alpha 0.68，前层纵向比例 0.78，单侧露出约 0.63 逻辑像素。两层长度相同。两端金星复用 whales 的 star。不要给整个射线容器加红色 tint。炮台、鲸鱼和回旋鱼也仅染 _rim，水泡弹保持青蓝。
