# 受击、庆祝、阵亡、通关零件

[四倍拼装预览](check-4x.png) 从左上到右下为 [hit](hit.png)、[celebrate](celebrate.png)、[death](death.png)、[victory](victory.png)。受击按动作参考第 5 格做偏正面后仰，另外三套正面。四套都使用这一套正面零件，不依赖侧身身体、腿或头。头含整张表情和刘海，运动时后发、尾和呆毛单独摆动。阵亡换软垂呆毛和坐腿，通关奖杯独立。

运行素材是 game/public/assets/hero/reactions.png 和 reactions.json。新增 1024 方图与原 hero.png 并存，未覆盖动作分支依赖的图集。RGBA8 约 4 MiB，含 mipmap 约 5.33 MiB。接入方按需加载并开启 mipmap。若最终需全角色单图集，应等动作稳定后剔除旧版未使用区重新排图。

- parts[name] 与上级 README 一致。left、top、w、h 是图集像素，x、y、pivot、joints 是原 1254 画布坐标。局部锚点为 (pivot − [x,y]) / 2，Sprite 的 anchor 再除以 [w,h]。手臂的肩肘腕、腿的胯膝踝用于网格蒙皮。右肢用同一纹理镜像。
- poses[name] 按后到前排列，每项为 [零件名, 目标锚点 x, 目标锚点 y, 顺时针角度可省略, 左右镜像可省略]。默认 0 度、不镜像。先在局部翻转再旋转。按原画布摆放时 scale.x 为 ±2，scale.y 为 2，容器基准 (580,831)，整体比例 110/1222。姿势只供关键点参考，随动和过渡交给动作层。
- heads.png 与 parts.png 为生图源。hero_*.png 是每件 1254 方形透明底原件，复用上一版正面结构件。仓库根目录运行 node concepts/deepseek/hero-v2/tools/reactions.cjs 会重导出零件、图集、JSON 和目标图，依赖安装见上级 README。更改请先保留手工编辑。

## 出图提示词

Production art for a chibi whale maid game rig. On a SQUARE transparent canvas draw a TWO BY TWO grid of FOUR complete isolated HEADS, same angle as the second reference bottom row, front with subtle turn toward screen left. No body, no neck, no back flowing hair, NO hair antenna, no effects. Include entire short bangs and bob framing chin, both ears with flipper fins, white frilled headband and blue bow on screen right. All four with same size, same face and complete chin, separate transparent gaps, same character as references. Upper left: hurt! squeezing eyes tightly shut > < and gritted teeth wincing, blush. Upper right: level up joy, closed crescent happy eyes and big open laughing mouth. Lower left: knocked out dizzy, two dark blue SPIRAL eyes and small o mouth. Lower right: victory! both brilliant blue eyes wide open sparkling looking up to screen left, joyful cheering mouth. Absolutely no labels, no words, no other graphic elements, no trophy. Deep navy ink, clean cel shading and glints.

A transparent SQUARE production cutout parts sheet for the same chibi maid game sprite, 2 columns x 3 rows, 6 isolated parts separated by wide empty transparent margins. ONLY draw the following six detached pieces, no head or body, no text. TOP LEFT: one complete straight short chibi arm extending horizontally, hand on left, shoulder on right, puffy navy long sleeve, gold trim on cuff, lace, small clenched fist. TOP RIGHT: same single straight arm, this time the hand is an open relaxed palm with five fingers. MIDDLE LEFT: one straight white stocking chibi LEG vertical, thigh to dark navy gold stud Mary Jane shoe facing FRONT, toe points toward viewer. MIDDLE RIGHT: one seated white stocking chibi leg in foreshortening, shoe sole visible facing viewer with gold button, leg angled down from right to left. BOTTOM LEFT: a luxurious gold two handle victory trophy cup with dark wooden base and embossed star, no hands. BOTTOM RIGHT: one single curved limp indigo blue hair antenna lock drooping like a wilted plant, root at top right, tip curves down left. Match same detailed clean cel shaded colors and dark fine outlines, transparent background.

## 侧身受击与单手举杯修订

战斗中受击直接使用 game/public/assets/hero/hit.png 替换 calm.png，大小 314×286，局部 pivot (170,265)，与原 profile 完全共用锚点。正面 hit 仅保留为备用。通关用新 poses.victory，arm_r 是叉腰手，奖杯避开双眼和嘴。请同步更新 reactions.png 与 reactions.json。

Exact game cutout expression replacement. Preserve the entire first transparent sprite precisely, same framing, same hairstyle, colors, frill headband, ear fin, bow, left-facing side view, tiny nose, complete smooth pale chin and overall head placement. Change ONLY the expression to a wince from taking damage: one visible eye tightly squeezed shut in an angular > shape like the second reference upper-left, one tiny grimacing mouth with clenched white teeth, blush. No extra hair, no text, no tears, no FX. Transparent background. Keep the same margins.
