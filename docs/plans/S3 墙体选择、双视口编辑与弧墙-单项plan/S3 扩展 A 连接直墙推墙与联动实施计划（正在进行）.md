<!-- 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye -->

# S3 扩展 A 连接直墙推墙与联动实施计划

**状态　A1 已完成 · 下一轮 A2**　[返回 S3 主计划](../S3%20墙体选择、双视口编辑与弧墙实施计划（正在进行）.md#4-分轮交付) · [近期执行顺序](../../README.md#近期执行顺序) · [文件架构约定](../../文件架构约定.md)

**用户验收主线**　画两面等高直墙组成 L 形 → 选中其中一面 → 从 2D 或 3D 拖动法向箭头 → 主墙平移，邻墙伸缩，远端不动 → 松手后两墙一起更新 → 一次撤销恢复原接角。A3 完成后才开放这条交互

| 交付节点 | 步骤 | 到此可以验证 |
| --- | --- | --- |
| 两墙联动 | A1 | 给定正式快照和有符号距离，得到两面原墙的候选或拒绝原因 |
| 真实接角与占用 | A2 | 接角、墙身及受影响邻墙全部通过检查，冲突时可辨认阻塞来源 |
| 可操作的 L 接 | A3 | 双视口共享一次预览、取消和提交，历史与文件重开保留身份 |
| 扩展墙网 | A4～A7 | 先验证两端联动，再处理斜接、多分支和共用段，逐步交接 S3 扩展 B |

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
| A4 · 两端连接 | 分别规划两端邻墙，按 ID 合并影响范围 | U 形、矩形推边，两邻墙远端固定，任一端受阻则整组失败 |
| A5 · 斜接 | 先比较保留邻墙方向求交、保留主墙长度改变邻墙角度的后果，确定约束后实施 | 验证锐角、钝角、近乎平行及多解，检查内外角与净长 |
| A6 · T/X 接 | 区分已有分段和落在墙身的接点，明确移动段与静止分支 | 交换存储顺序结果一致，拒绝歧义分支和短余段，核对拆分前后的 ID 与区间 |
| A7 · 共墙与交接 | 两个相邻围合区的公共边界整体复核，记录分段引用去向 | 共用段无重复、裂缝和错误拾取，整组历史与文件往返通过后进入扩展 B。Room 身份留到 M5 |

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

A1 仅供建筑包内验证。候选仍需 A2 校验才能用于正式编辑。保持当前连接墙交互限制，避免提前暴露未校验的命令

## A1 验收记录 · 2026-12-23

- [准备入口](../../../packages/architecture/src/wall/wall-move.ts)接收墙 ID、正式快照与注册表。准备成功返回 `ready`，后续 `plan(distance)` 只读两墙，返回 `unchanged`、`invalid` 或 `candidate`。候选中的 `replacements` 顺序为主墙、邻墙，二者共用新接点，保留邻墙远端与原有扩展字段
- [回归用例](../../../packages/architecture/test/wall-move.test.ts)覆盖两墙换向与顺序互换的 8 种组合、异层、异厚、旋转、伸缩、临界长度、退化和不支持的连接。仅核对两面候选的已知直角坐标，未将其他构件的碰撞判定计入 A1
- 临时测量以 3 m 邻墙、0.20 m 墙厚和 +2.80 m 推移为基准。主墙长 4 m 时把接点放在 (0,0)、(15,15)、(100,100)、(1000,1000)，另测原点处长 0.20 m 的主墙。每组从 0° 到 359° 逐度旋转。最初原点组有 6 个方向误拒，按对侧墙厚比例和接点精度共同限制舍入误差后 1800 组均返回候选
- 推动前后分别检查垂直关系，邻墙余长必须大于接点容差。主墙 (0,0) → (3,4) 在极大位移下的端点重合、邻墙缩短放大角度误差、极薄墙两端误判为同一接点、大坐标吞掉微小位移均已纳入回归
- 复验命令为 `pnpm exec vitest run packages/architecture/test/wall-move.test.ts`（8 项）、`pnpm test`（36 个文件、381 项）、`pnpm --filter @gl/architecture build`、`pnpm --filter @gl/architecture typecheck`、`pnpm lint:editor`，均通过。测试文件另经 TypeScript 严格检查
- GPT-6.2 Sol High 独立只读 CR 指出的候选退化、角度误差放大、实际零位移和极薄墙长度容差均已补测修正。最后一例为 X 约 10¹² m、墙厚 2×10⁻⁸ m，Z 方向余长 1.2×10⁻⁸ m，必须拒绝
- **交接 A2**　先用仅邻墙伸长撞到 Block 和仅新外角穿透两个场景验证。两面旧墙必须同时退出候选比较，再复核真实接角、原有邻接关系及其他占用。A1 的 `candidate` 不能直接提交
