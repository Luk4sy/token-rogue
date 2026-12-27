# 大肥鱼角色交接 · 57759 试玩基线

本地分支 `Luk4sy/art-gen`，包含 main 的 `b2baad8`。主人试玩的服务在 <http://127.0.0.1:57759/>，静态构建目录是该机的 `/tmp/art-tools/play-glide`，请保留。新实验另选端口和输出目录。后续 Claude 接动作，出图岗位接素材。

协调人已实测待机、跑步转身、边跑开火、冲刺。受击、庆祝、阵亡、通关保留现有触发和试验姿势，四项均未完成验收。新图到位前不要把现有正面表情当最终成品。

- [标准形象](../whale-maid-v1.png) · [动作参考](../../codex-v2/actions.png) · [站姿目标和拆件](stand-target.png) · [补图提示词](pose-prompts.md)
- 四倍检查图有 [闭嘴、眨眼、跑、开火](review/face-4x.png)、[八向滑行](review/slide-4x.png)、[起扑](review/enter-4x.png)、[起身](review/exit-4x.png)。
- 60 fps 片段有 [待机](review/calm.mp4)、[起停转向](review/poise.mp4)、[开火](review/fire.mp4)、[八向冲刺](review/glide.mp4)。这些是 Chrome 调用真实渲染器，向快照注入动作的受控录像。正式入口另用键盘实测。

## 先看代码

源码均在 [game/src/render](../../../game/src/render/)。

1. `stage.ts` 每次渲染用 `alpha` 插值玩家前后位置，再调用 `HeroRig.update`。判定点独立放在玩家插值位置。动画不能写回快照。环绕图标在 `renderOrbitWeapons`，纹理由 `textures.ts` 管理。旧整人冲刺残影已移除。
2. `heroMotion.ts` 管理动作与上身开火通道。每帧按实际 deltaMs 前进，最多 50 ms，弹簧分步至每步最多 8 ms。暂停冻结，runId 改变或 run_started 重置。步幅周期 112 逻辑像素，以引擎前后坐标估算速度，乘显示帧时长推进。转身时步态相位不断。
3. `heroRig.ts` 的 view 包含水痕、水浪和带轮廓滤镜的角色容器。角色容器内 body 和 Slide 互斥。body 以骨盆附近为根，分层挂后发、尾巴、腿、衣裙、手臂、头和呆毛。待机、跑、开火、受击共用侧身骨骼。正面只给庆祝、阵亡、通关。任何时刻身体各部件完全不透明，不能用两套人物交叉淡化。轮廓滤镜继承渲染器分辨率并开抗锯齿，避免高倍屏发糊。
4. `running.ts` 的 Running 承担整套侧身动作。lower 是两条腿，view 内是远手、裙装、近手。Skin 横向 19×5 或纵向 5×19，肘膝附近连续混合两段骨骼。手掌和拳头只替换同一网格的纹理。`gait.ts` 用分段曲线采样两腿，错半周期，支撑段脚踝横向线性后移，膝盖用双段逆运动学求解。`softPart.ts` 按顶点权重弯曲后发、尾巴、裙摆、呆毛。
5. `profile.ts` 的 Profile 切换三张完整侧脸，Slide 用一张趴滑整身图，33×17 网格分别驱动发梢、尾鳍和呆毛。不要压缩嘴部网格，会破坏下巴轮廓。
6. `danger.ts` 用敌弹、敌人、预警线段边缘净距 80、40、20 判危险。外圈始终取玩家真实半径，通常 12 px，80 ms 变亮、250 ms 变淡，离开后保持 150 ms，受击保持 650 ms。中心点常显。

## 素材、坐标和图集

运行目录在 [game/public/assets](../../../game/public/assets/)。本目录的 `hero_*.png` 是 1254×1254 透明原件，已对齐在共同画布上。坐标原点在左上，x 向右，y 向下。局部默认朝左，flip 为 1，朝右为 -1。

