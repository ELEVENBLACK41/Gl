<!-- 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye -->

# S3 扩展 B 连接弧墙编辑实施计划

**状态　扩展 B 已完成（B1～B9），已开放范围复验通过**　[主计划](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#4-分轮交付) · [前置 A10](./S3%20扩展%20A%20连接直墙推墙与联动实施计划（已完成）A9-8暂缓.md#连接直墙调厚) · [联合验收](./S3%20多边形围合墙体联合验收（已完成）.md#连续操作联合验收) · [架构约定](../../文件架构约定.md)

**用户验收主线**　先把矩形一边弯曲并拉直，再用[双矩形基准](./S3%20多边形围合墙体联合验收（已完成）.md#双矩形验收基准)选中局部外墙、共墙和短连接段。对同一墙段连续改弓高、拖公共角、调厚、推移和拉直，逐步核对邻墙接缝、可用手柄、历史与重开结果

## 职责与依据

- 对照 Pascal [弧墙取点](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/curve-tool.tsx#L69-L169)、[接角切向](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L284)及[子弧分段](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-topology.ts#L346-L365)。按 E-002、E-005～E-007，建筑包提供几何和成组变更，编辑会话共享草稿，宿主复核后一次提交
- 沿用 [S3 圆弧基准](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#5-curve-的数据和几何)和[弧墙计算](../../../packages/architecture/src/wall/wall-curve.ts)。保留原墙 ID、方向及有符号弓高。真实偏移弧参与收口、拾取与占用，近切或多解无法可靠消歧时拒绝。端部切线只用于判定方向
- [墙定义](../../../packages/architecture/src/wall/definition.ts)现有独立弧墙限制按已验证的接型逐步放开。每步先完成纯几何和测试，再接入显示、文件与操作；加载、提交和回放采用一致规则。未交付接型仍拒绝，保留旧直墙和独立弧墙文件回归

### 调研与取舍

- [Pascal 墙菜单资格](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/definition.ts#L111-L124)和[挂载限制](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/curve-eligibility.ts)会检查门窗、附建体与挂墙物。[Archicad 曲边与拉直](https://help.graphisoft.com/AC/22/INT/_AC22_Help/030_Interaction/030_Interaction-101.htm)支持对选中的直墙段改弯。GL 以所选墙段和实际接点判定，不能从工具可见推断任意分支都可编辑
- [Pascal 弓高限制](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-curve.ts#L273-L296)会在相交时搜索安全偏移。GL 保留半圆限制和近弦回直。菜单取点遇到接角或碰撞限制时停在可用边界，数值输入不得自动改成另一个合法值。两者共用领域校验
- [Pascal 端点联动](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/move-endpoint-tool.tsx#L129-L181)按共享端更新邻墙并携带原弓高。GL 首版拖角保持每一段原有的有符号弓高，半径与圆心角按新弦重算。固定半径、指定圆心角、保持相切属于其他约束，单独评估
- [S3 各动作的编辑资格](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#各动作的编辑资格)同时适用于弧墙。复用墙底六边形、弧度菜单、调厚圆点、推移箭头和属性栏。一个动作被拒绝时，其余动作仍按各自规则判断

## 分轮实施与验收

保留 B1～B9 编号，每轮只完成一个可复验的小步。先用两墙简单接角验证，再把同一动作带到闭环和分支。弧段端点本身为 T/X 点的操作在 B8 分接型开放，邻墙远端带分支时要先确认该分支保持不变，B9 统一复验

| 步骤 | 操作与范围 | 验收条件 |
| --- | --- | --- |
| B1 · 固定端弯曲 | 只生成几何候选。先等高 L 接，再矩形单边。以有符号弓高作为输入，两端及邻墙远端固定 | 弦长 4 m、弓高 ±0.50 m 时中心线半径 4.25 m。方向反转且弓高取反，实体应重合。检查近直、半圆上限和越界，未完成接角前不提交 |
| B2 · 直弧接角 | 先单端再双端。求直线与圆弧两侧偏移边的有效交点，按端部切向配对。验证成功后按接型开放显示、拾取、正式提交及文件加载 | 0.20 m 厚的 B1 样例内外半径分别为 4.15、4.35 m。检查锐角、钝角及异厚接缝，空弦不参与拾取或碰撞，弧带侵入 Block 时拒绝 |
| B3 · 弧弧接角 | 将相邻两段依次改弯，两侧偏移弧按[接角数值例](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#轮廓接角和文件边界)允许在削角限制内短距延伸，排除另一支远交点。再测多弧闭环 | 同向、反向、近切、相切、双交点和异厚分别验证。选择结果不随墙节点枚举顺序改变；同圆连续分段按 B8-4 处理，其余无解、无法消歧或净长不足时不改原墙 |
| B4 · 修改弓高与拉直 | 复用双视口菜单取点和 3D 属性栏输入，覆盖单弧与相邻多弧。修改弓高不平移弦 | 对同一墙输入 +0.50、−0.50、±0.001、0 m。精确值不吸附，Enter 确认，Esc 或失焦取消。拉直前重查原弦位置的障碍和邻端，成功后同 ID 恢复直墙操作 |
| B5 · 公共端点 | 从直弧角到弧弧角，沿用 A9 平面抓点和 3D 墙底六边形。入射端取同一坐标，远端与各段弓高固定 | 拖角后复算两段切向、弧长、半径和轮廓。新弦短于两倍绝对弓高、内半径非正、相交或折返均拒绝。T/X 中心仍须另有合法的分支拖点规则 |
| B6 · 对称调厚 | 分别调整弧墙本身、与弧相接的直墙及相邻弧段。复用 A10 的圆点与精确输入，沿弧中点法向调厚 | 固定弦端和弓高。B1 样例厚度改为 0.30 m 后内外半径为 4.10、4.40 m。两侧接缝和占用同步复核，内半径退化、净空消失或外角撞物时拒绝。单侧调厚沿用 A10-7 评估结论 |
| B7 · 推弧墙 | 先沿弦法向平移整段，保持弦长、方向和弓高。两端应用同一位移，邻墙只按已支持的接点关系联动 | 以两侧直墙均垂直于弦的矩形为正例，双向推 0.5 m 后再改弓高。斜臂约束冲突、需要改变弦长或补删段时拒绝，不自动调用 A9-4、A9-5 |
| B8 · 分支、局部段与共墙 | 按下方 B8 步骤先处理已有正式端点，再处理弧身接入和分段。逐一复验 B4～B7 | 接点、切向与真实弧长一致。改弯只写目标段，平推按接点联动，不能带弯整排墙、复制共墙或把临时切点作为新墙。单个不合法动作不锁死整面墙 |
| B9 · 联合验收 | 在[墙体编辑能力矩阵](./S3%20多边形围合墙体联合验收（已完成）.md#场景与操作矩阵)中汇总直墙、直弧、弧弧和相邻闭环，再执行[连续操作](./S3%20多边形围合墙体联合验收（已完成）.md#连续操作联合验收) | 单项与连续操作都要通过。逐步核对合法结果、拒绝原因、ID、接缝、拾取、历史和 v2 重开，记录延期项，B9 通过后交接[扩展 C](./S3%20扩展%20C%20墙体通用编辑与连接约束实施计划（正在进行）.md) |

### B1 第一轮 · 等高 L 接（2026-12-25）

[固定端弯曲](../../../packages/architecture/src/wall/wall-edit.ts)沿用 Pascal E-002、E-005～E-007 的候选与提交分工。按快照用 `getWallCorner` 一次识别互为唯一邻墙的等高直角，再按弓高复用 `buildWallCurveFootprint`。仅主墙候选增加或更新弓高，保留原 ID、端点、扩展字段及邻墙。弧带尚未收口，不代表接角或碰撞通过，未开放界面、提交和文件加载

- [回归用例](../../../packages/architecture/test/wall-curve.test.ts)中 4 m 弦长配 ±0.50 m 弓高得到 4.25 m 半径，换向并反转弓高后弧带重合。旋转后的 5 m 弦保留 ±0.001 m 浅弧及 ±2.5 m 半圆，超限拒绝，零弓高无变化
- 异高、斜接、共线、近邻、墙身落点、分支、远端续接和挂载均未进入候选计算
- Node 22.21.1 下 `pnpm exec vitest run packages/architecture/test/wall-curve.test.ts -t B1` 通过 3 项，`pnpm test` 通过 504 项，`pnpm --filter @gl/architecture typecheck` 通过
- GPT-6.2 Sol High 独立只读 CR 未发现阻塞问题，已补测主墙或邻墙带弧、异层和双端连接并复核通过。B2 接入正式校验时需复验两墙同高 1e-46 m 的边界，平面候选可以生成，弧墙高度转为 Float32 后归零，应由既有单墙 Schema 拒绝

### B1 第二轮 · 矩形单边（2026-12-25）

沿用第一轮候选与提交的分工。[固定端弯曲](../../../packages/architecture/src/wall/wall-edit.ts)按主墙起终点保留两侧接点和原对墙。准备时核对四个直角并排除分支，调整弓高时复用同一组连接关系。仍按精确输入生成单墙弧带，接角、碰撞与发布留给 B2

- [矩形回归](../../../packages/architecture/test/wall-curve.test.ts)先复现单端限制拒绝普通和旋转矩形，再验证 4 m × 3 m 闭环单边内外弯、浅弧、半圆和越界。四角、邻墙与对墙不动，旋转后反转墙向和弓高仍得到同一弧带
- 两臂垂直主墙但对墙倾斜、远端带分支、对墙挂载、异层、异高、带弧或端点仅接近时均拒绝
- Node 22.21.1 下 `pnpm exec vitest run packages/architecture/test/wall-curve.test.ts -t B1` 通过 6 项，`pnpm test` 通过 507 项，建筑包与测试文件的类型检查、改动文件的 Biome lint 通过
- GPT-6.2 Sol High 独立只读 CR 未发现阻塞问题。补充五边形闭环回归，复核其与开口 U 形均有两个近端直角但缺少唯一对墙，不能生成矩形候选

### B2 第一轮 · 单端直弧接角（2026-12-25）

参考固定版 Pascal 的端部切向与削角限长。[单端接角](../../../packages/architecture/src/wall/joins.ts)接收同一次 B1 候选的弧线和连接关系，以公共端为原点，在两侧真实偏移圆上各取近交点。[弧带采样](../../../packages/architecture/src/wall/wall-curve.ts)保留中点，按两侧交点分别退让或延伸。两面墙共用接缝坐标，返回独立平面轮廓。当前平端弧带的拾取与占用不能表达斜接缝，本轮未接入正式墙网、界面、碰撞、提交和文件加载

- [回归用例](../../../packages/architecture/test/wall-curve.test.ts)覆盖 4 m 弦长、±0.50 m 弓高、4.15 / 4.35 m 内外半径、等厚与异厚接缝、旋转换向及极浅弧。相切、无解、超限、邻墙净长耗尽和双端请求均拒绝
- 先复现再修复两处边界。X 为 1e9 m、直墙厚 1e-10 m 时舍入导致直墙失宽。弧墙厚 0.5 m、直墙厚 1 m 时，弓高 −0.687 m 可接，−0.688 m 的接缝在同一采样段内再次穿过内弧，按真实径向拒绝
- 临时遍历 4 m 弦与 3 m 邻墙，墙厚各取 0.02、0.1、0.2、0.3、0.5、1 m，非零弓高从 −1.98 到 1.98 m 每次增加 0.02 m。7,128 组中生成 4,044 组，两墙各自和合并外轮廓均为简单环，最大采样弦高误差约 0.499983 mm。拒绝项未逐一判定可行性
- Node 22.21.1 下 `pnpm exec vitest run packages/architecture/test/wall-curve.test.ts -t B2` 通过 6 项，`pnpm test` 通过 513 项，建筑包与测试文件类型检查、本轮三个 TypeScript 文件的 Biome 检查通过。GPT-6.2 Sol High 独立只读 CR 复核上述修复后无阻塞问题

### B2 完成 · 矩形双端接角与正式编辑（2026-12-25）

对照固定版 Pascal 的 [wall-mitering.ts](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L284)、[curve-tool.tsx](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/curve-tool.tsx#L69-L169) 和 E-001～E-003、E-005～E-007，复用端部切向、会话内预览和单次发布的职责划分

- [接角](../../../packages/architecture/src/wall/joins.ts)按已核准的 L 接或矩形计算两侧真实偏移弧，保留邻墙远端及对墙轮廓。[弯曲校验](../../../packages/architecture/src/wall/wall-edit.ts)准备时固定接点，拖动时只重算受影响墙带并复核同层障碍。确认仍只更新原墙的 `curveOffset`，v2 不增加持久字段
- [弧带](../../../packages/core/src/spatial/collision/arc-band.ts)按内外弧实际止点裁剪拾取和碰撞。[网格](../../../packages/architecture/src/wall/curve-mesh.ts)按接缝和真实半径计算法线。4 m 弦、0.2 m 厚、弓高 0.5 m 时，原平端拾取漏掉的 (4.07, −0.063) 可命中弧墙，弦中点可放小型 Block
- [菜单取点与输入](../../../apps/web/src/lib/editor-operations.ts)与[属性面板](../../../apps/web/src/lib/node-inspection.tsx)共用校验器。两侧邻墙按原 ID 订阅同一份草稿。撤销、重做、取消、文件重开与碰撞回归见 [宿主测试](../../../apps/web/test/editor.test.ts) 和 [浏览器测试](../../../apps/web/e2e/editor.spec.ts)
- 支持同层等高、无挂载、无分支的直角 L 接和四面直墙矩形。单弧可从菜单再次改弯或拉直。相邻第二面改弯留到 B3，多弧的连续调整留到 B4。暂不支持的切割、接入与分支在菜单或预览时拦截

**手动复验**

1. 打开 `/editor`，点 Split，在 Build 中选 Rectangle，在平面取两个对角点画约 6 m × 4 m 的矩形，按 Esc 后选中长边
2. 点右侧「尺寸」标题行的「弓高」，输入 0.5 后按 Enter。6 m 弦长时中心线弧长约 6.111 m。两端接缝闭合，对墙不动。再次点「弧度」可向另一侧改弯，回到弦上可拉直，2D 不显示中点菱形
3. 用 Wall 画首尾相接的两面垂直墙，选一面，从 3D 操作栏点「弧度」并移动鼠标，按 Esc 验证取消。再次取点确认，检查两侧轮廓同步，撤销和重做各一步
4. 导出 JSON 后重新导入，确认替换后再点 Split，从 3D 选中弧墙，平面应高亮同一段

**验收记录**　Node 22.21.1 下 `pnpm test` 通过 516 项，`pnpm lint:editor`、编辑器相关包类型检查、`pnpm build:editor` 通过。Chrome 执行 `pnpm exec playwright test --workers=1` 通过 73 项。调厚像素回归发现新增输入行遮挡接角，改为标题行入口后原检查通过。GPT-6.2 Sol High 独立只读 CR 发现绘墙误接、剪刀无反馈与挂载校验差异，修复后复核 296 组有效候选，预览和正式轮廓一致，无遗留阻塞项

### B2 交互调整 · 菜单改弯与越界限位（2026-12-25）

按新的操作约定，选墙后不再显示或启用二维弯曲菱形。两侧通过「弧度」菜单取点，独立墙、L 接与矩形单弧可再次改弯、反向或回到弦上拉直。确认前复查原弦位置的占用和新增接点，保留原墙 ID。属性栏精确输入不自动截断

参考 Pascal 的 [取点限制](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-curve.ts#L273-L296) 和 E-005～E-007，[弯曲校验](../../../packages/architecture/src/wall/wall-edit.ts)在本次取点内保留最近的可行预览。越界后向阻塞位置二分，继续向外移动沿用边界，反向移回后恢复更新。存在障碍时沿弓高按墙厚分步检查，单次最多推进 32 步。极长薄墙的大跨度跳点只预览已检查的位置，重复确认同一落点不会额外推进

先复现再修复 0.7 m 深矩形越界弹回、4 m 与 20 m 墙快速跳点漏检、反向取点浮点尾差。Node 22.21.1 下 518 项单测通过，11 项相关 Chrome 用例通过，编辑器 lint、建筑包和 Web 生产构建通过。GPT-6.2 Sol High 独立只读 CR 已复验限位、回移、改弯和拉直

### B3-1 单端弧弧接角几何（2026-12-28）

参考固定版 Pascal 的 [端部切向与边界方向](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L284) 和 E-002、E-005～E-007。[joinWallCurvePair](../../../packages/architecture/src/wall/joins.ts) 在公共端局部坐标内联立两个偏移圆，按出射方向配对墙面，取保留方向的近交点。两墙共享接缝坐标，各自计算退让角或延伸角。复用 B2 削角限制、内弧穿出检查和半弧预留规则，未增加节点字段或编辑状态

- [回归用例](../../../packages/architecture/test/wall-curve.test.ts)核对正负弓高组合、异厚、交换顺序、独立换向、极浅弧、短墙和相切。两条 4 m 直角弦的弓高均为 −0.5 m 时，内圆相切墙厚为 8.5 − 5.75√2 m。先复现比临界厚度小 9 × 10⁻⁹ m 时误接，再按偏移半径与圆心距换算接点容差
- Node 22.21.1 下运行 `pnpm exec vitest run packages/architecture/test/wall-curve.test.ts -t B3` 通过 7 项，全量 Vitest 通过 37 个文件、525 项。建筑包与测试文件类型检查、两个 TypeScript 文件的 Biome 检查通过
- GPT-6.2 Sol High 独立只读 CR 未发现单端求交阻塞问题。已将审查发现的整墙回折样例纳入测试。两墙从 (0, 0) 分别到 (4, 0)、(0, 4)，厚 0.2 m，弓高 −1.8 m、−0.6 m。接缝可解，但首墙延伸后回折，`buildWallCurveRing` 返回 `null`
- B3-2 组合各端约束后统一采样，复核整墙轮廓、同层碰撞、正式提交与加载校验。B3-3 再开放相邻第二面改弯，联合验收多弧闭环、双视口、历史和 v2 重开。现阶段界面仍保持 B2 范围

### B3-2 正式墙网与文档校验（2026-12-28）

参考固定版 Pascal 的 [楼层接角计算](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts) 和 E-002、E-003。GL 由建筑包按原墙 ID 派生轮廓，注册定义复用正式提交和加载校验，不改变文件字段

- [接点识别](../../../packages/architecture/src/wall/wall-junctions.ts)按两弧的精确公共端识别连接，弦不参与墙身接入。正式墙网允许等高、无挂载、无分支的直角 L 接和矩形组合多弧，菜单仍沿用单弧编辑条件
- [整组收口](../../../packages/architecture/src/wall/joins.ts)以组内最小弧墙 ID 标记墙组。每个接点仅求解一次，分别组合两端约束后采样，检查两对相对墙净空、直臂净长和弧带回折。任一端失败都不替换整组轮廓
- [文档校验](../../../packages/architecture/src/wall/definition.ts)对相接的两弧仅放行公共端接触，仍检查远处二次穿插。Block 摆放按实际接缝和弧带查询。超出采样预算的邻弧由原有校验拒绝，提交失败保留原快照
- [正式墙网回归](../../../packages/architecture/test/joined-wall-placement.test.ts)覆盖双弧 L 接、相邻与相对双弧、三弧及四弧矩形、节点顺序互换和文档重新校验。增量更新保留未改墙引用，接缝延伸区参与 Block 碰撞，空弦留空。两条 4 m 直角弦均向内弯 1.5 m 时接缝可解，弧身二次穿插导致提交被拒绝
- Node 22.21.1 下运行 `pnpm exec vitest run packages/architecture/test/joined-wall-placement.test.ts -t B3-2` 通过 4 项，全量 Vitest 通过 37 个文件、529 项，建筑包及测试文件类型检查、改动文件的 Biome lint 通过
- GPT-6.2 Sol High 独立只读 CR 未发现阻塞问题。另抽查 500 组不同墙向、厚度和弓高的矩形及 72 组可提交的单弧预览，接缝端点一致，单弧预览与正式轮廓一致
- B3-3 再开放相邻第二面弯曲，验证双视口预览、提交、取消、历史及 v2 文件重开。本轮只验证正式文档和摆放查询

### B3-3 相邻第二面改弯（2026-12-28）

参考固定版 Pascal 的 [弯曲工具](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/curve-tool.tsx#L69-L169) 和 E-005～E-007。GL 复用菜单取点和属性栏共用的编辑会话，两个视口读取同一份预览。确认时只更新所选墙弓高，邻墙沿用原 ID 和节点引用

- [弯曲资格和预览](../../../packages/architecture/src/wall/wall-edit.ts)按正式接缝识别相邻弧墙，允许等高、无分支、无挂载的直角 L 接或矩形从相邻直墙继续改弯。[宿主](../../../apps/web/src/lib/node-inspection.tsx)按领域结果开放「弧度」与弓高输入。只有对墙为弧时仍不能隔边改弯，多弧组中已有弧墙的再编辑留到 B4
- [接缝](../../../packages/architecture/src/wall/joins.ts)在组内取最小弧墙 ID，避免预览按所选墙标记、正式轮廓却使用另一 ID。原邻墙排除旧轮廓后仍须复查新弧带二次穿插。[端盖接触](../../../packages/architecture/src/wall/definition.ts)与正式校验共用判断，修复第三面墙平贴新弧端时预览放行、确认失败的问题
- [宿主回归](../../../apps/web/test/editor.test.ts)覆盖反向存储、异厚、四面依次改弯、二次穿插、接缝撞物和端盖续接。每次确认只发布一次，逐步撤销重做后按 v2 文件重开核对原墙及邻墙。独立 GPT-6.2 Sol High 只读 CR 复核通过，另抽查 588 组可编辑矩形，356 个放行候选均通过正式校验，完整轮廓与预览一致
- Node 22.21.1 下全量 Vitest 通过 37 个文件、532 项。建筑包和 Web 生产构建、类型检查、改动文件的 Biome lint 通过。[Chrome 回归](../../../apps/web/e2e/editor.spec.ts)按 `S3-B3-3|S3-B2|S3-5c 菜单弯曲` 通过 4 项。B3-3 核对平面菜单预览与 Esc 取消、三维取点提交与撤销、属性栏输入 0.25 m、重做和导出重开

### B4 多弧墙组内再次改弯与拉直（2026-12-28）

参考固定版 Pascal 的 [curve-tool.tsx](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/curve-tool.tsx#L69-L169) 和 E-005～E-007。已有弧墙通过[弯曲校验器](../../../packages/architecture/src/wall/wall-edit.ts)按整组接角准备编辑，复用 B3 的邻墙轮廓、双视口草稿和单次提交。直墙仍按直接邻弧判断，只有对墙带弧时不隔边改弯

1. 绘制等高直角 L 接或矩形，依次弯曲两条相邻边。重新选中任意弧墙，点击「弧度」在弦的另一侧取点，检查两端固定、邻墙接缝跟随。Esc 取消应恢复原轮廓
2. 在 3D 属性栏依次输入 +0.50、−0.50、+0.001、−0.001 m，Enter 确认。精确输入保留毫米级弓高，Esc 或失焦取消，不新增历史。菜单取点仍有近弦吸附
3. 输入 0 或取点回到原弦拉直。原弦有 Block 或新墙端时不能直接拉直，指针停在可行边界。成功后原墙 ID 和端点不变，剩余弧墙可继续编辑。最后一面弧墙拉直后按直墙网恢复可用操作
4. [宿主测试](../../../apps/web/test/editor.test.ts)覆盖双弧 L 接、相对双弧及四弧闭环，比较预览与提交的邻墙轮廓、原节点引用、逐步撤销重做和 v2 文件重开。[浏览器测试](../../../apps/web/e2e/editor.spec.ts)核对菜单取点、属性栏精确值、失焦、取消和拉直后原墙身份

Node 22.21.1 下建筑包构建、建筑包与 Web 类型检查、改动文件 Biome lint 通过。全量 Vitest 通过 37 个文件、534 项，Chrome 按 `S3-B4|S3-B3-3|S3-B2|S3-5c 菜单弯曲` 复验 5 项通过。GPT-6.2 Sol High 独立只读 CR 未发现阻塞问题，另抽查 1,756 个可提交候选，整组轮廓与预览一致。原弦有 Block、直墙或独立弧墙时均拒绝精确拉直

### B5 直弧和弧弧公共端点拖动（2026-12-28）

参考固定版 Pascal 的 [共享端点快照](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/move-endpoint-tool.tsx#L129-L181) 和 E-005～E-007。GL 沿用 [A9 公共角规划](../../../packages/architecture/src/wall/wall-joint-move.ts)，按正式邻墙 ID 锁定精确共端的两墙。两面墙共用落点，各自保留原有向弓高与固定远端。半径、圆心角、弧长和两侧接缝从新弦重算，其他墙只更新受影响的显示轮廓

- [接点识别](../../../packages/architecture/src/wall/wall-junctions.ts)允许已有弧墙组拖成斜接或凸四边形。非平行对边按实际墙带复核占用。新弦过短、内半径退化、接角无解、翻转、形成新接点或碰撞时不提交。未开放 T/X 分支中心、弧墙组内的纯直墙角和凹多边形
- [双视口验收](../../../apps/web/e2e/editor.spec.ts)选中弧墙或相接的直墙，拖动 2D 公共抓点或 3D 墙底六边形。Esc 恢复原轮廓，松手只发布一次。检查两面墙的远端、弓高、撤销重做和导出值。[宿主回归](../../../apps/web/test/editor.test.ts)另验异厚反向墙、固定对边接缝、过期操作拒绝和 v2 重开后从邻墙拖回
- 复现并修复斜接后改弯的二次穿插。A 从 (0, 0) 至 (4, 0)，弓高 0.5 m，B 从 (4, 0) 至 (4, 3)，厚 0.3 m。公共角拖到 (5.5, −3) 后重开，A 输入 −2.5 m 时预览应标记 B 冲突，正式提交保留原快照
- Node 22.21.1 下建筑包构建、建筑包和 Web 类型检查、改动文件 Biome lint 通过，Vitest 通过 37 个文件、538 项，复用 3223 的 Chrome 回归通过 7 项。独立 GPT-6.2 Sol High 只读 CR 复核上述修复通过，抽查 1,216 组放行候选，预览与正式轮廓一致并可拖回。额外严格检查 wall-move.test.ts 仍有 23 条既有诊断，与改动前错误码和对应源码一致

### B6 连接弧墙对称调厚（2026-12-28）

参考固定版 Pascal 的 [wallThicknessAffordance](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/floorplan-affordances.ts) 和 E-002、E-005～E-007。GL 复用 A10 手柄与数值会话，沿弧中点法向投影，拖动一侧的距离乘二得到厚度变化量。输入框直接使用目标总厚度。只更新所选墙的 thickness，保留端点、有符号弓高和邻墙节点引用

1. 在 Split 中画矩形，依次把相邻两面墙的弓高设为 0.5 m、0.2 m。选回第一面，在 3D 属性栏将「厚度」从 0.20 m 改为 0.30 m。两侧各增加 0.05 m，邻墙厚度不变，接缝同步更新。4 m 弦长、0.5 m 弓高时，内外半径应为 4.10、4.40 m
2. 分别拖动 2D、3D 的圆点。Esc 取消，松手确认。再选直邻墙，输入 0.237 m，检查斜接、撤销重做和文件重开。单侧调厚和连接弧墙推移均未开放
3. [调厚校验](../../../packages/architecture/src/wall/wall-thickness.ts)复用原墙组收口和真实弧带。接缝退化、净空消失、墙体穿插或外角撞物均拒绝提交。[斜接对边](../../../packages/architecture/src/wall/joins.ts)沿公共法线复核采样点之间的切点。弧带投影传入 10 nm 接点容差，三维拾取仍用默认 1 nm。旧文件若有此前漏检的零净空闭环，加载会拒绝
4. [领域测试](../../../packages/architecture/test/wall-thickness.test.ts)覆盖直弧、双弧、外角碰撞、平行与斜接对边。[宿主测试](../../../apps/web/test/editor.test.ts)核对连续调厚的节点引用、预览、单步历史和 v2 重开。[浏览器测试](../../../apps/web/e2e/editor.spec.ts)复用本地 3223，验证两侧视口的调厚圆点与精确输入

Node 22.21.1 下 core 与 architecture 构建、Web 和调厚测试类型检查、改动文件 Biome lint 通过。全量 Vitest 通过 37 个文件、543 项，Chrome 相关回归 11 项通过。GPT-6.2 Sol High 独立只读 CR 复核了 256 组斜接边界，50 nm 净空允许，5 nm、相切和轻微穿入均拒绝。另抽查 2,425 个可提交候选，预览与正式轮廓一致

### B7 连接弧墙推移（2026-12-28）

参考固定版 Pascal 的 [move-tool.tsx](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/move-tool.tsx) 和 E-005～E-007。GL 复用[推墙规划](../../../packages/architecture/src/wall/wall-move.ts)和[双视口手柄](../../../apps/web/src/lib/node-inspection.tsx)，从按下时的两端沿弦法向应用同一总位移。保持弦长、方向、弓高、厚度及原 ID，不补墙、不删段

1. 在 Split 画矩形，选一边输入弓高 0.5 m。拖动弧中点附近的箭头，分别内推和外推 0.5 m，两侧邻墙只移动公共端，远端不动。圆点调厚、端点拖角仍可单独使用
2. 将相邻一边改弯后再推。邻弧固定原弓高，随新弦重算接角。固定对边仅预览接缝，正式节点不变。Esc 取消，松手一次提交，撤销重做和 v2 重开后可继续改弓高
3. 支持等高、无挂载、无分支的双墙角和凸四边形。邻墙轴线或弦线须垂直于所选弧墙的弦。斜臂不开放推移，保留其他合法动作。越过远端、邻弧短弦、净空不足、墙带相穿或新增接点均拒绝。分支、共墙与分段留给 B8

[领域测试](../../../packages/architecture/test/wall-move.test.ts)覆盖正负弓高、旋转换向、单端、矩形与多弧闭环、弧身和伸缩邻墙撞物、空弦与回拖。[宿主测试](../../../apps/web/test/editor.test.ts)核对一次发布、身份、过期确认及重开续编。[浏览器测试](../../../apps/web/e2e/editor.spec.ts)复用 3223，检查 2D 和 3D 连续推移、取消与历史。先复现弓高面板把固定对边误列为第二个终点邻墙，再按操作区分邻墙列表

Node 22.21.1 下建筑包构建、Web 类型检查、改动文件 Biome lint 通过，Vitest 通过 37 个文件、548 项，Chrome 相关回归通过 13 项。GPT-6.2 Sol High 独立只读 CR 复核通过，4,288 个合法位移的预览和正式轮廓一致，14,730 个含第三墙的放行候选通过领域校验。单独严格检查 wall-move.test.ts 仍有 23 条既有诊断，与改动前错误码和对应源码一致

### B8 分支与局部段

| 小步 | 操作 | 必验结果 |
| --- | --- | --- |
| B8-1 · 已分段外墙 | 齐平时只弯 CE，外凸和内收时只弯 GH。先处理双墙角，再处理一端为 T 点的段 | AC 和未选段保持原中心线，所选段两端不动，所有受影响墙面按新切向收口。改弯本身不改变接点数量。拉直后按 A9-5 从外凸跨过 C 到内收，G 变为 T 点，再判定拖角和改弯资格 |
| B8-2 · 共墙与分支 | 齐平双矩形 CD 两端均为 T 点，向上、下改弯，复验调厚、平推和拉直。另选四格中端点含 X 的正式分段 | CD 只有一个 ID，两侧共用同一中心弧。保持弓高，沿 Z 平推 ±0.5 m，AC、CE、BD、DF 只移动共端，A、B、E、F 固定。分支按出射切向复核各扇区，不得互穿。拖动单个分支中心另判 |
| B8-3 · 短连接段 | 选 0.50 m 的 GC 或 CG，以 ±0.05 m 弓高尝试改弯，再调厚、拉直和回齐 | 保留短段独立 ID。±0.50 m 超过半弦长，精确输入必须拒绝。仍为弧墙或保留独立编辑时不得随主墙回齐被静默删除 |
| B8-4 · 弧身接入 | 将另一墙的端点接到弧中点及非中点，按真实弧长定位、排序并重算子弧弓高。反向存储重复测试 | 分割前后圆心、半径、总弧长和世界位置不变。按原方向首段保留 ID，记录其他区间去向。空弦不切段，近端短余段或切穿挂载时整组拒绝。重开后选一段改弯、调厚、拉直 |

**同圆子弧**　B8-4 刚切开的两段共享圆心、半径和切点，等厚时同侧偏移圆重合。按有向弧区间和公共切点连续收口，不从重合圆上任取交点，也不按普通多解直接拒绝。接入的第三面墙按出射切向划分扇区。单独改弯或改厚后，按最新曲线和厚度重新判定，不能继续假设同圆等厚

### B8-1 第一轮 · 外凸段 GH 两端为双墙角（2026-12-28）

按[双矩形基准](./S3%20多边形围合墙体联合验收（已完成）.md#双矩形验收基准)先处理外凸 GH。参考固定版 Pascal 的 [wall-mitering.ts](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L284) 和 E-002、E-005～E-007。GL 沿用端部切向配对与双视口草稿，由建筑包按真实偏移弧求交。复用已有错台关系和直墙纵边索引，保留短墙远端 T 点的分界顶点及邻墙 ID。确认只写 GH 的弓高

1. Split 下用 Rectangle 上下贴着画两个 4 × 3 m 矩形，选下方左外墙 CE，向左推 0.5 m。也可以直接让下方矩形的左边比上方多伸出 0.5 m
2. 选竖直外凸段 GH，从「弧度」菜单取点，Esc 取消。再从 3D 属性栏输入 0.2 和 −0.2 m。只改变 GH、GC 和 HF 三条轮廓。上方 AC、共墙 CD 和其余墙不动，仍有八个原墙 ID
3. 导出重开后将 GH 弓高设为 0。拉直前不自动收掉短墙，拉直后沿用 A9-5 向右推 1 m 跨过 C，保留 GH 身份，旧 GC 替换为 CG。G 变为 T 点，重新判断手柄。齐平 CE 和内收 GH 自身带 T 点的改弯留到第二轮

[领域回归](../../../packages/architecture/test/joined-wall-placement.test.ts)复核正反墙向、双向弓高、远端接缝和过大弓高拒绝。[宿主](../../../apps/web/test/editor.test.ts)核对一次提交、原始引用、v2 重开和跨点历史。[浏览器](../../../apps/web/e2e/editor.spec.ts)复验菜单取消、输入确认、原墙轮廓恢复和内收后的端点手柄

Node 22.21.1 下建筑包构建、Web 与本轮领域测试类型检查、改动文件 Biome lint 通过。全量 Vitest 通过 37 个文件、550 项，复用 3223 的 Chrome 相关回归通过 17 项。GPT-6.2 Sol High 独立只读 CR 复核 2,048 组墙向、角度与弓高组合，GC 反向后仍保留远端三个顶点和两臂的原邻居 ID

### B8-1 第二轮 · 一端为 T 点的外墙段（2026-12-28）

参考固定版 Pascal 的 [wall-mitering.ts](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L284) 与 E-002、E-005～E-007。GL 按[正式连接关系](../../../packages/architecture/src/wall/wall-junctions.ts)区分齐平 CE 和内收 GH。[接角计算](../../../packages/architecture/src/wall/joins.ts)让两条偏移弧分别与对应直臂求交，两面直墙在真实弧端盖中点分界。三个邻墙同步预览，确认仅写入所选段的弓高。远端按实际闭环与接缝校验，不要求无关远边始终垂直

1. 用 Rectangle 上下贴合画两个 4 × 3 m 矩形，选下方左墙 CE。在属性栏输入 0.2、−0.2、0 m。弯曲时 AC、CD 和底边只换接缝，C 点不动。拉直后仍为原七墙
2. 将 CE 向内推 0.5 m，或从外凸 0.5 m 拉直后向内跨点推 1 m。选 GH 重复改弯、撤销、重做和重开。G 是 T 点，不允许自由拖动；H 是普通双墙角，可单独复验。原直墙接缝不完整时拒绝开始改弯，例如内收 0.15 m、墙厚 0.20 m
3. 下方外墙改弯后选上方 AB，拖动调厚圆点或输入 0.30 m。确认只改 AB 厚度，弧段不变。补验 CG 厚 0.30 m、GD 厚 0.20 m 及移动普通角后的情况。其余动作按[截图对照](./S3%20扩展%20C%20墙体通用编辑与连接约束实施计划（正在进行）.md#双矩形对照与上方外墙的编辑资格)分别验收

[宿主测试](../../../apps/web/test/editor.test.ts)覆盖连续编辑、单次发布、原墙身份和 v2 重开。[Chrome 回归](../../../apps/web/e2e/editor.spec.ts)复用 3223，验证三种下方墙形、上方调厚和跨点后的手柄。Node 22.21.1 下建筑包构建、Web 和领域测试类型检查、改动文件 Biome lint 通过。Vitest 通过 37 个文件、553 项，Chrome 相关回归通过 18 项。GPT-6.2 Sol High 独立只读 CR 复核了 696 组上方调厚和拉直，以及 216 组普通角拖动后调厚，预览与正式提交一致

### B8-2 双 T 共墙和四格 X 接点（2026-12-28）

- 对照 Pascal 固定版本的 [wall-mitering.ts](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L284) 及 E-005～E-007，沿用端点切向与双视口共享草稿。GL 在 wall-junctions.ts 核对正式分段和两侧闭环，在 joins.ts 用真实偏移弧求交，X 点的同轴余段也在弧端盖中点分界。wall-edit.ts 补齐固定对墙，预览与文档重建共用净空判定
- wall-thickness.ts 复用共墙调厚，wall-move.ts 与 wall-shared-move.ts 复用 A7 整轴平推。双矩形只移动共墙和四臂共端，四格平推联动同轴余段，只有选中段带弓高。斜臂不放开平推，T/X 中心禁单独拖动。短连接段和弧身接入留给 B8-3、B8-4
- 用上下两个 4 × 3 m 矩形或四格的四条内段逐一验证。共墙调厚至 0.30 m，弓高 +0.50 → −0.50 m，厚度改为 0.24 m，法向推移 +0.50 → −1 → +0.50 m，拉直后再推。核对原 ID、远端、历史和 v2 重开。两侧各深 1 m、厚 0.20 m 时，弓高 ±0.80 m 恰好贴住对墙，必须拒绝
- Node 22.21.1 下建筑包构建、Web 类型检查、改动文件 Biome lint 通过。pnpm exec vitest run 通过 37 个文件、561 项，Chrome 复用 3223 通过 B6、B7、B8 和 A10 共墙相关 7 项。额外单独严格检查 wall-move.test.ts 的 23 条诊断与 HEAD 检查数量和错误码一致
- GPT-6.2 Sol High 独立只读 CR 发现并复验断环、异厚同端邻墙、斜臂推移与对墙相切四项修复。160 组旋转、端序、厚度和弓高组合及 60 组净空边界通过。另有两组旋转四格的原直墙 EF、FI 在改弯前后均判相交，两墙轮廓未变，留作直墙碰撞复查

### B8-3 外凸 GC 与内收 CG 短连接段（2026-12-29）

- 参考 Pascal 固定版本的[端点切向](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L284)与[弓高限位](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-curve.ts#L273-L296)。按 E-002、E-005～E-007 复用建筑领域校验、双视口草稿与单次提交。GL 保持精确输入越界拒绝，只有指针取点搜索可用边界
- [接点识别](../../../packages/architecture/src/wall/wall-junctions.ts)以普通角、T 点同轴续墙和两侧正式闭环识别短段，不依赖生成来源或固定长度。[收口](../../../packages/architecture/src/wall/joins.ts)在续墙方向按弧墙半厚求偏移弧近交点，异厚时在同一截面补出台阶。坐标重合时不重复插点。[调厚](../../../packages/architecture/src/wall/wall-thickness.ts)复用共墙组占用校验
- 带弧短段的 ID 只在接角轮廓上派生。[推墙](../../../packages/architecture/src/wall/wall-move.ts)拒绝带动该段，[属性栏](../../../apps/web/src/lib/node-inspection.tsx)提示对应 ID 和拉直要求。恢复直墙后沿用 A9-5 的厚度、饰面、扩展字段和引用保护。未增加持久字段，未开放弧身接入或分支中心自由拖动

**手动复验**

1. 上下贴合绘制两个 4 × 3 m 矩形，把下方左墙向外推 0.50 m 得到 GC，或从齐平向内推 0.50 m 得到 CG。另用 Rectangle 直接绘制同样的错台，确认共 8 面墙
2. 选中半米连接段，用「弧度」菜单取点、Esc 取消，再在属性栏输入 +0.05 m 和 −0.05 m。确认两端不动，只有原短段改变弓高，三面邻墙同步收口。精确输入 ±0.50 m 超过半弦长 0.25 m，必须拒绝
3. 将短段调厚至 0.30 m，共墙仍为 0.20 m，交界处台阶宽 0.05 m。导出并重新打开，选下方左墙检查回齐保护。弓高归零后仍有厚差时不能收段，厚度恢复并且没有其他独立修改后再回齐。确认恢复 7 面墙，撤销后原短段 ID 恢复

**验证记录**　Node 22.21.1 下建筑包构建、Web 和领域接角测试类型检查、改动文件 Biome lint 通过。Vitest 37 个文件共 567 项通过。Chrome 复用 3000 端口，B8、异厚四格与短墙保护 6 项通过。[宿主测试](../../../apps/web/test/editor.test.ts)覆盖重开、回齐、跨点和历史。[领域测试](../../../packages/architecture/test/joined-wall-placement.test.ts)覆盖反向、台阶宽度及 10 km 坐标处厚度尾差。GPT-6.2 Sol High 独立只读 CR 复验 4096 组远坐标、旋转、端序与厚度组合，未发现阻塞问题

### B8-4 第一轮 · 弧身切点与区间映射（2026-12-29）

- 对照 Pascal 固定版本 [wall-topology.ts](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-topology.ts#L346-L365) 和[非中点切分测试](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-topology.test.ts#L241-L274)，按 E-002、E-003 在建筑包规划子弧，原节点字段与文件版本不变
- [接点规划](../../../packages/architecture/src/wall/wall-junctions.ts)复用有限中心弧投影，切点按原方向的米制弧长排序。以 `sign × 2R × sin²(子弧角/4)` 重算弓高，避免极浅弧舍入成直墙。相邻段共用一个精确端点。空弦、端点、重复点、弧长不足 1 cm 的余段及带直属挂载的宿主整组拒绝。1 cm 沿用绘墙接入规则，手动切割仍为 5 cm
- [节点变更](../../../packages/architecture/src/wall/polygon-wall-network.ts)按原方向首段保留 ID 与扩展字段，后续段复用现有创建入口。变更结果的 `curveRanges` 按原墙 ID、起止弧长记录目标墙 ID，不写入节点。仅规划切点时不生成正式 ID
- [回归用例](../../../packages/architecture/test/polygon-wall-network.test.ts)用 4 m 弦、1 m 弓高同时接入中点和非中点，换向复验圆心、半径、总弧长、位置、切向和区间归属。运行 `pnpm exec vitest run packages/architecture/test/polygon-wall-network.test.ts -t B8-4` 可单独复验。Node 22.21.1 下建筑包构建、Web 和该测试文件类型检查、Biome lint 通过。全量 Vitest 37 个文件、570 项通过，GPT-6.2 Sol High 独立只读 CR 复验 768 组，未发现阻塞问题
- 另测 336 组旋转、正反向及 ±10 km 平移，采样位置最大误差约 5.46 × 10⁻¹² m，总弧长最大误差约 4.19 × 10⁻¹² m。浅弧由短弦反算圆心时误差可达 5.38 × 10⁻⁸ m，下一轮同圆判定需结合公共切点和切向。极浅弧若已舍入到空弦上，拒绝无法区分的切点

**后续验收**　下一轮验证同圆两子弧与接入直墙的三墙收口、真实占用和正式文档校验。通过后再接入双视口吸附、预览和单次提交，复验撤销、重开、单段改弯、调厚及拉直。本轮未开放画布弧身接入，不能将分段候选直接视为可提交的墙网

### B8-4 第二轮 · 同圆子弧与第三面直墙收口（2026-12-29）

- 对照 Pascal 固定版本 [wall-mitering.ts 的端部切向](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L232-L263)与[相邻扇区求交](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L377-L405)。按 E-002、E-003 在 [joins.ts](../../../packages/architecture/src/wall/joins.ts) 派生轮廓，沿用原文档字段、整组提交与加载校验
- 在同层精确端点匹配两段等厚子弧和一面直墙。三者等高，子弧朝圆心的法向一致、出射切向相反、相对半径误差在容差内，总圆心角不超过半圆。背面共用原弧偏移点，接入侧按真实偏移弧与直墙纵边求近交点，直墙端盖沿两个交点折至背面共点。三面墙保留原 ID，直臂远端接缝和共线续接记录也保留
- 范围限定在一个正式三墙接点。相切、纵边耗尽、跨越另一侧墙身、异高或子弧不连续时不提交。尚未开放多处连续接入、画布吸附或分段后的单独改弯。不得用未切开的整面弧墙加一面支墙替代正式分段
- [领域回归](../../../packages/architecture/test/joined-wall-placement.test.ts)以 4 m 弦、1 m 弓高验证中点与非中点、内外侧、斜接、反向存储、真实占用、整组撤销重做及 JSON 重开。运行 `pnpm exec vitest run packages/architecture/test/joined-wall-placement.test.ts -t B8-4` 可单独复验。Node 22.21.1 下建筑包构建、Web 和该测试文件类型检查、改动文件 Biome lint 通过。全量 Vitest 37 个文件、576 项通过
- GPT-6.2 Sol High 独立只读 CR 发现支墙远端直通记录丢失和锐角导致纵边倒向，均先复现再修复。复验双向合并 16 项、倒向拒绝 8 项、薄直臂斜接 4608 组及端缝拾取 4220 次通过
- 下一轮接入两侧视口的真实弧身投影、吸附、联动预览和单次提交。后续单段改弯、调厚或拉直须重新判断接型

### B8-4 第三轮 · 双视口 Wall 绘制接入（2026-12-29）

- 参考 Pascal 固定版本 [wall-topology.ts 的中心线投影](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-topology.ts#L161-L210)及[子弧弓高](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-topology.ts#L346-L365)。按 E-002、E-005～E-007，由建筑包提供真实中点、沿弧投影与变更规划，绘制会话只维护一份取点和候选，宿主读取最新工作层后一次提交
- [绘墙规划](../../../packages/architecture/src/wall/polygon-wall-network.ts)只允许 Wall 的一个端点接入本层等高、无挂载的独立弧墙。2D 按 SVG 墙带命中，3D 按真实表面拾取。[绘制光标](../../../packages/editor-web/src/tools/drawing/draw-tool-cursor.tsx)优先识别弧长中点，其他命中沿原墙方向按弧长取档。空弦不切，穿弧、近端短段、第二个弧身接点和实际碰撞均拒绝。Rectangle、Polygon 与拖端点继续使用原有目标
- 预览用临时身份构造两段子弧和支墙，复用正式三墙收口、弧带占用与接角校验。[双视口预览](../../../packages/architecture/src/wall/preview.tsx)显示支墙实际折线端盖，原弧在确认前保持不变。临时编号避让导入节点 ID，背角取两段同向法向之和，避免临时与正式 ID 排序改变接缝。确认后首段沿用原 ID，支墙和第二段使用新 ID

**手动复验**　新建一面 6 m 长的独立墙，弓高设为 1 m。激活 Wall，从 2D 弧身非中点起笔，向空处移动，观察两侧折线端盖，按 Esc 取消。再次绘制并确认，一次撤销恢复整弧。再从空处起笔，在 3D 的弧顶或偏离中点的墙面落笔。确认两侧显示一致，重做、导出重开后保留三面墙及精确公共端点

**验证记录**　Node 22.21.1 下建筑包构建、editor-web 与 Web 类型检查、改动文件 Biome lint 通过。Vitest 37 个文件共 580 项通过。Chrome 复用 3000 端口，8 项相关回归通过，另验 2D 起笔、3D 非中点落笔后的导出坐标。GPT-6.2 Sol High 只读 CR 发现原弧 ID 为 draft_0 时预览编号冲突，先复现再修复，复验 168 组临时 ID 与直墙接入及 1008 组弧身接入通过

### B8-4 第四轮 · 接入后的单段编辑（2026-12-29）

- 参考 Pascal 固定版本[接角切向与扇区](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L250-L398)和[调厚手势](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/floorplan-affordances.ts#L187-L208)。按 E-002、E-003、E-005～E-007 复用双视口会话与正式校验。GL 只提交本次编辑的子段，其他两墙仅更新轮廓
- [节点](../../../packages/architecture/src/wall/schema.ts)增加可选字段 `arcSectionEnd`，取值 start 或 end。没有标记的 v2 场景仍按同圆等厚识别。首次独立编辑子段时记录其分段端，拉直后才能区分该段和原支墙。再次切割时标记随原接点走。未改变文档版本
- [接点识别](../../../packages/architecture/src/wall/wall-junctions.ts)核对正式公共端与相邻 ID。[改弯](../../../packages/architecture/src/wall/wall-edit.ts)与[调厚](../../../packages/architecture/src/wall/wall-thickness.ts)按候选重建局部接缝。[接角](../../../packages/architecture/src/wall/joins.ts)根据当前切向、曲率和厚度判定，等厚共切时共用背角，等厚非共切时按真实偏移弧或直线求交，异厚时沿角平分线补局部台阶。保留单个分段接点限制，接角无解、净长不足或碰撞时拒绝
- 手测时用 Wall 从一面独立弧墙的非中点接入直墙。任选原弧一侧，输入弓高 0.20 m、厚度 0.30 m，再把弓高改为 0。导出并重新导入，选刚拉直的一段，输入厚度 0.237 m 和弓高 −0.05 m。确认接点不移动、邻墙字段不变，撤销与重做保留各段 ID。首段与尾段分别从同一基准复验
- [宿主回归](../../../apps/web/test/editor.test.ts)和[Chrome 验收](../../../apps/web/e2e/editor.spec.ts)覆盖连续编辑、旧文件、重开续编和历史。Node 22.21.1 下建筑包构建、editor-web 与 Web 类型检查及改动文件 Biome lint 通过，Vitest 37 个文件共 585 项通过，Chrome 复用 3000 端口通过 10 项。GPT-6.2 Sol High 只读 CR 发现异圆双弧及直弧共切误拒、两段拉直重切后标记错位，均先复现再修复，复验 32 组通过

**[B9 联合验收结果](./S3%20多边形围合墙体联合验收（已完成）.md#b9-验收结果)（2026-12-29）**　已执行 15 行矩阵和 8 条连续路径。修复外凸段拖斜改弯和弯后调厚，路径 2 全部 10 步及尖角接缝复验通过，588 项单测及 85 项 Chrome 回归通过。复杂接型及 A9-8 转扩展 C，[千段闭环调厚优化](./S3%20多边形围合墙体联合验收（已完成）.md#千段闭环调厚优化)已完成同机复测

### 文件与提交边界

- 在 [wall-curve.ts](../../../packages/architecture/src/wall/wall-curve.ts) 复用有向弦、弓高和真实弧带；[joins.ts](../../../packages/architecture/src/wall/joins.ts) 负责收口，[wall-junctions.ts](../../../packages/architecture/src/wall/wall-junctions.ts) 负责接点与切段。直墙中心线分段器不能把弧的空弦当成实体
- 在 [wall-edit.ts](../../../packages/architecture/src/wall/wall-edit.ts) 和 [wall-thickness.ts](../../../packages/architecture/src/wall/wall-thickness.ts) 按操作复核候选；[definition.ts](../../../packages/architecture/src/wall/definition.ts#L66) 按接型校验文档。字段 Schema 只约束单墙，不在里面遍历墙网。正式写入和导入复用完整文档校验
- [宿主](../../../apps/web/src/lib/editor-operations.ts)在松手或输入确认时复核快照、楼层和最终落点。每轮记下成功与失败样例、测试命令和独立只读 CR。门窗挂载和房间附属结构在 M5、M6 另验
