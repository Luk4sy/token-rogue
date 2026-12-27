# S03 · 水族馆边框微动

基于 bf1beba。仅交贴图与摆位，动作岗位负责驱动。[空缸、常态、偏移对照](review.png) 从上向下排列。[全图](world.webp) 是静态回拼。原墙图未改，缺少新图集时保留现有场景即可。

## 读取顺序

1. 加载 [ambient.json](../../../game/public/assets/aquarium/big/ambient.json) 与 [ambient.png](../../../game/public/assets/aquarium/big/ambient.png)。parts 与 PartAtlas 兼容。groups 与 [layout.json](../../../game/public/assets/aquarium/big/layout.json) 的 walls 按下标对应，wall 仅用于核对键名，重复中段不可按键去重。随对应墙裁剪，仅实例化或更新可见组。
2. 每组先铺原墙，再铺 back，最后画 actors，各层均放在敌弹、预警、角色及 S04 的下方。back 是不透明空缸或干管口补片，盖住原画中的整只动物和整股水流。两层一起启用，隐藏动物时仍保留 back。切勿将原墙与 back 交叉淡化。
3. back 为 [键, x, y, 宽, 高, 左右镜像]，actors 追加 [alpha, 水平最大偏移, 垂直最大偏移]。位置已经是世界锚点，尺寸已经是逻辑像素。PartAtlas.sprite 创建后按给定宽高覆盖默认缩放，镜像只反转局部 x 轴。自行裁图时取 left/top/w/h，锚点为 (pivot − [x,y]) / [2w,2h]。stream 锚点在管口 (23/54, 4/93)，其余居中。
4. glass 覆盖 14 个鱼缸。tetra、minnow 原图朝左，前者 28 条、后者 24 条，建议 5～9 秒往返一次，分组错开相位。column 覆盖 6 个水母缸。jelly 可在 ±8px 内缓慢升沉，伞部轻微收放，触须延迟跟随。位移不超过数据给出的矩形范围，额外网格形变请裁到缸内。Boss 出场时按 bossOnStage 隐去鱼群，保留空缸，让现有 S04 接管。水母也可同步收暗。
5. upper、lower 是干管口，四角各贴一次。stream 是独立透明件，建议约 0.9 秒循环。固定顶端和底部接水点，沿网格纵向向下传递轻微明暗变化，中段左右摆动不超过 0.6px，避免整股水位移或叠加多张。使用普通透明混合。
6. 灯位复用 layout.lights。仅取 strip 20 个、rack 15 个，忽略 tank。格式 [类型, 中心 x, 中心 y, 宽, 高, 顺时针角度]，侧墙需转 90°。普通波建议用暗色遮片在 0～0.12 间慢变，周期 3～6 秒，不加光晕。Boss 战撤掉遮片，保持原灯色切换逻辑。

## 出图检查

在仓库根目录复用 hero-v2/tools 依赖，无需浏览器或音频。

```sh
export HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890
node concepts/aquarium/ambient/pack.cjs
node concepts/aquarium/ambient/check.cjs
node concepts/aquarium/ambient/review.cjs
```

8 件共用一张 232×509 PNG，168,015 字节，JSON 16,587 字节，RGBA8 472,352 字节，逐级向下取整含 mipmap 629,236 字节。check 核对图集间距、24 组墙序、最大平移范围与 WALKABLE。review 用 Sharp 回拼，不包含真实运行时的灯光、网格和镜头。未验证动作接入、性能或全量构建。

## 出图来源

空鱼缸取自 ../../boss-fx/tank.png，水柱取自 nw.webp 并分离背景。dry.png 由 nw、sw、left0 三块墙拼为参考后补画。animals.png 另参考 top0.webp。生成提示词如下。

Edit this background for game sprite separation. Preserve exact original canvas size, framing, object positions, dark colors and spacing. Remove BOTH turquoise falling water streams including puddles, splashes, highlights, all droplets below both pipes. Both pipes are now completely dry, dark inside, retain exact metal faucets at same positions, reveal server rack panels behind where water used to be. Remove the jellyfish including every tentacle from right glass tank, revealing empty dark blue water. Retain the pink and cyan sea plants at bottom and subtle glass reflection on sides. No bubbles, no fish, no other changes. Keep all three slices precisely aligned as input.

Transparent background, sprite assets only, isolated. Exactly three simple small marine animals from the glass screens in these references. One upright cyan jellyfish on LEFT half, thin long gently curving trailing tentacles pointing down, translucent bell with turquoise glass shading and very fine pale rim. On RIGHT half, two separate individual tiny teal fish stacked vertically with clear space between them, both facing LEFT in side profile, one plump diamond tetra fish and one streamlined minnow. Keep them stylized like the references, painted in soft muted teal blues for a dim distant aquarium, unlit with NO halos glow or white sparkles, clean readable shapes. No water background, no glass container, no text, no motion lines, no bubbles, no other objects.
