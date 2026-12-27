# C06 · Grok B 版零件交接

依据 138e0cf 的 [B 版](../girls/grok.png) 和 role/design 的 a6f7450。原设来自 ai-chan-sheets 776175694e43123db379d3b3160ec6c35c48378f，原作者 [ZipZipPipe](https://space.bilibili.com/4168597)，仅限非商业使用，转载请保留署名。

[46 件平铺](parts.png) · [定稿与回拼，左原右新](comparison.png) · [十姿势](assembled.png) · [两侧极限转角](limits.png) · [实尺](battle.png) · [灰度](battle-gray.png) · [纯黑剪影](silhouette.png)

十姿势从左到右、从上到下为 [立姿](poses/stand.png)、[走左](poses/walk_l.png)、[走右](poses/walk_r.png)、[瞄准](poses/aim.png)、[斜上](poses/aim_up.png)、[冲锋](poses/dash.png)、[硬直](poses/rest.png)、[跪坐](poses/kneel.png)、[受击](poses/hurt.png)、[半血](poses/half.png)。总览按格适配，单张保留图集 4 倍像素。场景 2400×1520 对应 1200×760，左上立姿、右上瞄准、左下冲锋、右下硬直。仅用于核对造型和尺寸。

## 数据约定

游戏只加载 game/public/assets/bosses/grok.png、grok.json。图集 1056×1349，PNG 2373168 字节，JSON 38831 字节。RGBA8 解码 5698176 字节，含完整 mipmap 逐层取整为 7595724 字节。不要额外补成 2 的幂次方。目录中的六张原稿用于打包，source/ 为 46 张同名 1254 方形透明零件。姿势不烘外轮廓，运行时整人统一处理。图集只有零件线稿，每侧预留 3px。

沿用 mobs 的 parts、poses。原件画布中心 (627,627)，每 8 单位 1 逻辑像素，图集每 4 像素 1 逻辑像素。每层按数组顺序绘制，项为 [键,X,Y,顺时针角度,水平镜像,横向倍率,纵向倍率]。末两项为可选扩展，默认 1。位置为 ((X−627)/8,(Y−627)/8)，相对 Boss 圆心。原图内关节坐标在 joints，pivot 与 root 相同。

- 通常按 left、top、w、h 裁图，锚点为 ((pivotX−x)/(2w),(pivotY−y)/(2h))，显示倍率为 0.25 乘对应姿势倍率。
- wing_r、droop_r 带 mirrorOf。两张右侧源图保留，但图集读取对应左侧矩形及左侧锚点再水平翻转，与姿势镜像异或。其余零件直接取本身。画面朝左，转身再整体翻转。
- 同一姿势可以多次引用同一纹理。后层 skirt 拉长作内衬遮挡，前层 skirt 与 armor 可错开摆。walk_l 和 walk_r 是步态参考，脚交替换位时由动作岗位做连续插值与遮挡。
- head、blink、focus、hurt、rage 共用同一轮廓、颈与发根。pony_l/r 接 tie_l/r，ahoge 对应呆毛，mess 半血追加。torso 提供 neck、hip、shoulder_l/r、wing_l/r。boot_l/r 上端延至裙内，有 hip、knee、ankle。wing 为展开，sweep 为收翼，droop 为下垂。
- 左右按画面命名。arm_l 为画面左侧远手，arm_r 为近手，均有 shoulder、elbow、wrist、grip。手掌在斧下，fingers_l/r 在斧上，松手用 claw 替换指片并盖住腕口。追击时斧头在头后、近手指下。瞄准只转斧和手，不整体旋转身体。
- shaft 与 shaft_broken 的 grip1、grip2 为平举两握点，柄尾为 butt。先画柄，再画 blade 或 blade_broken，两件 socket 对齐，刃心取刃的 blade 关节。只沿柄局部 Y 缩放，斧刃等比保持 1，旧整斧见 archive 目录。正常版暗红细裂纹，半血换粗裂纹缺刃和 crown_broken 缺角。冲锋时 rush 的 hand_l、hand_r 分别对 grip1 和 gripDash，整把斧在双手之后。硬直以 rest_body 的 grip 对 gripRest，斧尾上段由头发遮挡，头上再按 gripRest 盖一层 rest_grip 和 fingers_l，让手指压住露出的柄，头 rest_head 围绕颈点头。跪坐时斧已离手。碎片仅使用 blade_shard_0～3、crown_shard_0～2，转星用 dizzy，火花用 spark_a/b。
- limits 和 limits_back 是检查姿势，双臂相对自然位各偏 60°、翼 20°、马尾 25°、头 10°。不得把检查姿势加入战斗状态。

## 复验

使用 hero-v2/tools 的依赖，从仓库根目录运行 node concepts/bosses/grok/pack.cjs、node concepts/bosses/grok/check.cjs、node concepts/bosses/grok/review.cjs。HERO_DEV 为本地 Vite 根地址。poses.cjs 只描述静态评审姿势。Chrome 临时合成，未改游戏代码。

- 立姿含斧 154px，王冠到脚约 147px，脚底在圆心下 40.25px。瞄准含配件 113px，硬直 111.5px。冲锋最前端离圆心 68.5px，上下极值为 −42 和 +37.5px。圆圈半径固定 30px。
- 五头 alpha 逐像素相同。斧柄中线最大偏差半个图集像素，十处握点最大偏差 0.05 逻辑像素。立、走、瞄准、受击、半血、硬直及测试姿势判定圈内未发现空洞。冲锋前端为斧柄和拳头交会处，圆内有负空间，必须保留冲锋判定圈。跪坐为死亡姿势，未要求遮满判定。
- 本批未接入动作。网格变形后的连续遮挡、全方向高速移动、受击中断、边墙裁切和实际性能待动作岗位验证。