| 来源 | 运行件或用途 |
| --- | --- |
| hero_hair_back、hero_tail、hero_ahoge | 后发、尾巴、呆毛，三处根锚点为 (580,420)、(776,1020)、(564,112) |
| hero_leg_l、hero_leg_r、hero_leg_sit | 跑步双腿复用 leg_l，正面双腿与镜像坐腿另用。左右髋参考 (454,880)、(692,880) |
| hero_arm_l、hero_arm_l_fist、hero_arm_r、hero_frill | 摊掌、握拳、正面右手与袖褶。左肩 (432,692)，右肩 (712,692) |
| hero_head、hero_torso、hero_skirt、hero_cup | 正面头、胸、裙、奖杯。颈 (580,622)，腰 (580,790) |
| hero_eyes_closed、hit、happy、dizzy、win | 正面表情。closed 与 hit 在本版隐藏。hero_eyes_open 仅留源文件 |
| hero_profile、hero_dress、hero_dash | 图集保留旧件。profile 仍提供侧脸定位元数据，运行图使用下方新件 |
| stand-target.png | tools/stand.cjs 切出 stand、support、bent。待机跑步共用新裙装，左右站腿分别用白袜支撑腿和弯腿 |
| profiles.png、surf.png | tools/slices.cjs 导出 calm、blink、shout 三张 314×286 完整侧脸和 600×300 趴滑图 |
| water-sheet.png、orbit-sheet.png | tools/water.cjs 导出 water 的 wave、wake、splash、ring，以及 orbit 的四把武器和白色轮廓遮罩。滑行只用 wave 与 wake，其他底图留作复用 |

`tools/pack.cjs` 将每个原件缩到 627，裁透明边，用 MaxRects 排进 1024 方图，每边 3 px 留白。`hero/hero.json` 的 x、y、pivot、joints 用原件坐标，left、top、w、h 用图集像素。子纹理局部锚点为 (pivot − 裁切原点) / 2，Sprite 再除以子纹理尺寸得到归一化 anchor。脚本中的 p 表定义 pivot，joints 沿用仓库 JSON 的人工标注。新增零件时也要同步 layers 和关节标注。运行时骨骼参数写在代码里，不会自动从 joints 推导。

body 的 pivot 是 (580,831)，缩放 110/1222。Running 的两个容器置于 (580,855)，反向缩放以直接用逻辑像素。stand 的局部 pivot 为 (163,97)，Slide 为 (300,195)，比例 0.22。共享原图由 Pixi Assets 缓存，销毁子纹理用 destroy(false)。

## 动作切换

- 依次优先处理 gameover、victory 或末波静止扫尾、dashTicks、末波移动扫尾、受击、庆祝、跑或待机。受击约 260 ms。level_gained 与 weapon_merged 设置一个待播标志，回到 playing 再播约 520 ms，商店期间多次合成合并为一次。正面动作仍是试验版。
- 起跑 run 从 0 到 1 用 132 ms，停步从 1 到 0 用 164 ms。weight = run² × (3 − 2 × run)。当 (1 − weight) × (1 − dive) > 0.89 才用站立腿，并把远手移到裙前。普通起跑按 60 Hz 从首个有移动且 dt 非零的画面算，第 2 帧换跑腿，完全跑动后停步第 8 帧换站腿。120 Hz 分别为第 4、16 帧。中途反向或掉帧按实际阈值，不能按固定帧号切。双脚按当前高低错开落地，裙装始终同一张。
- 转身 110 ms，约 50 ms 整体镜像，最短方向保持 130 ms。身体宽度最低为通常的 87.5%。眨眼需待机且不在刚转身、开火期间。
- 非炮台 weapon_fired 以 110 ms 间隔触发表演，朝目标短暂转身，弹簧驱动近手伸出和收回。fire > 0.36 时换摊掌。主角弹丸的掌前衔接在 stage.ts 的 renderProjectiles，配对的非背向弹前 50 ms 暂不画，之后至 180 ms 接回引擎轨迹。此处有近距离先命中后见弹的风险，判定与射速未改。
- 起扑 dive 约 60 ms 到 1，退出约 100 ms 到 0。到 0.65 时在同一帧用 Slide 替换整个身体，60 Hz 通常第 3 帧进入滑行，结束后第 3 帧回骨骼。整体倾斜上限 0.61 弧度。水浪和一条水痕 190 ms 内淡完。

