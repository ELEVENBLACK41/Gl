<!-- 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye -->

# S3 扩展 A 连接直墙推墙与联动实施计划

**状态　A8、A9 已实现 · 下一轮 [A9-1 外围墙推移](#外围墙与局部墙段)**　[返回 S3 主计划](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#4-分轮交付) · [近期执行顺序](../../README.md#近期执行顺序) · [文件架构约定](../../文件架构约定.md)

**下一轮只做 A9-1**　按[双矩形验收基准](./S3%20多边形围合墙体联合验收（待实施）.md#双矩形验收基准)选上方外墙 AB，双向推 0.5 m。两侧短墙伸缩，中间共墙和下方矩形的中心线固定。已有的角点拖动与这次的整墙推移分开验收

| 交付节点 | 步骤 | 到此可以验证 |
| --- | --- | --- |
| 两墙联动 | A1 | 给定正式快照和有符号距离，得到两面原墙的候选或拒绝原因 |
| 真实接角与占用 | A2 | 接角、墙身及受影响邻墙全部通过检查，冲突时可辨认阻塞来源 |
| 可操作的 L 接 | A3 | 双视口共享一次预览、取消和提交，历史与文件重开保留身份 |
| 扩展墙网 | A4～A7 | 两端联动、斜接、多分支和共用段 |
| 闭环与墙角编辑 | A8、A9 | 多边形推边、相邻闭环整边共墙和双墙公共角已实现，见[实施记录](#闭环与公共角实施记录) |
| 外围墙与局部墙段 | A9-1～A9-5 | 依次处理远端分支、已有错台、原子增删改、齐平处分段推移、回齐和跨点 |
| 主动编辑与调厚 | A9-6～A9-8、[A10-1～A10-7](#连接直墙调厚) | A9-5 后评估手动拆分、合并与分支拖点。A10-1～A10-6 验证对称调厚、连续编辑和数值输入，A10-7 记录参考面取舍，再进入[扩展 B](./S3%20扩展%20B%20连接弧墙编辑实施计划（待实施）.md) |

## 调研与取舍

对照 [ADR 0003](../../decisions/0003-campus-editor-architecture.md) 固定的 Pascal `16b7d23`，遵循 [E-002、E-005 至 E-007、E-017](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants)。GL 由建筑领域计算变更，编辑会话持有草稿，宿主确认后统一发布。中心线端点仍归原墙，不新增持久化接点、文件版本或依赖

| 依据 | 借鉴的行为 | GL 的处理 |
| --- | --- | --- |
| [整段和局部推墙](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-handle-drag.ts#L293-L359) | 沿所选墙面法向移动，局部墙段另行分割 | A9-1～A9-5 只推已存在的完整墙节点；房间边界只覆盖长墙一部分时，S5 再按区间切分并推移 |
| [墙端联动](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-move.ts#L114-L323)与[整组变更](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/commands/structure/set-wall-geometry.ts#L51-L84) | 依据旧端点识别邻墙，组合更新、桥接和消失墙段 | A1～A9 保持原连接关系。A9-4、A9-5 仅在明确的局部推移中补段、收段；主动断接另议 |
| [接角求交](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L298-L411) | 依据出射方向与侧边线求交，限制异常尖角 | 沿用 GL [接角轮廓](../../../packages/architecture/src/wall/joins.ts)，由中心线判断关系，独立检查占用 |
| [Revit 移动约束与断接](https://help.autodesk.com/cloudhelp/2027/ENU/RevitLT-Model/files/GUID-399D3557-93A0-42B7-AF77-E28931823335.htm)与 [Archicad 墙体连接](https://help.graphisoft.com/AC/30/INT/Topics/040_ElementsVB/040_ElementsVB-272.html) | 解除连接有明确的操作意图，参考线相交参与墙体连接判断 | 默认维持原连接。实体接触、屏幕吸附和正式公共端点分开处理 |

## 分轮实施与验收

每轮只实现一步。开工前查相邻实现与包入口，完成后记录命令、结果、限制和独立只读 CR。后续文件按实际复用需求确定

| 步骤 | 实施范围 | 独立验收 |
| --- | --- | --- |
| A1 · 等高直墙 L 接 | 按下时锁定互为唯一邻墙的两端，按主墙 A 面法向总位移计算两墙候选 | 起终点互换、整体旋转、异厚、正反移动及回原位。拒绝挂载、退化、翻转和歧义连接 |
| A2 · 接角与整组校验 | 用两面候选替换旧墙参与局部求交，复用 [绘墙占用检查](../../../packages/architecture/src/wall/polygon-wall-network.ts) 和 [通用碰撞算法](../../../packages/core/src/spatial/collision)。检查新增接点、端盖、外角和同层其他构件 | 主墙无冲突但邻墙伸长撞 Block、仅外角穿透、碰到第三墙形成新接点均拦截。贴面、异层及高度分离按既有规则处理 |
| A3 · 双视口与提交 | [手柄会话](../../../packages/editor-web/src/tools/placement/face-resize.ts)共享草稿，两侧替换两墙显示，保留主墙选择。由[宿主](../../../apps/web/src/lib/editor-operations.ts)复核来源快照、楼层及最终距离，调用[批量提交](../../../packages/core/src/store/scene-store.ts) | 拖动零发布，取消、回原位、切层、过期操作均零写入。一次提交、撤销和重做，v2 导出重开可继续编辑 |
| A4 · 两端连接（已完成） | 分别规划两端邻墙，按 ID 合并影响范围 | U 形、矩形推边，两邻墙远端固定，任一端受阻则整组失败 |
| A5 · 斜接（已完成） | 主墙沿法向推移，连接端与原邻墙轴线求交，主墙长度随交点变化 | 验证锐角、钝角、近乎平行及多解，检查内外角与净长 |
| A6 · T/X 接（已完成） | 保留正式分段与墙身临时切点的区别，同轴段联动，另一轴固定远端 | 交换存储顺序结果一致，拒绝歧义分支和短余段，核对拆分前后的 ID 与区间 |
| A7 · 共墙（已完成） | 相邻矩形与四格沿公共轴整组联动，保留绘制时的分段和原 ID | 共用段无重复、裂缝和错误拾取，整组历史与文件往返通过后进入 A8。Room 身份留到 M5 |
| A8 · 闭环推边（已实现） | A8-1 凸多边形、A8-2 凹口、A8-3 相邻闭环整边共墙 | 保持各段 ID，阻止凹口闭死和自交，矩形对角线被转角锁定时说明原因 |
| A9 · 双墙公共端点（已实现） | 2D 抓点和 3D 墙底六边形移动同一角，远端固定 | 两面墙共用落点，关联墙带同步收口，T/X 中心仍禁用 |
| A9-1～A9-5 · 优先实施 | [外围墙与局部墙段](#外围墙与局部墙段)逐步开放选中段推移 | 对照两组截图，逐次检查固定范围、短墙去向、ID 和历史 |
| A9-6～A9-8 · 待排期 | [手动拆分、合并与分支拖点](#手动编辑与后续交接) | 各自独立验收，未开放时说明限制 |
| A10 · [连接直墙调厚](#连接直墙调厚)（待实施） | L/U 接、闭环、分支、共墙和短连接段分别验收，再测异厚联动和精确输入 | 每次只改目标墙厚，重算受影响的接缝、净长和占用。固定单侧在 A10-7 评估 |

## 闭环与墙角编辑

- **A8**　复用 A4～A7 的局部墙网规划，不按边数分派算法。先验三角形与斜四边形，再验五边形、六边形、八边形和凹形，最后验相邻闭环。移动后三角形的两邻墙可以共享同一远端，须区分正常汇合和折返。凹口闭合、非邻边穿越和自交都不能写入
- **A9**　对照 [Pascal 端点拖动](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/floorplan-affordances.ts#L222-L355)，本轮覆盖 L 接及闭环双墙公共角，T/X 中心留给 A9-8。按下时固定接点及受影响墙 ID，拖动时所有共享端使用同一坐标，远端固定。复用 [3D 墙底六边形手柄](../../../packages/viewer-web/src/canvas/axis-handle-overlay.tsx)，不得把移动公共角解释为断开一面墙。矩形拖角可能产生斜边，按 A5 复核
- **A10**　保持现有调厚圆点和墙面箭头的分工。厚度从 0.20 m 改为 0.30 m，两侧各外扩 0.05 m。邻墙的中心线和厚度不变，接角和墙面净长随之更新。各类墙的验收顺序见[连接直墙调厚](#连接直墙调厚)
- 每步独立记录双侧拖动、拒绝原因、撤销重做和文件重开。A10 通过后进入[连接弧墙](./S3%20扩展%20B%20连接弧墙编辑实施计划（待实施）.md)，再按[联合验收](./S3%20多边形围合墙体联合验收（待实施）.md)交接 M5

## 外围墙与局部墙段

**先确定选中了什么**　[双矩形基准](./S3%20多边形围合墙体联合验收（待实施）.md#双矩形验收基准)中，推上边 AB 只需两端伸缩；推左下段 CE 时，上段 AC 必须留在原位，错开的端点之间需要一段短墙。拖动 A 或 B 改变的是一个公共角。三种操作各有入口，不能用拖角代替平推

| 选中范围 | 变更规则 |
| --- | --- |
| 整条公共轴 | A6、A7 既有行为继续保留，同轴余段一起移动，不因支持单段而改变既有操作 |
| 一面正式外墙 | A9-1、A9-2 按原 ID 推整面墙，允许远端接入分支，保持分段数量 |
| 同轴外墙中的一段 | A9-4、A9-5 只移动选定 ID，保留上段，按需要补接或收掉短墙。与整轴操作同时可用时须明确选择范围，预览标明会动的墙，不靠拖动距离猜意图 |
| 一面长墙中的任意区间 | 用户可在 A9-6 主动切出独立段；房间选中后由 S5 解析边界区间。只有一个长墙 ID 或临时交点时，A9-1～A9-5 不自动把它当作多面墙 |

### 优先实施顺序

每轮只实现一行。按下时锁定范围、接点和原 ID。按[验收矩阵](./S3%20多边形围合墙体联合验收（待实施）.md#双矩形验收基准)从独立场景开始，两个方向分别验证，失败路径与成功路径一起保留

| 步骤 | 变更范围 | 通过条件 |
| --- | --- | --- |
| **A9-1 · 远端带分支的外围墙** | 从两个上下相邻矩形开始。推 AB，沿 AC、BD 原轴求交。C、D 为固定 T 接点，远端有分支不再直接否决本次推移 | 只替换 AB、AC、BD，7 面墙仍为 7 面。对照下边 EF 反向复验。碰到 CD、压没净空、外角或侧墙撞 Block 均拒绝。保留 A9 的公共角手柄 |
| A9-2 · 已有错台 | 从下方已向左凸出 0.5 m 的 8 墙文件开始。选 GH，伸缩 GC 和 HF，复用已有短段 | 外推 0.5 m、内收 0.25 m 分别得到 1 m、0.25 m 的 GC。不得重复补墙。本步推到齐平或越过 C 仍拒绝 |
| A9-3 · 单次提交新增、替换与删除 | 扩展 [core 批量入口](../../../packages/core/src/store/scene-store.ts#L130)，支持可选删除 ID，兼容原有两参数调用。独立验证数据层，暂不开放新手柄 | 同一候选中增删改、更新根索引并校验整个文档。重复或互斥 ID、目标不存在、孤儿或非法引用均零写入。一次发布，一步撤销与重做恢复 ID 和引用。H4 删除命令仍在 M6 后 |
| A9-4 · 齐平处只推下段 | 选择 CE，AC 不动。向外时保留 CD，向内时缩短 CD。两种方向都伸缩底边、只补一段连接墙 | 7 → 8 面。双视口预览新墙及接角，松手才分配正式 ID。取消、回到按下位置或出现冲突均不留短墙。暂不处理跨越已有短段 |
| A9-5 · 回齐与跨点 | 由已错开的外墙推回 C 或继续越过 C。按最终位置求结果，同一次手势可收掉旧短墙并在另一侧补段 | 回齐 8 → 7，跨点 8 → 8。越过 C 不等于提交一次，反复跨点后松手也只有一步历史。按原 ID 保留被推墙，删除仅限确认可吸收的连接段 |

**齐平与短段**　先按当前吸附设置确定落点，优先验证与同排平行外墙对齐。几何重合沿用墙网精度，屏幕吸附半径不决定是否删墙。已对齐时计算收段结果，尚未对齐且短于 GL 现有 1 cm 分段下限、接角截短或净空消失时拒绝。不能把任意短墙当成可删除的连接墙。收段前须核对两个接点、分支、挂载和引用，无法唯一判断或会丢失独立属性时保留原文档并说明原因

**身份与属性**　保留未消失墙的 ID、方向、厚高和扩展字段。新连接段按续接的边界取厚高及两侧属性，不复制挂载或子节点。先用等厚、等高、无挂载直墙验收，来源不唯一、异厚过渡或两侧饰面冲突先拒绝。重开后须能从正式数据重新判定资格，不依赖拖动过程留下的临时标记

**短墙编辑后的保护**　补出的 GC 或 CG 和手画墙一样按 ID 选取，重新判定可用动作。回齐、跨点和合并前，先检查会消失的段。若该段已单独调厚、改弯、改材质、增加挂载或分支，且没有已验证的无损处理方案，预览指出受影响的段和原因，松手整组零写入。不得自动拉直、覆盖属性或删除后再补一段默认墙。导出重开后执行相同检查，见[短段保护用例](./S3%20多边形围合墙体联合验收（待实施）.md#连续操作联合验收)

### 实现边界与复用

对照 Pascal [E-001、E-003、E-005～E-007、E-017](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants)。借鉴按端点规划变更、同一手势共享预览和一次提交。GL 继续使用现有节点、接角求交与碰撞规则，逐步复用以下入口，按轮次核对实际文件范围

| 归属 | 复用与约束 |
| --- | --- |
| 建筑领域 | [接点查询](../../../packages/architecture/src/wall/wall-junctions.ts)、[推墙](../../../packages/architecture/src/wall/wall-move.ts)、[分支](../../../packages/architecture/src/wall/wall-branch-move.ts)、[共墙](../../../packages/architecture/src/wall/wall-shared-move.ts)按端点关系决定固定、平移、伸缩、补段和收段，按原 ID 合并两端结果。复用[接角轮廓](../../../packages/architecture/src/wall/joins.ts)和同层占用，重查组内、组外、非邻边及被动改变的收口。避免按户型新增一套求解器 |
| 会话与视口 | [侧面手柄会话](../../../packages/editor-web/src/tools/placement/face-resize.ts)保留原快照与法向总位移。[显示贡献](../../../apps/web/src/lib/node-inspection.tsx)让两侧读取同一草稿。新段用稳定临时标识预览，消失段仅在预览隐藏，取消完整复原。只重算和订阅受影响的轮廓，遇到分支或共线三角形须覆盖远端接缝 |
| 宿主与 core | [松手入口](../../../apps/web/src/lib/editor-operations.ts#L443)复核快照、工作层、最终位置与领域约束，将新增、替换、删除一次交给 Store。core 只做通用变更、[完整校验](../../../packages/core/src/validation/scene-document.ts)与历史发布，不解释墙段用途，不隐式级联删除 |
| 长期回归 | [几何](../../../packages/architecture/test/wall-move.test.ts)、[宿主](../../../apps/web/test/editor.test.ts)、[浏览器](../../../apps/web/e2e/editor.spec.ts)分别验证候选、发布次数及双侧操作。记录同层墙数、受影响墙数、准备与单帧校验耗时，区分普通链和带分支墙网，避免逐帧全层重建或分配正式 ID |

## 手动编辑与后续交接

A9-5 完成后再决定下列三项中哪些先于 A10。默认不把它们全部列为进入 M5 的前置，延期项在联合验收记录原因和去向

| 步骤 | 行为与验收 |
| --- | --- |
| A9-6 · 手动切割 | 墙操作栏提供剪刀，指定一处或多处切点。复用[绘墙分段](../../../packages/architecture/src/wall/polygon-wall-network.ts)，明确哪段保留原 ID，验证反向存储、端点附近的短段和重复切点。先拆分，再独立验收中段推移时两端各补一段的场景 |
| A9-7 · 合并连续墙段 | 明确选择同层共线、连续、属性兼容的段，指定保留 ID 和方向。校验中间分支及两侧属性，不能丢失挂载或引用。合并可撤销，不能仅因两段共线就自动合并 |
| A9-8 · T/X 公共点编辑 | 先确定贯通轴、允许滑动的方向及参加联动的入射端，再区分沿轴滑动与整点移动。远端固定，所有合法入射端须共用落点，歧义或需要主动断接时禁用。保留 A6 推轴与 A9 双墙拖角 |

在同一 T 点分别验证沿贯通墙滑动、允许转折的自由拖动；在 X 点分别验证保持任一贯通轴和自由移动。每种模式先明确哪些方向可变，未定义的模式保持禁用。反转存储方向或从另一面墙选中同一点，落点和所有联动端应一致。Alt 只关闭吸附，主动断接单独评估

## 连接直墙调厚

**状态　待实施**　A9-1～A9-5 之后按下表分轮推进。A9-8 尚未开放分支中心拖动时，仍可独立验证 T/X 墙段调厚。直弧混合接缝在 [B6](./S3%20扩展%20B%20连接弧墙编辑实施计划（待实施）.md#分轮实施与验收)复验

### 调厚范围与依据

- [Pascal 平面圆点](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/floorplan-affordances.ts#L187-L218)与[三维圆盘](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/components/editor/wall-move-side-handles.tsx#L354-L440)按所抓面的外移量计算厚度。[属性面板](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/panel.tsx#L375-L435)分别提供厚度、定位基准和弓高。GL 复用[墙厚候选](../../../packages/architecture/src/wall/wall-thickness.ts)的对称计算，数值输入直接指定目标厚度，均走同一接角与占用复核
- [RoomSketcher](https://help.roomsketcher.com/hc/en-us/articles/41500375954333-Create-Curved-Walls-Add-Rooms-and-more)可逐墙输入厚度，[magicplan](https://help.magicplan.app/change-exterior-and-interior-wall-thickness)按楼层区分内外墙厚度。GL 以选中的正式墙段为单位。同轴推移的范围不能直接套到调厚，选 CE 不改变 AC，选 CD 只更新一面共墙
- [Revit 定位线](https://help.autodesk.com/cloudhelp/2026/ENU/RevitLT-GetStarted/files/GUID-8608922A-15DF-457F-A26A-55DAC2B357E0.htm)与 [Pascal 参考面测试](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/justification.test.ts#L155-L180)都区分参考线与墙体两面。GL 先锁定中心线。墙的 A/B 面随存储方向定义，房间内外侧待 M5 确认边界归属，两个房间共享的墙不能默认指定唯一室内侧

### A10 分轮实施与验收

| 步骤 | 本轮行为 | 最小验收与拒绝条件 |
| --- | --- | --- |
| A10-1 · L 接和 U 形 | 从一端相接到两端相接，复用 2D、3D 调厚圆点，固定两端及邻墙远端 | 选 4 m 墙，从任一侧外拉 0.05 m 均得到 0.30 m。主墙长度、位置和高度不动，邻墙只重算收口。内收至非正厚度拒绝 |
| A10-2 · 闭环 | 逐边覆盖三角形、矩形、斜四边形、凸多边形和 L/U 形凹口 | 比对两面净长、斜角及闭环内外轮廓。厚度增加到非邻边贴合、凹口封死或角点翻转时拒绝。减薄后应能再编辑 |
| A10-3 · T/X 分支 | 分别选贯通段和支墙，区分已拆成多个 ID 与墙身临时交点 | 只改选中 ID，贯通段背面、异厚过渡和每个扇区无缝且不重叠。临时交点不能冒充可单改的墙段。无法唯一收口时给出原因 |
| A10-4 · 共墙和局部墙段 | 用[双矩形基准](./S3%20多边形围合墙体联合验收（待实施）.md#双矩形验收基准)逐一选 AB、CE、CD、GH、GC 或 CG，再复验局部共墙与四格 | CD 从 0.20 m 调至 0.30 m，两侧净空各减少 0.05 m，无重复墙。CE 加厚后 AC 保持原厚。0.5 m 短段须有合法调厚样例，并验证过厚拒绝与回齐保护 |
| A10-5 · 异厚与连续编辑 | 组合 0.15、0.20、0.30 m 墙厚，交换存储方向、整体旋转，执行调厚 → 推墙 → 拖角 → 再调厚 | 主墙可用但邻墙外角撞 Block、远端收口改变后侵入其他墙均阻断。回拖恢复，增减厚度不丢失扩展字段，逐步撤销重做、重开后可继续编辑 |
| A10-6 · 精确输入 | 复用现有属性栏与数值提交交互，适用于独立墙和已开放的连接直墙，弧墙在 B6 接入 | 输入 0.237 m 不套网格，Enter 确认，Esc 或失焦取消。空值、非有限值、非正值和碰撞不提交。同一结果与手柄共用检查，等值确认不写历史 |
| A10-7 · 固定参考面评估 | 对比中心线固定、A 面固定、B 面固定，记录接点、方向反转、旧文件和补段属性继承的影响 | 以 0.20 → 0.30 m 为例，固定一面时该面位移为零，另一面外移 0.10 m。交付取舍和未决项，不提前新增持久字段或开放单侧操作 |

**实施分工**　[编辑资格](../../../packages/architecture/src/wall/wall-edit.ts#L34)目前先判断独立性。A10 起按[各动作的编辑资格](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#各动作的编辑资格)逐项接入。建筑领域对变化后的整组墙带做接角和占用检查，不能拿新接缝与旧接缝相撞。宿主只提交实际字段变化，固定邻墙只刷新轮廓。几何、宿主、双视口按[联合验收](./S3%20多边形围合墙体联合验收（待实施）.md#连续操作联合验收)分别留回归

## 调研结论与排期

- **切割、合并与局部推拉**　Pascal 有独立的[切割与合并操作](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/actions.tsx#L34-L87)。[magicplan](https://help.magicplan.app/add-corners)支持加角后拖动墙段，[Planner 5D](https://support.planner5d.com/en/articles/16902328-how-to-add-corners-to-a-room)支持增加角点后移动角点。GL 区分切点、拖角和推段，手动切割不依赖先画辅助墙
- **对齐与尺寸**　参考 Pascal [将墙线吸附到目标格线](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-handle-drag.ts#L223-L239)及[房间净距](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-push-dimensions.ts#L127-L163)。A9-4、A9-5 验证平行墙回齐；M5/S5 再显示同一房间内相向墙面间的净距，双侧分列、去重，斜向按墙面法线量测。参考 [Chief Architect](https://www.chiefarchitect.com/support/article/KB-01116/moving-walls-using-dimensions.html)，将输入目标净宽列为后续精确编辑项，与墙长、A/B 面净长及本次移动距离分开
- **断接与批量调整**　[Revit 的共同移动](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-CEA83060-30DE-459C-9816-EF3B8271615E.htm)与[解除连接](https://help.autodesk.com/cloudhelp/2027/ENU/RevitLT-Model/files/GUID-399D3557-93A0-42B7-AF77-E28931823335.htm)说明需要明确联动范围。Pascal [Alt 解除端点连接](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/floorplan-affordances.ts#L281-L304)与 GL 现有 Alt 关闭吸附冲突，GL 保留原快捷键。主动断接、重新连接与 [Archicad 框选拉伸](https://help.graphisoft.com/START/27/INT/_AC27_Help/030_Interaction/030_Interaction-82.htm)列入后续多选评估，本轮不开放
- **Room 与门窗**　[选墙和选房间](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-handle-drag.ts#L186-L220)决定推移范围。S5 复验 [10 m 长墙只推其中 6 m](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/wall-push.test.ts#L262-L327)，剩余 4 m 不动；M6 加入位于原墙 8.5 m 处的门，验证拆分后宿主映射和世界位置。切穿门窗或消去带挂载的墙须整体拒绝，参见 [Pascal 宿主保护](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/commands/structure/set-wall-geometry.ts#L51-L84)

## A1 几何基准与文件范围

楼层局部 XZ 以米计。主墙 (0,0) → (4,0)，邻墙 (4,0) → (4,3)，等高 3 m，初始均厚 0.20 m。两墙端点必须与正式接角使用同一坐标，只有距离接近或墙身相交时不能推断为公共端点

| 总位移 | 主墙新终点 | 邻墙长度 | 预期 |
| --- | --- | --- | --- |
| +0.50 m | (4,0.5) | 2.50 m | 向远端缩短，内角 (3.9,0.6)，外角 (4.1,0.4) |
| −0.50 m | (4,−0.5) | 3.50 m | 远离固定端，邻墙延长 |
| +2.80 m | (4,2.8) | 0.20 m | 恰能保留正常内角 |
| +2.91 m | — | 余 0.09 m | 内角会被截短，拒绝 |
| +3.00 / +3.10 m | — | 归零或反向 | 拒绝，不能靠绝对长度判断 |

[直角收口](../../../packages/architecture/src/wall/joins.ts#L31-L51)的内收量为对侧半厚与自身半长的较小值。因此主墙长度至少为邻墙厚度，移动后邻墙有向余长至少为主墙厚度。此门槛只针对本轮完整直角，不修改通用墙段最短长度。位移始终从原快照计算，反转主墙存储方向时同步反转距离符号

| 文件 | 职责与复用 |
| --- | --- |
| [wall-junctions.ts](../../../packages/architecture/src/wall/wall-junctions.ts) | 复用同层有限中心线与挂载查询，核对两墙是否仅共享一个端点 |
| [wall-move.ts](../../../packages/architecture/src/wall/wall-move.ts) | 准备阶段读取正式楼层上下文，复用有向中心线和法向。逐帧只计算两个原 ID 的候选，保留其余字段 |
| [wall-move.test.ts](../../../packages/architecture/test/wall-move.test.ts) | 固定数值、端点顺序与退化回归，借用现有接角算法核对预期 |

A1 的几何候选经 A2 校验，A3 通过公开入口接入法向箭头和正式提交。自由移动、调厚、单端点编辑和弯曲仍限独立墙

## A1 验收记录 · 2026-12-23

- [准备入口](../../../packages/architecture/src/wall/wall-move.ts)接收墙 ID、正式快照与注册表。准备成功返回 `ready`，后续 `plan(distance)` 只读两墙，返回 `unchanged`、`invalid` 或 `candidate`。候选中的 `replacements` 顺序为主墙、邻墙，二者共用新接点，保留邻墙远端与原有扩展字段
- [回归用例](../../../packages/architecture/test/wall-move.test.ts)覆盖两墙换向与顺序互换的 8 种组合、异层、异厚、旋转、伸缩、临界长度、退化和不支持的连接。仅核对两面候选的已知直角坐标，未将其他构件的碰撞判定计入 A1
- 临时测量以 3 m 邻墙、0.20 m 墙厚和 +2.80 m 推移为基准。主墙长 4 m 时把接点放在 (0,0)、(15,15)、(100,100)、(1000,1000)，另测原点处长 0.20 m 的主墙。每组从 0° 到 359° 逐度旋转。最初原点组有 6 个方向误拒，按对侧墙厚比例和接点精度共同限制舍入误差后 1800 组均返回候选
- 推动前后分别检查垂直关系，邻墙余长必须大于接点容差。主墙 (0,0) → (3,4) 在极大位移下的端点重合、邻墙缩短放大角度误差、极薄墙两端误判为同一接点、大坐标吞掉微小位移均已纳入回归
- 复验命令为 `pnpm exec vitest run packages/architecture/test/wall-move.test.ts`（8 项）、`pnpm test`（36 个文件、381 项）、`pnpm --filter @gl/architecture build`、`pnpm --filter @gl/architecture typecheck`、`pnpm lint:editor`，均通过。测试文件另经 TypeScript 严格检查
- GPT-6.2 Sol High 独立只读 CR 指出的候选退化、角度误差放大、实际零位移和极薄墙长度容差均已补测修正。最后一例为 X 约 10¹² m、墙厚 2×10⁻⁸ m，Z 方向余长 1.2×10⁻⁸ m，必须拒绝
- **交接 A2**　先用仅邻墙伸长撞到 Block 和仅新外角穿透两个场景验证。两面旧墙必须同时退出候选比较，再复核真实接角、原有邻接关系及其他占用。A1 的 `candidate` 不能直接提交

## A2 验收记录 · 2026-12-23

参考 Pascal [整组墙体变更](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/commands/structure/set-wall-geometry.ts#L51-L84)、[接角计算](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L491-L501) 和 E-006、E-007。GL 在 A1 限定的孤立 L 接内只重算两面墙，第三墙形成新接点时拒绝，无需改动第三墙的正式轮廓

| 实现 | 行为与复用 |
| --- | --- |
| [楼层占用查询](../../../packages/core/src/placement/check-floor-placement.ts)与 [core 入口](../../../packages/core/src/index.ts) | `getFloorPlacementObstacles` 复用单件摆放的楼层索引、注册表和正式轮廓，按 ID 集合同时排除两面旧墙，准备时收集一次。未声明父级即占用楼层时按实际占用层判断 |
| [连接墙移动](../../../packages/architecture/src/wall/wall-move.ts) | `validate(distance)` 从原快照计算总位移，两墙共同生成接角，先核对两个简单环，再分墙检查第三墙接点与实际占用。弧墙端盖与弧带沿用文档独立性规则，普通构件按真实高度检查 |
| [绘墙检查](../../../packages/architecture/src/wall/polygon-wall-network.ts) | 包内复用 `containedInSource`。仅对被动邻墙与普通非弧带构件，能确认交集仍在原墙占地内时放行历史穿透。主墙、新增接点及扩大的穿透仍拦截 |

### 回归与测量

- [墙体验证](../../../packages/architecture/test/wall-move.test.ts)以 A1 基准向下推 1 m。底面中心 (4,−0.5) 的小方块仅阻挡伸长的邻墙，(4.04,−1.075) 处边长 0.02 m 的方块避开两个平端，仅阻挡主墙外角。另验证固定墙的正式外角、第三墙接点、端盖、空弦、极低弧墙、贴面、异层、墙顶和回拖
- [通用占用回归](../../../packages/core/test/floor-occupancy.test.ts)验证同时排除两原件、实际占用层和单件查询隔离。正式 Store 临时复验冲突后回拖，快照引用不变，发布次数为零
- 固定原点偏移 (13,17)，两墙分别厚 0.20 和 0.35 m，逐度旋转 360 次，每次检查 −0.75、+0.75 和 +2.80 m，1080 组均通过。另在同层放置 1000 面远处直墙，Node 预热 50 次后测 200 次，单次校验中位约 0.23 ms，P95 约 0.72 ms。不含准备、渲染与正式提交
- GPT-6.2 Sol High 独立只读 CR 发现冲突预览可能带有未检查的退化邻墙，以及被动邻墙未扩大的历史重叠误拦。两项先复现再修复，复核未发现阻断
- **接触容差边界**　两面墙仍按各自占用体使用 1 微米接触容差。方块底面中心 (4.02,−1.02) 正压在斜缝时，边长 1.2 微米的方块对每面墙的穿透都不足容差，边长 2 微米时拦截。移动墙组与反向摆放方块结论一致。若改为合并外环判定，须同步复查反向摆放
- `pnpm test` 通过 36 个文件、391 项用例，`pnpm lint:editor`、`pnpm --filter @gl/architecture... build`、core 和 architecture 类型检查及两份测试的严格类型检查均通过

### 交接 A3

两侧共享一次 `prepareWallCornerMove` 的 `validate(distance)`。只有 `clear` 可在确认时复核后提交。`clear` 和 `conflict` 都带两面墙的 `replacements` 与 `footprints`，冲突额外提供受阻墙 `wallId`、障碍 `nodeId`、原因及近似标记。`invalid` 无可用轮廓，`unchanged` 不记历史。松手时检查最新快照和工作层，通过后按原 ID 整组发布一次

## A3 验收记录 · 2026-12-23

参考 Pascal [推墙时按 ID 覆盖受影响节点](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-handle-drag.ts#L366-L433)与 E-005～E-007。GL 保留原有手柄捕获和逐帧合并，联动墙从同一帧读取几何，正式快照只在合法松手时更新

| 范围 | 实现与复用 |
| --- | --- |
| [建筑包入口](../../../packages/architecture/src/index.ts)和[推墙准备](../../../packages/architecture/src/wall/wall-move.ts) | 暴露准备入口及原邻墙，首次有效推移才收集占用，后续按同一快照复用 |
| [墙体属性与手势](../../../apps/web/src/lib/node-inspection.tsx)、[侧面手柄](../../../packages/editor-web/src/tools/placement/face-resize-handles.tsx)和[轴向投影](../../../packages/viewer-web/src/canvas/axis-handle-overlay.tsx) | 合格 L 接只提供箭头，3D 不为不存在的调厚圆盘让位。侧栏显示邻墙中心线长度，受阻时指出主墙或邻墙 |
| [预览订阅](../../../packages/viewer-web/src/renderers/mesh-preview.tsx)、[平面](../../../packages/viewer-web/src/renderers/2D-renderer.tsx)和[三维](../../../packages/viewer-web/src/renderers/3D-renderer.tsx) | 按原 ID 替换两墙的本体和接角轮廓，其他构件保持正式输入。只选中主墙，取消后恢复原节点引用 |
| [宿主提交](../../../apps/web/src/lib/editor-operations.ts) | 复核来源快照、工作层和释放时总位移。通过后 `applyNodeChanges([], replacements)` 只发布一次，保留两墙 ID、扩展字段和邻墙远端 |

### 手工验收

1. 打开编辑器，切换 Split，选择 Build → Wall。点两次画 6 m 横墙，再点横墙右端起笔，向下画 4 m 竖墙。两墙等高、共用一个端点、其余两端自由。按 Esc 退出绘制
2. 点横墙中段，确认两侧出现箭头，3D 属性栏显示「邻墙长」。在平面拖箭头向下约 1 m，两侧横墙同时平移，横墙仍长 6 m，竖墙缩短到约 3 m，底端不动。按 Esc 再松手，两墙恢复
3. 从 3D 抓另一侧箭头向外拉，观察邻墙变长。松手保留主墙选择，撤销一次还原两墙，重做一次恢复结果。导出 JSON 后重新导入，重新选中仍可推墙
4. 在竖墙自由端方向推过远端，确认拒绝翻转。另把 Box 放在竖墙越过公共端点向上的延长线上，向上推横墙超过 Box，横墙已经避开但竖墙仍穿过 Box 时应提示「邻墙受阻」，松手还原两墙

### 验证结果与后续

- [宿主测试](../../../apps/web/test/editor.test.ts)验证拖动零发布、拒绝过期与切层操作、按松手值提交、撤销重做和重开后反向选择邻墙继续编辑。[Chrome 回归](../../../apps/web/e2e/editor.spec.ts)覆盖两侧起手、平面路径、三维画面局部变化与取消、越界、切层、邻墙受阻、导出和重开。实测 6 m 主墙推移 1.527 m，4 m 邻墙剩余 2.473 m
- 全仓 392 项单测、编辑器类型检查、lint、Web 生产构建及 20 项 Chrome 专项回归通过。GPT-6.2 Sol High 独立只读 CR 未发现阻断，已按复核建议补充三维画面与抓取期间切层的验证
- **交接 A4**　从两端各连接一面直墙的 U 形开始，再验证矩形。保持两侧远端及对边不动，任一邻墙受阻时整组回退。A3 的单邻墙资格不覆盖这些场景

## A4 验收记录 · 2026-12-23

参考 Pascal [按起点、终点分别规划](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-move.ts#L241-L322)和 E-005～E-007。GL 只支持无挂载、无分支的同层等高直墙。U 形两臂向同侧延伸，允许不等长。矩形的两臂远端必须精确接到同一条对边，四角均为直角。不自动补墙、拆墙或断接

| 范围 | 行为 |
| --- | --- |
| [连接查询](../../../packages/architecture/src/wall/wall-junctions.ts) | 从原墙起终点锁定两臂，按主墙方向排序，检查远端、对边及额外接点。保留原 L 接单端能力 |
| [推墙校验](../../../packages/architecture/src/wall/wall-move.ts) | 两端应用同一法向总位移，短臂限制可推距离。对边参与局部接角与占用检查，变更集合只有主墙和两臂。任一端翻转、净空消失、收口退化或撞物时整组拒绝 |
| [宿主显示](../../../apps/web/src/lib/node-inspection.tsx) | 两端按 ID 复用 A3 的联动订阅，属性栏显示起点和终点邻墙长度。沿用 A3 的松手复核与一次提交，未新增手势或持久字段 |

### 手工验收

1. Split 下用 Wall 画 6 m 横墙，分别从两端向同一侧画 4 m 直角臂，形成开口 U 形。按 Esc，点横墙。用 Rectangle 画独立 6 × 4 m 矩形复验，四条边分别能作为主墙
2. 从 2D 或 3D 拖箭头向内约 1 m。横墙仍长 6 m，两臂从 4 m 同步缩到约 3 m，远端及闭环对边不动，内外角保持接合。Esc 还原，合法松手后一次撤销或重做恢复三面墙
3. 在任一臂越过主墙一端的延长线上放 Box，外推让主墙越过 Box，邻墙穿透时松手应恢复全组。改用不等长 U 形，内推越过短臂也应拒绝
4. 导出 JSON 后重新导入，选择原对边继续推墙。斜接、T/X、共墙、异高、端部额外挂载不属于 A4，保持限制

### 验证结果与交接

- [几何回归](../../../packages/architecture/test/wall-move.test.ts)覆盖方向与节点顺序、两端分别受阻、净深消失、短边、分支和异厚对边。[宿主回归](../../../apps/web/test/editor.test.ts)核对两端同帧、一次发布、固定对边引用及轮廓、过期拒绝和重开。[浏览器回归](../../../apps/web/e2e/editor.spec.ts)从 Wall 与 Rectangle 两条路径验证分屏预览、取消和历史
- 额外以局部 (13,17) 为原点，6 × 4 m 墙组，主墙、右臂、对边和左臂分别厚 0.20、0.15、0.30、0.25 m。开口和闭合各逐度旋转 360 次，推移 −1、+1、+3.5 m。2160 组均通过，对边轮廓顶点最大浮点偏移小于 6×10⁻¹⁵ m
- GPT-6.2 Sol High 独立只读 CR 发现短侧墙外推会改变原来已截短的对边收口。0.40 m 侧墙搭配 0.50 m 厚对边时已复现并在准备阶段拒绝，改为 0.35 m 厚的合法对照保持原对边轮廓。修复后复审无阻断
- `pnpm test` 通过 36 个文件、397 项用例，其中墙体联动专项 21 项。Chrome 专项 22 项、编辑器类型检查和 lint、建筑包及 Web 生产构建均通过
- **交接 A5**　先在三角形和梯形中比较沿邻墙方向求交与固定主墙长度的结果，再确定可用约束和失败提示。A4 的等位移规则只适用于已验证的直角关系

## A5 验收记录 · 2026-12-23

参考 Pascal [按原端点规划联动墙](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-move.ts#L114-L156)、[接角边线](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-mitering.ts#L298-L345) 和 E-005～E-007、E-017。GL 保留推墙前的方向和远端，沿原邻墙轴线与推移后的主墙求交。若固定主墙长度，斜邻墙会转动，远端接角也要重算

| 行为 | 实现与复用 |
| --- | --- |
| 识别墙组 | [连接查询](../../../packages/architecture/src/wall/wall-junctions.ts)复用原连接 ID 和端序。三角形的两臂须互为唯一远端邻墙且顶点精确重合。凸四边形保留原对边。单端及同侧双端开口也可斜接 |
| 求交与整组复核 | [推墙准备](../../../packages/architecture/src/wall/wall-move.ts)缓存每端单位法向位移对应的坐标增量，自由端沿法向平移。端点沿邻墙的位移超过法向位移 10 倍时禁用，避免近乎平行时放大输入。复用实际接角纵边检查两面净长和半厚偏移，拒绝截短、翻向、穿过远端及新增碰撞 |
| 双视口与提交 | [宿主检查](../../../apps/web/src/lib/node-inspection.tsx)将准备失败原因交给移动菜单。沿用原有联动预览与提交，一次手势更新原 ID，未新增持久字段或依赖 |

### 复验与结果

1. Split 下用 Wall 依次连接 (0,0)、(6,0)、(3,4) 并闭合。选中底边内推 0.5 m，主墙变为 (0.375,0.5) → (5.625,0.5)，长 5.25 m，两腰各 4.375 m。墙厚 0.20 m 时内外面净长分别为 4.85 和 5.65 m。用 Polygon 重建后越过顶点应零写入，合法推移后一次撤销还原三面墙，v2 重开仍可反推
2. 将顶点改为 (5,4)、(1,4) 组成梯形，同样内推，底边长 5.75 m，对边不变。另测顶点 (−1,4) 的钝角三角形和上边 (7,4) → (1,4) 的平行四边形。四组按边序取墙厚 0.20、0.15、0.30、0.25 m，平移到 (13,17)，逐度旋转并变换墙端存储方向。每边分别推 ±0.5 m，10080 次通过，对边最大顶点漂移小于 4×10⁻¹⁵ m
3. [几何回归](../../../packages/architecture/test/wall-move.test.ts)覆盖斜接、分支歧义、交叉、同层阻挡和临界长度。[宿主回归](../../../apps/web/test/editor.test.ts)核对发布次数、历史与文件往返。[Chrome 回归](../../../apps/web/e2e/editor.spec.ts)在两侧按不同投影拖动，验证三角形底边与腰长保持 6∶5、取消和历史。全仓 404 项单测、推墙及交叉选择 5 项 Chrome 回归、编辑器类型检查、lint、生产构建及墙体专项严格类型检查通过
4. GPT-6.2 Sol High 独立只读 CR 发现两处误拒，均先复现再修复。邻墙向量 (√99,1) 推 0.3 m 后重开，归一化角度容差允许反推。局部 4×3 m 直角旋转 42°、原点偏移 (100000,100000)、主墙厚 0.02 m，推 2.98 m 后沿用原直角检查，避免叠加两次方向舍入。最终复审无阻断

**交接 A6**　先区分正式分段与墙身落点，再确定 T/X 接中哪些段跟随、哪些保持静止。凹形与更多边的闭环留到 A8 联合验收

## A6 验收记录 · 2026-12-23

参考 Pascal [墙端分支规划](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-move.ts#L198-L247)、[区间与原 ID](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-handle-drag.ts#L293-L336) 和 E-005～E-007、E-017。GL 在单一 T/X 接点移动选中轴，同轴两段一起跟随，另一轴只移动公共端，远端固定。保留绘墙时形成的分段，推墙过程中不补墙、不拆墙、不合并 ID

| 范围 | 实现与复用 |
| --- | --- |
| [分支规划](../../../packages/architecture/src/wall/wall-branch-move.ts) | 复用正式接角的临时分段，要求同层等高、无挂载、三或四臂精确共点且只有两条轴，每个方向最多一臂。两轴斜交沿用 A5 的十倍限制。拒绝跨越远端、余段不足 1 cm、接角截短和额外接点 |
| [整组校验](../../../packages/architecture/src/wall/wall-move.ts) | 端接与分支共用一次准备、整组接角、楼层占用和松手复核。贯通 X 的两臂只在一点接触，分别验环。另一轴未扩大的历史重叠按原臂和 T 接连续侧复核，移动接缝引入的新穿透仍拦截 |
| [宿主显示](../../../apps/web/src/lib/node-inspection.tsx) | 侧栏按原墙编号显示同轴联动、伸缩或端点固定。未拆的贯通墙两端虽未动，仍使用候选接缝预览。正式提交复用 Store 等值节点引用，不新增持久字段、文件版本或依赖 |

### 复验与结果

1. Split 下用 Wall 画 (0,0) → (8,0)，再从 (4,0) 向 (4,3) 画 T 接，或从 (4,−2) 向 (4,3) 画 X 接。原横墙起点侧 [0,4] 保留原 ID，另一段 [4,8] 使用绘制时的新 ID。选左段推 +0.5 m，两段横墙都到 Z=0.5，竖墙远端不动。T 接竖墙余长 2.5 m，X 接两段各长 2.5 m
2. 平面拖动后 Esc 恢复全组，三维松手一次发布，一步撤销恢复原墙。v2 重开后推正向竖墙 +1 m，交点移到 (3,0.5)，横墙两段区间变为 [0,3]、[3,8]，ID 不变。未拆贯通墙保留单个节点。斜交 X 另验 (1,−3) → (7,3) 与分段横墙，推 +1 m 后接点为 (5,1)
3. [几何专项](../../../packages/architecture/test/wall-move.test.ts) 34 项，[宿主](../../../apps/web/test/editor.test.ts)和其他单测合计全仓 413 项通过。[Chrome](../../../apps/web/e2e/editor.spec.ts) A3～A6 与交叉选择 7 项、编辑器类型检查、墙体专项严格类型检查、lint 和生产构建通过。直交、斜交各六种分段组合，按 3° 旋转、反向存储，逐墙推 ±0.5 m 后重新准备并反推，8160 组通过，最大端点偏移小于 4×10⁻¹⁵ m
4. GPT-6.2 Sol High 独立只读 CR 发现历史重叠误拦和远坐标下短臂重开失败，均先补回归再修复。竖墙 X=4、厚 0.20 m，T 接障碍中心 (4.07,0) 跨旧分界时允许，(3.93,0) 新增穿透仍拒绝。原点偏移 (100000,100000)，旋转 8° 斜交 X 推 2.8 m、旋转 1° 直交 X 推 2.98 m 后均可反推。复审另测 28800 组往返，未发现剩余阻断

**交接 A7**　先验两个 4×3 m 矩形共一边。公共边两端各有一个接点，超出 A6 的单接点范围。下一轮明确两侧相邻段、共用区间与 ID 去向，再复核整组接角和占用

## A7 验收记录 · 2026-12-23

参考 Pascal [公共边界区间与整组推移](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-handle-drag.ts#L293-L359)、[分支规划](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-move.ts#L198-L241) 和 E-005～E-007、E-017。GL 复用绘制时已经拆好的区间。局部共墙连同轴余段一起推，避免两端断接。推移期间不拆段、不补墙、不创建 Room

| 范围 | 实现与复用 |
| --- | --- |
| [共墙规划](../../../packages/architecture/src/wall/wall-shared-move.ts) | 沿原接角寻找同轴段，按法向分组两侧横墙，沿主墙方向依次核对远端与唯一对边。要求正式分段、同层等高、无挂载的矩形闭环，额外分支、对角墙和仅有临时交点的墙网不开放 |
| [整组复核](../../../packages/architecture/src/wall/wall-move.ts) | 联动墙退出原件比较，固定对边参与接角和占用复核。检查原接角 ID、两面净长、固定对边顶点和同层障碍。禁止越过任一对边、压没净空或留下不足 1 cm 的短段 |
| [宿主显示](../../../apps/web/src/lib/node-inspection.tsx) | 复用 A6 按原 ID 订阅的预览。两侧同时显示所有同轴与伸缩段，主墙净长仅核对直接接角。沿用松手一次提交和 v2 文件格式 |

### 复验与结果

1. Split 下用 Rectangle 从 (0,0) 画到 (4,3)，再从 (4,0) 画到 (8,3)。共 7 面墙。选择 X=4 的共墙，向左推 0.5 m，两侧中心线宽度变为 3.5 和 4.5 m。共墙与四面横墙变化，X=0 和 X=8 两面墙的节点引用及轮廓保持不动。墙厚 0.20 m 时推 3.8 m 净空耗尽，整组拒绝
2. 第二间改为 (4,1) 到 (8,2)，共 9 面墙。第一间原右墙按 Z 分为 [0,1]、[1,2]、[2,3]，首段保留原 ID 和扩展字段，中段为共墙。推中段后各段仅改变 X，自身 ID、方向与区间不变。v2 重开可反推。另测四格，左右分界均为 Z=3，或左侧 Z=2、右侧 Z=3，任一共用段均可推移整条公共轴
3. [几何专项](../../../packages/architecture/test/wall-move.test.ts) 38 项，含两侧受阻和反向存储。[宿主](../../../apps/web/test/editor.test.ts)核对历史、过期拒绝和文件重开。全仓 420 项单测、[Chrome](../../../apps/web/e2e/editor.spec.ts) A3～A7 与交叉选择、共墙绘制 10 项均通过，覆盖拖动取消、单步撤销和两侧重新拾取原 ID。编辑器类型检查、专项严格类型检查、lint 与生产构建通过
4. 整边、局部内缩、两端互错、单端齐平、规则四格和错位四格，墙厚交替 0.20 与 0.25 m，原点偏移 (13,17)，逐度旋转并变换存储方向，推 ±0.5 m 后反推。4320 组通过，固定轮廓和反推端点最大偏差均小于 6×10⁻¹⁵ m
5. GPT-6.2 Sol High 独立只读 CR 发现异厚 T 接背面、错位四格端段两处误拒，以及极薄横墙导致固定对边截短的误放行，均先用回归复现再修复。共墙厚 0.05 m、左对边厚 0.30 m、左横墙厚 10⁻⁸ m 时推 3.6 m 合法，推 3.81 m 拒绝。最终复审无阻断

**交接 A8**　按[联合验收矩阵](./S3%20多边形围合墙体联合验收（待实施）.md)复验三角形和斜四边形，扩展到更多边及凹口。矩形对角线的两个端点同时连接不同方向的外边，不能套用 A7 的平行对边约束。A8 单列其推移资格及拒绝原因，Room 身份仍留到 M5

## 闭环与公共角实施记录

2026-12-24 · 代码基线 `fc950f9`。以下记录已有实现和自动化复验，完整直弧混合联合验收仍待 B9

| 已实现 | 核对结果与边界 |
| --- | --- |
| A8-1、A8-2 | [凸形与凹口用例](../../../packages/architecture/test/wall-move.test.ts#L78)覆盖五、六、八边形逐边双向推移及 L/U 形、斜凹角。两臂可一长一短。默认厚 0.20 m、中心线相距 2 m 时，向内推 1.79 m 可行，1.80 m 贴合及 1.8000001 m 轻微穿透均拒绝 |
| A8-3 | [多边形整边共墙](../../../packages/architecture/test/wall-move.test.ts#L755)在每端两臂反向共线时沿原轴伸缩。固定外墙越过共墙延长线后仍可反推。矩形对角线因外墙转角锁定而禁用，局部共墙仍按 A7 范围整轴推移 |
| A9 | [双墙公共角](../../../packages/architecture/src/wall/wall-joint-move.ts)只替换两面墙的共享端。分段三角形同步更新远端收口，U 形非邻边不能贴死。复用[墙底六边形](../../../packages/viewer-web/src/canvas/axis-handle-overlay.tsx)，只排除公共角的两面宿主遮挡。其余墙体可遮挡，转向俯视可复验 |

A9 最终修正后全仓 435 项单测通过，独立只读 CR 已复核。浏览器分次复验接墙前后底角投影、L 接推墙、前墙遮挡和[相邻矩形外角](../../../apps/web/e2e/editor.spec.ts#L1291)，[宿主用例](../../../apps/web/test/editor.test.ts#L608)覆盖一次发布、撤销重做和重开反拖。外角拖动已可用，旧用例中的“没有整墙箭头”随 A9-1 更新，保留对角线及歧义分支的禁用断言
