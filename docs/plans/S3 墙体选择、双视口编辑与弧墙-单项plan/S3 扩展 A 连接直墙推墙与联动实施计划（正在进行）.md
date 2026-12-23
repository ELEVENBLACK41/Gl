<!-- 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye -->

# S3 扩展 A 连接直墙推墙与联动实施计划

**状态　A6 已完成 · 下一轮 A7**　[返回 S3 主计划](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#4-分轮交付) · [近期执行顺序](../../README.md#近期执行顺序) · [文件架构约定](../../文件架构约定.md)

**用户验收主线**　画两面等高直墙组成 L 形 → 选中其中一面 → 从 2D 或 3D 拖动法向箭头 → 主墙平移，邻墙伸缩，远端不动 → 松手后两墙一起更新 → 一次撤销恢复原接角

| 交付节点 | 步骤 | 到此可以验证 |
| --- | --- | --- |
| 两墙联动 | A1 | 给定正式快照和有符号距离，得到两面原墙的候选或拒绝原因 |
| 真实接角与占用 | A2 | 接角、墙身及受影响邻墙全部通过检查，冲突时可辨认阻塞来源 |
| 可操作的 L 接 | A3 | 双视口共享一次预览、取消和提交，历史与文件重开保留身份 |
| 扩展墙网 | A4～A7 | 两端联动、斜接、多分支和共用段 |
| 闭环与墙角编辑 | A8～A10 | 多边形推边、公共端点和对称调厚通过后进入[扩展 B](./S3%20扩展%20B%20连接弧墙编辑实施计划（待实施）.md) |

## 调研与取舍

对照 [ADR 0003](../../decisions/0003-campus-editor-architecture.md) 固定的 Pascal `16b7d23`，遵循 [E-002、E-005 至 E-007、E-017](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants)。GL 由建筑领域计算变更，编辑会话持有草稿，宿主确认后统一发布。中心线端点仍归原墙，不新增持久化接点、文件版本或依赖

| 依据 | 借鉴的行为 | GL 的处理 |
| --- | --- | --- |
| [整段和局部推墙](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/room-handle-drag.ts#L293-L359) | 沿所选墙面法向移动，局部墙段另行分割 | 首先支持整段箭头，保持自由移动、调厚、弯曲的原有限制 |
| [墙端联动](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-move.ts#L114-L323)与[整组变更](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/commands/structure/set-wall-geometry.ts#L51-L84) | 依据旧端点识别邻墙，组合更新、桥接和消失墙段 | 只改确定的共享端，无法维持原拓扑时明确拒绝。自动补墙、删除、断接需另作决策 |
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
| A7 · 共墙 | 两个相邻围合区的公共边界整体复核，记录分段引用去向 | 共用段无重复、裂缝和错误拾取，整组历史与文件往返通过后进入 A8。Room 身份留到 M5 |
| A8 · 闭环推边 | 按[联合验收矩阵](./S3%20多边形围合墙体联合验收（待实施）.md)覆盖三角形、斜四边形、凸多边形和凹口 | 各边推拉后闭合，无自交、翻转、漏接或重复墙 |
| A9 · 公共端点 | 同一接点由 2D 抓点、3D 六边形控制，更新全部合法入射端 | 远端不动，双侧共用候选；多分支无唯一解时禁止操作 |
| A10 · 连接直墙对称调厚 | 固定中心线，复用侧面圆点，重新计算接角和占用 | 保持端点与方向，复核相邻净长、凹角及共墙两侧，整组撤销 |

## 闭环与墙角编辑

- **A8**　复用 A4～A7 的局部墙网规划，不按边数分派算法。先验三角形与斜四边形，再验五边形、六边形、八边形和凹形，最后验相邻闭环。移动后三角形的两邻墙可以共享同一远端，须区分正常汇合和折返。凹口闭合、非邻边穿越和自交都不能写入
- **A9**　对照 [Pascal 端点拖动](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/wall/floorplan-affordances.ts#L222-L355)，从 L 接、闭环双墙公共角逐步扩展到已确定语义的分支。按下时固定接点及受影响墙 ID，拖动时所有共享端使用同一坐标，远端固定。复用 [3D 六边形手柄](../../../packages/viewer-web/src/canvas/axis-handle-overlay.tsx)，不得把移动公共角解释为断开一面墙。矩形拖角可能产生斜边，按 A5 复核
- **A10**　复用[墙厚候选](../../../packages/architecture/src/wall/wall-thickness.ts)与接角轮廓。先直角，再斜接与共用段。厚度 0.20 → 0.30 m 时两侧各外扩 0.05 m，邻墙轴线不动，墙面净长随接角更新。拦截短边收口失败、邻墙外角撞物和净空消失。固定内侧或外侧调厚依赖 Room 的边界归属，另行设计
- 每步独立记录双侧拖动、拒绝原因、撤销重做和文件重开。A10 通过后进入[连接弧墙](./S3%20扩展%20B%20连接弧墙编辑实施计划（待实施）.md)，再按[联合验收](./S3%20多边形围合墙体联合验收（待实施）.md)交接 M5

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