## 复现工具

从仓库根目录执行，使用 Node 24、npm 和本机 Google Chrome。工具独立安装，不改变 game 依赖。默认输出在忽略目录 `.cache/hero-v2/`，可用环境变量 HERO_OUT 改到新的临时目录。不会覆盖运行素材。

```sh
T=concepts/deepseek/hero-v2/tools
HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 npm ci --prefix "$T" --no-audit --no-fund
for task in pack stand slices water; do node "$T/$task.cjs" || exit 1; done
for file in hero.json hero.png bent.png support.png blink.png calm.png shout.png stand.png surf.png; do
  cmp "$T/../atlas-old/$file" ".cache/hero-v2/hero/$file" || exit 1
done
for group in orbit water; do diff -qr "game/public/assets/$group" ".cache/hero-v2/$group"; done
```

另开终端在 game 中运行 `npm run dev -- --host 127.0.0.1 --port 61650 --strictPort`。若端口已用，改用空闲端口并同步下方地址。所有网址保留末尾斜线。

```sh
T=concepts/deepseek/hero-v2/tools
export HERO_DEV=http://127.0.0.1:61650/
export HERO_PREVIEW=http://127.0.0.1:57759/
# measure.cjs 和 check-rig.js 已停用，旧骨骼私有字段不再适用。
node "$T/capture.cjs" calm poise fire glide
node "$T/zoom.cjs"
node "$T/play.cjs"
node "$T/stress.cjs"
```

- 【旧版，已停用】measure 使用本目录 check-rig.js，真实 GameDriver 与引擎，伪随机输入 30 秒共 1800 帧，检查可见身体、手脚数量、透明度与宽度。整张滑行图按一个完整人计。再以模拟 60 和 120 Hz 的时间戳各取 300 帧，记录膝、手、头发代表顶点的世界坐标到 CSV。测试依赖当前私有字段与网格拓扑。整体镜像会带来单帧世界坐标大位移，零重复不代表零跳变。没有实测物理 120 Hz 显示器。
- capture 也支持 unified、run-fire、orbit、hit、celebrate、death、victory。每个名字对应一个逐帧 PNG 目录和一份 60 fps MP4。zoom 读取前述四组帧并导出四倍检查图。不可把试验录像视为真人游玩结果。
- play 在正式入口按键实测。stress 在 1280×720、DPR 2 Chrome 中对 stress 场景采集 30 秒 RAF 间隔，并保存 bullets 灰度图。sharpness 用 HERO_BASE 指向旧版 Vite 开发服务，与 HERO_DEV 比较两种分辨率和两种 DPR 的待机、跑步。
- 当前仍需独立验证重开后显存、贴边阵亡、商店合成跨波播放、后四动作与最新素材。开场页底图属于后批次，纯静态服务请求 title_bg.webp 可能返回 404，界面走默认背景。未修改 UI。

## 运行图集与旧素材归档

游戏目录 hero/compact.png 配 compact.json。新图为 1424×1372，PNG 2,399,072 字节，JSON 12,520 字节，合计 2,411,592 字节。按 RGBA8 × 4/3 估算完整 mipmap 约 10.42 MB（9.94 MiB）。旧十张 PNG 共 4,046,019 字节，约 14.63 MB（13.96 MiB）。运行时只加载 compact。其余源件见 [atlas-old](atlas-old/)，其中 hit.png、reactions.json、reactions.png 不由上面四个脚本生成。

