<!-- 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye -->

# 0006 房间身份、边界与空间派生

**已采用 · M5-2f 已完成矩形建房、引用迁移和分室，显示从 M5-3a 开始**　基线 `2fa1421`。延续 [ADR 0003 的归属关系](./0003-campus-editor-architecture.md)、[ADR 0004 的顺序](./0004-editor-delivery-order.md)和[文件架构约定](../文件架构约定.md)。垂直范围沿用 [ADR 0005 提案](./0005-building-levels-and-vertical-space.md)的单层限制。逐轮范围及图例见 [M5 实施计划](../plans/M5%20房间模型与空间边界实施计划（正在进行）.md)

**决定**　用户只需画墙。一次墙体编辑形成有效新闭环时，系统自动创建 Room。隔墙把一间分成多间时自动分室，推墙时同步更新相邻房间。Room 保存稳定身份、边界关系和表面意图，Wall 保存可共享的实体，两者同属 Level。每间有效房间自动获得编号、地板、天花、净面积显示和夜间照明

例如把客厅与卧室的共墙切成三段，两间房、两个编号、两份地面饰面都不变。若在客厅中间加隔墙，才需要决定哪个新空间继承客厅信息。这两种操作分别测试

## 1. 依据和取舍

### 固定版 Pascal

核对 [16b7d23 的 E-001、E-002、E-003、E-005～E-007、E-010、E-012、E-017](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants)。E-012 将设计意图交给房间，公开源码同时支持从墙变更协调空间。下面区分可核对的行为和 GL 决策，不推断私有规划