根目录执行 node concepts/deepseek/hero-v2/tools/compact.cjs，逐行复制原 RGBA 到新位置，无缩放无旋转。重新解码后逐件与旧图逐通道比较，30 件差异均为 0，含完全透明处的 RGB。此命令读取 atlas-old/ 并覆盖运行图集，建议在独立工作树执行。两套后发、尾巴、呆毛尺寸和关节一样，实测像素不同，因此保留两套。图集四边各留 3 像素。运行时请保留原 mipmap、过滤设置和网格局部坐标，注意 MeshPlane 子纹理 UV 要用图集内矩形，不要直接把整张图传给网格。

compact.json 的 parts 沿用旧裁切规则，mapping 提供下表映射。poses 完整保留 reactions.json，profile 单列在根节点，只含定位元数据。四张侧脸沿用 profile 的原件坐标。stand、surf 的 pivot 为原锚点的两倍，除以 2 仍是 (163,97)、(300,195)。support、bent 继续由 Skin.stand 顶点定位，无独立 pivot。旧 hero.png 的其他图像未收入，切换前请移除对这些旧纹理的加载依赖。

| 旧文件 / 部件 | compact.json 新键 | compact.png 左、上、宽、高 |
| --- | --- | --- |
| hero.png / profile | profile | 只用定位 |
| hero.png/hair_back | parts.side_hair_back | 609, 3, 454, 310 |
| hero.png/tail | parts.side_tail | 1195, 218, 213, 215 |
| hero.png/ahoge | parts.side_ahoge | 1196, 1239, 135, 75 |
| hero.png/leg_l | parts.side_leg_l | 1195, 766, 95, 207 |
| hero.png/arm_l | parts.side_arm_l | 1195, 439, 215, 100 |
| hero.png/arm_l_fist | parts.side_arm_l_fist | 3, 1216, 192, 100 |
| reactions.png/head_hit | parts.head_hit | 463, 319, 360, 293 |
| reactions.png/head_happy | parts.head_happy | 829, 319, 360, 293 |
| reactions.png/head_dizzy | parts.head_dizzy | 463, 618, 360, 293 |
| reactions.png/head_win | parts.head_win | 3, 625, 360, 293 |
| reactions.png/hair_back | parts.hair_back | 3, 309, 454, 310 |
| reactions.png/tail | parts.tail | 1195, 545, 213, 215 |
| reactions.png/skirt | parts.skirt | 829, 618, 360, 143 |
| reactions.png/torso | parts.torso | 1250, 1132, 161, 101 |
| reactions.png/ahoge | parts.ahoge | 1009, 1286, 135, 75 |
| reactions.png/arm_r | parts.arm_r | 1009, 1059, 103, 100 |
| reactions.png/arm_l_fist | parts.arm_l_fist | 1009, 1192, 181, 88 |
| reactions.png/arm_l | parts.arm_l | 323, 1209, 205, 90 |
| reactions.png/leg_l | parts.leg_l | 369, 625, 70, 196 |
| reactions.png/leg_sit | parts.leg_sit | 534, 1209, 146, 160 |
| reactions.png/cup | parts.cup | 1250, 979, 166, 147 |
| reactions.png/ahoge_drop | parts.ahoge_drop | 201, 1216, 115, 85 |
| calm.png | parts.calm | 829, 767, 314, 286 |
| blink.png | parts.blink | 369, 917, 314, 286 |
| hit.png | parts.hit | 3, 924, 314, 286 |
| shout.png | parts.shout | 689, 1059, 314, 286 |
| surf.png | parts.surf | 3, 3, 600, 300 |
| stand.png | parts.stand | 1069, 3, 326, 209 |
| support.png | parts.support | 1296, 766, 95, 207 |
| bent.png | parts.bent | 1149, 979, 95, 207 |