| 固定版可复查的实现 | GL 的取舍 |
| --- | --- |
| [Zone](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/schema/nodes/zone.ts#L16-L86) 保留角色、名称、编号、种子、边界墙、轮廓和围合状态。[建区命令](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/commands/structure/create-zone.ts#L115-L246)可利用已有围护或补边。[名称分配](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/room-name.ts#L5-L24)在创建时找本层可用的 Room N | 单独注册 Room，名称与编号分别保存。闭合时自动复用已有墙段，避免叠墙。净轮廓随真实墙面派生，暂不保存备用多边形 |
| [追面](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/room-graph.ts#L1387-L1415)以几何签名标识计算面，按边界与墙侧记录归一化区间。[拓扑索引](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/room-topology-index.ts#L342-L353)处理分界点 | 区分临时面和正式 ID。GL 已有米制切割映射，按环序保留方向，查询时再按墙建立反向索引 |
| [匹配](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/room-zone-adoption.ts#L149-L208)结合种子、边界、覆盖率和稳定排序。[结构协调](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/structure-kernel.ts#L290-L392)处理继承、失围、重新闭合和退役 | 优先使用明确的命令映射，避免大幅移动后靠面积猜测。信息有损的合并要求指定保留者 |
| [净面与墙带](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/structure-kernel.ts#L240-L278)、[楼板协调](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/floor-plates.ts#L696-L785)、[天花复用](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/structure-kernel.ts#L485-L606)分别处理几何、可跨房间的板和每房的顶面 | 单层先生成房间完成面，保留以后多个房间共用一块结构板的能力。扣墙后分成多块须显式处理 |
| [结构写入](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/structure-commit.ts#L22-L83)与[场景同步](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/lib/space-detection.ts#L523-L612)协调派生写入和历史。[拆墙](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-topology.ts#L366-L488)检查挂载范围，[合墙](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/systems/wall/wall-merge.ts#L221-L411)处理引用与朝向 | 保留一个语义操作一步历史。GL 在发布前汇总变更，复用 Store 的单次批量提交。连续直墙和同圆子弧沿用 GL 首选墙身份 |
| [标签数据](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/components/editor/room-labels.tsx#L1054-L1208)、[避让](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/components/editor/room-labels.tsx#L309-L339)、[天花材质](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/ceiling/renderer.tsx#L80-L100)支持共享读数、分级显示和从下方看实顶。[物品灯](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/viewer/src/systems/item-light/item-light-system.tsx#L10-L19)有 12 个槽位和[分配策略](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/viewer/src/systems/item-light/item-light-system.tsx#L114-L180) | 借鉴投影分离和有限预算。物品灯代码无法证明每间房自动装灯，夜间每房一盏是 GL 的产品要求 |

### 其他产品与标准

| 依据 | 对 GL 的影响 |
| --- | --- |
| [Revit 2026 Rooms API](https://help.autodesk.com/view/RVT/2026/ENU/?guid=Revit_API_Revit_API_Developers_Guide_Discipline_Specific_Functionality_Architecture_Rooms_html)的分支例子中，一条围护边可以解析成多个边界段。房间可解除放置。[标签独立](https://help.autodesk.com/view/RVT/2026/ENU/?guid=GUID-65668F88-4429-4992-AA0D-1C4FBDCFA650)，[面积边界可选](https://help.autodesk.com/view/RVT/2025/ENU/?guid=GUID-E5291792-0FFD-4171-939F-C056957BBC55) | 逻辑边和正式墙允许多对多。隐藏标签不删房，默认显示墙内侧净面积 |
| Archicad 28 的 [Zone 创建](https://help.graphisoft.com/AC/28/INT/_AC28_Help/040_ElementsVB/040_ElementsVB-137.htm)区分手绘、内缘和参考线。[更新](https://help.graphisoft.com/AC/28/INT/_AC28_Help/040_ElementsVB/040_ElementsVB-147.htm)可报告边界失效 | 绘墙形成有效闭环时自动生成房间，变更同步复核。断围时停止显示失效面积 |
| Sweet Home 3D 的 [Room API](https://www.sweethome3d.com/javadoc/com/eteks/sweethome3d/model/Room.html)区分面积显示、地板和天花。[照片模式](https://www.sweethome3d.com/blog/nice-photo-rendering-sweet-home-3d/)可给每房补顶灯，也提到与灯具叠加过曝 | 装修表面与观察状态分离。GL 实时夜景使用自动补光，后续人工照明可替代它。照片效果不能作为实时帧率依据 |
| [IFC 4.3 二级空间边界](https://standards.buildingsmart.org/IFC/RELEASE/IFC4_3/HTML/lexical/IfcRelSpaceBoundary2ndLevel.htm)可关联墙两侧边界，门窗内边界不切断父边界。[IfcOpenShell 填充关系](https://docs.ifcopenshell.org/autoapi/ifcopenshell/api/feature/add_filling/index.html)区分洞和填充构件 | 从同一墙的相反侧区间求邻接，门洞保持空间分隔。只借鉴关系，暂不承诺 IFC 导入导出 |

## 2. 谁能写什么

建筑包复用墙体规划器，比较本次编辑前后受影响的有界面，生成墙和 Room 的完整变更。拖房间边和推相同范围的墙调用同一操作。共墙只求解一次，两侧一起验证。宿主复核并一次提交，不由渲染器、订阅回调或校验器补写房间

| 对象 | 正式保存与写入者 | 从正式值或同一份草稿派生 |
| --- | --- | --- |
| Level | 原有楼栋归属、标高及可选层高 | 同栋基准与当前绘墙高度 |
| Room | [`architecture:room`](../../packages/architecture/src/room/schema.ts)。继承 `id/type/parentId`，父级为 Level。建筑命令写 `number`、可选 `name`、围合状态、有效边界、地面与顶棚意图、可选饰面覆盖 | 标签、色点、内部锚点、净轮廓、面积、净距、相邻空间、照明位置 |
| 逻辑边 | 有序环里的稳定 `edgeId` 与有序区间列表。每个区间只存 `wallId/from/to`，由同一建筑命令维护 | 方向、墙侧、端点、长度、切向、邻接。临时接点和索引不进 JSON |
| Wall | 沿用 [WallNode](../../packages/architecture/src/wall/schema.ts) 的正式 ID、中心线、弓高、厚度、高度与饰面。关联墙仍归 Level，坐标只写这一份 | 接角、墙带、命中面、实际占用与洞口网格 |
| 地面及天花 | Room 保存局部完成面与顶棚下表面高度、必要的材料选择。每个表面以 `(roomId, floor)` 或 `(roomId, ceiling)` 稳定寻址 | 几何、UV、材质实例随边界派生。未来有独立支承、厚度或跨房编辑需求时再引入 Level 下的结构板节点 |
| 灯、标签、相机 | M5 自动灯以 `(roomId, autoLight)` 定位，无需灯具节点。镜头、时刻预览、避让、选择和草稿不入场景 | 夜间权重、亮度、可见性、屏幕位置和手柄 |

**编号**　同一楼层内使用正整数，首次正式创建取最小空缺，批量创建按平面位置再按稳定边界键排序。已有编号和失围房间编号均占位，改名、调整面积、拖动、切层和重开都不重排。撤销恢复原值，重做复用原 ID。显示默认 `Room 16`，命名后仍保留编号。色点按稳定身份映射到主题 token，不能用颜色识别对象

### 绘墙与房间同步

Wall、Polygon、Rectangle 共用同一套规则，2D 和 3D 仅提供输入与预览。用户确认墙体操作即完成本次房间变更。Build 面板不新增「建房」「识别房间」按钮、「自动建房」开关或闭环点选确认步骤

| 墙网变化 | 同一次操作内的结果 |
| --- | --- |
| 还有缺口，或短支墙没有分隔空间 | 新墙保持普通墙。支墙伸入已有房间时更新净区，不增房、不换号 |
| 画下最后一面墙、借用已有墙闭合或移动墙后形成新的有效围合 | 每个新增的有效面自动生成一个 Room，复用原墙 ID。只在提交成功时占用编号，取消或重复确认不会多出房间 |
| 隔墙贯通一个或多个房间 | 对每个受影响的旧房分别判定继承者，其余有效子区自动分配新身份和编号。墙、边界与房间一起撤销或重做 |
| 推墙、调厚、切割墙段或合回墙段，房间数量不变 | 按原房间更新受影响的边界和派生值，保留已有编号、名称和饰面。墙段数变化本身不构成分室 |
| 加载旧档、查看未改动的旧闭环、切层或编辑无关区域 | 不补建房间。只有后续墙体操作实际产生的新围合才参与分配。历史回放直接恢复快照，不再执行生成逻辑 |

有效围合须满足本层边界、正净面积和下述垂直条件。未支持的形状不伪造房间。若一次编辑会破坏已有房间关系，或已支持的有效新房无法通过完整校验，整笔拒绝并说明原因。预览与确认共用同一判定

**垂直范围**　普通房间在当前工作层自动生成完成面，默认局部地面 0，顶棚下表面取创建时的解析层高，新墙沿用同一高度。复用旧墙闭合时复核实际墙顶，首期只支持与目标顶面齐平的普通围护。矮墙、异高、已知上空、支承不明的跨层范围只保留候选或提示冲突。普通层设计工作面不证明结构承重。楼层标高只在坐标转换时叠加一次，不反写旧墙高

## 3. 从墙网到净面积

1. **找面**　沿用 [wall-network.ts](../../packages/architecture/src/wall/wall-network.ts#L40-L92) 的双向臂、接点排序、追面与弧段面积补偿。[当前返回值](../../packages/architecture/src/wall/wall-network.ts#L172-L209)只提供局部区间、围合侧数和部分三角关系，需保留有序边界供房间读取。复用 [wall-junctions.ts](../../packages/architecture/src/wall/wall-junctions.ts) 的接点与容差，不能为识别空间永久切墙
2. **定方向**　在楼层 XZ 数值平面，外环有向面积为正、孔环为负，沿环走时房间在左。区间沿墙起点量米，`0 ≤ from,to ≤ L` 且不等。正向区间取原墙左侧，反向取右侧，左法向与 [measurePlanSegment](../../packages/core/src/spatial/measurement/plan-segment.ts) 一致。弧段沿真实弧长量距，法向随切向变化。环首可轮转，身份不随数组下标变化
3. **验关联**　每段必须对应同层真实墙段，首尾按现有接点规则连续，外环简单且有正净面积。不得越过中间分支误认大环。悬臂往返不新增房间，实体墙带仍扣除。同一墙同侧不得被两间房占用重叠的正长度，反侧交集形成共墙邻接。点查询按原墙坐标排序后左闭右开，墙末端归最后一段。仅点接触不算邻接
4. **求净区**　以中心线围成的参考面为起点，扣除与其相交的[实际接角墙带](../../packages/architecture/src/wall/joins.ts#L1214)、内墙、孔及明确的不可铺地范围，重叠部分只扣一次。嵌套闭环先判包含与孔归属，不能同时铺两层地。家具和开启的门扇不扣面积。异厚台阶、斜接和弧边共用墙的正式轮廓与采样边界，弧段不可用一条弦替代。首期不支持的多片、孔或自交须给原因，不能只取最大片
5. **共享读数**　面积为净外环面积减净孔面积，单位 m²。净距按相向完成面沿指定方向取最近有效交点。显示时才舍入。地板、天花、标签、选中填充使用同一份净区；上方另有开孔时单独扣顶面。这里的净面积服务编辑，不宣称法定建筑面积

简单矩形中心线 6 × 4 m、墙厚 0.20 m，净面积为 `(6 − 0.20) × (4 − 0.20) = 22.04 m²`。只把一面长墙加厚到 0.30 m 且中心线不动，净深减少 0.05 m，面积为 `5.80 × 3.75 = 21.75 m²`。以此区分调厚和推墙

## 4. 身份变化与引用迁移

**基本原则**　先用操作明确给出的保留 ID、替换区间及新旧接点对应关系，再核对候选面。只要仍为一对一，整间平移到与旧位置不相交也沿用原 ID。面积、重心、面哈希、绘制批次和遍历顺序都不能单独决定继承

| 事件 | 处理 |
| --- | --- |
| 推移、拖角、改弯、调厚 | 保留 Room、仍对应的逻辑边和表面身份。按新接点或弧长重算区间，不能套用旧长度；未变侧不写回 |
| 墙段切割、合并、回齐 | 一条逻辑边可引用多段，一面正式墙也能覆盖多条逻辑边。保留旧 `edgeId`，新生成的折边才分配新 ID。相邻同向、同墙且连续的区间可在同一逻辑边内合并 |
| 一室分为多室 | 严格包含旧房继承点的唯一子区保留原 ID、编号、名称和饰面。若该点落在新墙带或分界上，取与旧净区重叠面积最大的子区。并列时按楼层局部坐标中各子区规范化外环的最小顶点排序，先取较小 X，再取较小 Z，仍同点则依次比较后续顶点。无需用户选边。其他子区分配新 ID 和编号，沿用饰面，不复制名称、外部引用或灯具。共享的旧边 ID 只能由继承区保留 |
| 多室合为一室 | 用户指定保留房间，预览列明将退役的编号、名称和冲突饰面。可迁移引用随同一事务改写，未知引用或丢失独立属性时拒绝。撤销完整恢复 |
| 失围与复闭 | 显式允许拆开时保留 `open` 记录、编号、名称和表面意图，清空有效环和失效引用，停止出面积、地板、顶和灯。复闭时能从操作映射唯一追溯原房间才自动恢复其身份，不能仅凭位置猜测旧编号。普通推墙误断围直接拒绝，未实现显式拆开前不开放该路径 |
| 无关旧闭环或尚不能解析的形状 | 保留原墙和 S3 能力，不产生半个房间。涉及已关联房间且结果无法确定时，整笔拒绝并定位对象 |

**分室继承点**　按旧正式净区在楼层局部坐标中重新计算，固定精度和候选顺序，优先取距净边界最远的内部点，同精度并列依次取较小 X、较小 Z。只依赖规范化后的正式环，不能使用上次显示的标签位置、画面缩放、草稿或缓存命中顺序。标签显示方式不影响继承

### 有向区间怎么换算

[切割](../../packages/architecture/src/wall/polygon-wall-network.ts#L500-L541)的 `ranges` 以切前原墙为基准，先与子段覆盖区间求交，保留原环行进顺序，再减去子段原起距。[合并](../../packages/architecture/src/wall/wall-merge.ts#L144-L156)的 `ranges` 给出原墙两端在目标墙上的距离，原墙长 L 上的点 s 映到 `from + (to − from) × s / L`。方向翻转时重算墙侧。只对有保证的沿轴或同圆映射使用该公式

例如墙 W 长 10 m，房 A 使用 `0→6`，房 B 使用反侧 `6→0`。在 4 m 切成 W 和 U，A 用 `W 0→4、U 0→2`，B 用 `U 2→0、W 4→0`。若另一次合并的目标墙反向覆盖原 10 m，原始 A、B 分别映到 `10→4` 和 `4→10`。两间房都不能因换向而交换归属。推移的补墙、回齐或没有 `stations` 的路径须提供明确对应或重解并验证唯一性，不能假定所有命令都有 `ranges`。[绘墙接入](../../packages/architecture/src/wall/polygon-wall-network.ts)在缺少 `stations` 时按原墙复核每个子段的起终点。[区间映射](../../packages/architecture/src/room/room-wall-ranges.ts)检查完整覆盖，再按环序裁剪，首段保留原墙 ID 也须复核

**合并及绘墙的提交顺序**　[合并规划](../../packages/architecture/src/wall/wall-merge.ts)先计算原墙到保留墙的区间，迁移房间引用，再按候选房间复查[删除保护](../../packages/architecture/src/wall/wall-shared-move.ts)。名称与编号按普通字段处理，未知扩展中的引用值或字典键仍会阻止删除。[矩形分室](../../packages/architecture/src/room/room-partition.ts)按新增隔墙的双侧邻接和旧环覆盖复核子区，原房间沿用仍对应的逻辑边。[宿主](../../apps/web/src/lib/editor-operations.ts)在确认时绑定正式身份，一次提交墙与房间。自动收段、跨层洞口和门窗迁移仍按各自阶段开放

## 5. 提交、加载与性能

- **预览**　宿主提供正式快照、注册表、楼层和操作意图。建筑包先规划墙变更，再在同一候选上求边界、净区和关联对象。临时 ID 只在手势内有效。编辑会话持一份结果，2D 和 3D 同步消费，禁止在组件订阅中补写房间
- **确认**　[绘制](../../apps/web/src/lib/editor-operations.ts#L233-L265)、调厚、移墙、端点、公共角、改弯、切割、合并和收段都须覆盖，不能只改绘制入口。复核源快照及工作层，按最终输入重新求解和检查受影响构件的碰撞。正式 ID 分配后替换全部临时引用。通过 [applyNodeChanges](../../packages/core/src/store/scene-store.ts#L130-L187) 一次提交增、改、删。无变化、过期、取消或冲突均零发布，不破坏重做分支
- **校验**　Schema 只管字段。Store 加载与正式提交共用 [validateSceneDocument](../../packages/core/src/validation/scene-document.ts)。core 继续验证通用关系。单节点归属走 `validateRelations`。宿主在[现有注册入口](../../apps/web/src/lib/scene-registry.ts)组合 `validateBuildingDocument` 与建筑包提供的房间校验，在同一候选上按层检查编号、环、墙侧、引用、净区和重复认领。对正式闭合房间，加载和提交均要求局部地面为 0、顶棚下表面为正且与每段实际围护墙顶齐平，校验基于已保存的局部高度，不用当前层高改写。失围记录没有有效环。校验只读，不分配身份，不在每个节点重复扫描整层
- **文件**　M5-2a 将[场景格式](../../packages/core/src/schema/scene.ts)升级到 v3。[加载入口](../../apps/web/src/lib/scene-file.ts)接受 v1、v2 和 v3，保留 Box 迁移和 v1 弓高冲突保护，旧墙原样迁移、零自动认领。保留合法扩展并拒绝未知版本、字段冲突、断引用和重复编号，报告路径。候选独立验证通过后才替换会话。导出再打开不重新配号、认领或创建表面
- **计算**　按快照、注册表、楼层复用[正式墙带与分组](../../packages/core/src/placement/floor-context.ts)。由建筑包建立墙 ID 到房间区间的反向索引。移动同时检查新旧包围范围、接点、关联面和空间相交的孤立内墙，不能只查直接邻居。首轮以受影响层全量求解作正确性基准。拖动复用手势上下文，局部结果与全量比对，遇分区变化扩大到受影响连通域或楼层，确认时仍完整校验。静止帧、镜头、改名、日夜或选中不触发追面
- **渲染接口**　[buildFloorPlans](../../packages/core/src/registry/types.ts) 只能收到同类节点，单个 Room 无法独立计算邻墙。由宿主把同快照的建筑派生结果按 ID 交给[显示注册](../../apps/web/src/lib/scene-renderers.ts)和编辑贡献。确需跨视口传递时仅补通用只读几何输入，不能让 viewer 导入建筑包，也不为显示往 Room 再存一份墙坐标。现有 [2D 注册](../../apps/web/src/lib/scene-renderers.ts#L39-L48)过滤缺少 `floorplan` 的定义，[平面渲染](../../packages/viewer-web/src/renderers/2D-renderer.tsx#L47-L62)缺省时回退单节点计算。注册须接纳显式的宿主几何贡献，区分“已解析为空”和“未提供”，前者绘制零个面且禁止回退。Room 和默认薄面不提供排他摆放体

## 6. 双视口与日夜

- **地面**　确认普通房间即可见默认地板。3D 默认木质完成面，纹理按楼层局部米制坐标平铺，推墙不拉伸木纹，加载失败用主题材质。2D 显示净区淡底。与基础地面或后来的结构板共享可见面，避免重叠闪烁。默认地板不额外生成有厚度的结构板，不能吞掉楼板孔或把上空变成支承
- **标签**　两个视口共用编号、名称、净面积和内部锚点，分别投影。参考 [polylabel 的内部点思路](https://github.com/mapbox/polylabel)，仅为显示复用仍在净区内的稳定点，凹形与带孔区域不能直接取包围盒中心。只显示完整单行标签或色点。色点悬停或键盘聚焦显示详情。标签固定在投影锚点，允许互相重叠，墙体不影响标签可见性，离屏不显示
- **天花**　顶棚下表面朝下，室内仰视为不透明实体效果。编辑俯视时顶部不遮挡房间，也不参与从上方的拾取。可见面、深度、射线和阴影分别核对，不能只设透明度。当前[联动取景](../../packages/viewer-web/src/canvas/use-orbit-navigation.ts#L74-L94)把目标放在楼层面，需验证实际能进房抬头。室内观察临时保留独立 3D 朝向，退出恢复原取景，无需先做完整漫游
- **夜间**　复用 [lighting.tsx](../../packages/viewer-web/src/systems/environment_sys/lighting.tsx#L53-L66) 用太阳高度得到的 `night` 权重，提取为同一环境输入。无大气数据时沿用[当前示例日出日落](../../apps/web/src/lib/daylight-preview.ts)平滑回退。每间有效房间有一盏独立暖光，灯位在净区内部、顶面以下，随边界更新。俯视隐藏顶面仍亮，白天淡出。仅影响本房地面、天花、对应墙侧和室内物件；墙面按区间归属，不能给整面共墙统一加亮
- **照明预算**　首选每房一个逻辑光源，以受光表面的房间归属限制贡献，离镜头远时允许按房间近似着色。若需实时点光，按可见性、室内相机和距离复用有限槽位，交接渐变，替换对应近似光，不能重复叠加。禁用默认逐房点光阴影，单盏点光阴影有[六向绘制成本](https://threejs.org/manual/pages/shadows.html)。仅按距离截断不能解决漏光。预算不足仍须让每间可见房间有光，无法隔离时优先采用局部着色。未来显式灯具接管本房自动光，避免过曝

颜色从 [globals.css](../../apps/web/src/app/globals.css) 的应用 token 或通用主题读取，材料、色点、填充、高亮、暖光和回退均不在组件内硬编码。日夜变化只刷新显示，按需帧在渐变结束后停止

## 7. M6 的门窗接入点

1. 门窗以稳定墙 ID 和沿墙局部距离定位，另有底距、宽高、朝向与开启侧。洞口归宿主，记录来源并区分填充构件。两侧房间由对应墙段与墙侧查询，可有零、一或两间，不要求墙先属于房间
2. 开洞只改变宿主实体和可通行关系，仍保留分室边界。过门石、洞边饰面单独归属，不能让两块地板都覆盖洞口。门开关不改变房间编号和面积
3. 切割以完整洞口区间和必要边距判断。全落入一段则换宿主并换算局部坐标，穿洞、压边、越高、洞口重叠或无法确定方向则拒绝。反向合墙复核世界位置、墙侧、铰链和开启方向。自动收段也用相同保护。弧墙挂载待按内外弧和洞宽验证后开放
4. M5 只准备引用与变更边界。真实门窗、洞网格、实体碰撞许可及门窗删除随 M6 交付。此前延续有挂载保护，不为未来节点加入空 Schema、插件系统或新依赖
