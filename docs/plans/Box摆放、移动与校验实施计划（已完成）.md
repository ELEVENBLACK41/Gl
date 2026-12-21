<!-- 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye -->

# Box 编辑基础实施计划（已完成）

> **摆放、移动与校验已完成**　本次覆盖第 1–4 轮和第 5 轮的吸附、测量。后续整体变换与网格编辑见 [S2 · 从 Box 到可编辑 Block](./构件选择与编辑手柄实施计划（进行中）.md#s2-从-box-到可编辑-block)，复制删除、历史与文件往返见 [M3](./编辑历史与本地持久化实施计划（进行中）.md)。下方未勾选项不计入本专项验收
>
> 本轮联合验收与未通过条件见[文档索引](../README.md#联合验收结果)

## 目标

用 Box 跑通共用的构件编辑流程，覆盖悬停、单选、选中操作条、摆放和移动、空间校验、吸附和测量反馈、修改尺寸、复制删除与撤销。下一种构件通过宿主接入已有的选择、动作和提交流程，并提供自己的数据、显示与约束

历史基线（`72a33db`），Box 卡片已接入摆放预览、确认和 Esc 取消，三维视口已有短点击分发。Box 文档保存楼层局部位置、绕 Y 轴旋转和三个尺寸，以底面中心为锚点。三维构件悬停与选中、移动已有节点、空间规则、历史及 Mesh 编辑待实施。第一轮的浏览器验收继续按下方清单执行。[摆放协调器](../../packages/editor-web/src/tools/placement/use-node-placement.ts) · [Box 数据](../../packages/nodes/src/block/box-schema.ts) · [场景 Store](../../packages/core/src/store/scene-store.ts)

## Pascal 参考与 GL 落点

- Pascal 的 Item 新建和移动共用 `usePlacementCoordinator` 与草稿能力。GL 复用候选落点到提交的流程，新增和移动各自提供提交回调。现有场地工具已经将拖动预览与正式提交分开，可参考它的会话归属和取消行为。[新建工具](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/item/tool.tsx#L12-L45) · [移动工具](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/item/move-tool.tsx#L140-L195) · [GL 场地工具](../../packages/editor-web/src/tools/site/use-site-boundary-drag.ts)
- 按 E-001、E-002、E-005 至 E-007，宿主注入构件能力，编辑会话统一决定输入归属，草稿确认后一次发布。GL 从现有短点击、摆放协调器、渲染映射和 Store 演进。公开编辑契约随实际消费者增加，现有 `NodeDefinition` 继续承载纯数据定义。[Pascal 架构约束](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants) · [GL 文件架构约定](../文件架构约定.md)
- 图 1 对应悬停轮廓，图 2 对应选中轮廓和浮动操作条。固定版本 Pascal 的 Block 操作条确实提供移动、编辑 Mesh、删除。GL 由选中节点当前可用的动作生成一处操作条，首个落地的动作是移动，其他动作在对应轮次接入。[Pascal 选择规则](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/wiki/architecture/selection-managers.md) · [Block 操作条](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx#L3966)
- Pascal 的落地查询接收楼层、候选变换和排除的节点 ID。GL 先用同楼层的 Box 验证这条契约。首版设计时 GL 的 2D 视口只绘制场地轮廓，首版的构件输入和预览放在三维视口。以后平面图绘制构件时，可提供同样的楼层局部落点，接入同一个工具。[空间查询](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/wiki/architecture/spatial-queries.md#canplaceonfloor) · [GL 视口](../../packages/editor-web/src/panels/editor-viewports.tsx)
- 图 3、4 的预览颜色表达落点合法性，三维对齐层绘制虚线、端点和距离标签。GL 从同一候选派生状态色、冲突原因和辅助线，冲突时仍可显示有效的测量参考。吸附按 E-004 借鉴可见模式，确认仍校验最终候选。[摆放预览](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/components/tools/shared/placement-box.tsx#L146-L185) · [三维对齐层](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/components/editor/alignment-3d-guide-layer.tsx#L14-L27) · [吸附模式](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/wiki/architecture/tools.md#L75-L111)
- 图 5 是 Block 的组件级 Mesh 编辑。GL 在 S2 中将现有 Box 演进为 Block，新建和旧场景迁入的对象共用一套拓扑与编辑命令。共用会话处理输入归属，组件选择和几何规则由构件的编辑能力提供。[Mesh 编辑输入归属](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/wiki/architecture/interaction-scope.md#L55-L73)

## 操作与状态

| 操作 | 表现与结果 |
| --- | --- |
| 空闲时悬停构件 | 命中可选对象时显示悬停轮廓，离开后清除。悬停和选中分别记录，选中轮廓优先于同一对象的悬停轮廓 |
| 空闲时主键短点击构件 | 选中命中最近的可选构件，在选中对象上方显示操作条，点画布空白清选。操作条跟随相机与视口尺寸，锚点离开视口后隐藏。按钮点击只派发对应动作 |
| 点击 Box 卡片 | 进入待落点状态，取一次 Box 默认参数。反馈区提示移入三维视口，正式文档保留操作前的快照 |
| 指针进入三维视口 | 使用当前相机和楼层参考投射到水平面。拿到落点后，Box 的底面中心跟随指针，预览使用与正式 Box 相同的尺寸和锚点 |
| 摆放或移动时主键短点击三维视口 | 用本次点击重算落点，按最新快照校验。合法时提交一次，成功后退出工具 |
| 离开三维视口或切到单 2D | 清空候选和预览，工具回到待落点。单 2D 可用现有视口按钮切回 3D，Split 从三维一侧摆放 |
| 收起 Build 或改变视口大小 | 保留当前工具。下一次指针移动或确认按新画布范围计算落点 |
| Esc、切换工具、切换楼层或结束编辑会话 | 结束当前操作并清理草稿与反馈。场景保留上一次正式提交的结果 |
| 选中已有 Box 后点击「移动」 | 进入同一个摆放流程。存在候选时，用预览呈现这个 Box 的新位置。确认更新原 ID 的位置，取消恢复原位显示 |

三维输入适配在同一视口内判断主键按下、移动和释放，沿用现有场地选边的 4 像素阈值。只要手势曾超过阈值，本次就交给相机导航，回拖到起点也算拖动。正在拖场地时从现有草稿状态派生 Box 卡片的禁用状态，松手提交场地改动或按 Esc 取消后可进入摆放。摆放激活后，二维和三维的场地编辑输入让给当前工具，场地轮廓继续显示。[场地选边](../../packages/viewer-web/src/canvas/plan-edge-overlay.tsx) · [场地指针手势](../../packages/viewer-web/src/interaction/use-plan-pointer-drag.ts)

编辑会话优先把输入交给当前活动工具。空闲时按同一次视口拾取的最近可交互命中分发，场地边与其手柄重叠时沿用手柄优先。工具接管时，保留操作目标 ID，清掉悬停并隐藏普通操作条。移动结束后原节点仍可被选中。删除后清除失效 ID，楼层切换和会话结束时一起清理选中、候选和辅助显示

场地和楼层各用自己的参考系。Viewer 用楼栋变换和楼层标高定位当前水平面，世界命中点经现有 `worldToPlan` 换算为局部 `[x, z]`。新增投影到楼层水平面，保存 `[x, 0, z]`。移动把投影面抬到原 Box 的底面高度，保留其局部 Y、尺寸、旋转和父级。预览与正式渲染都在同一楼层变换下绘制，Box 的半高偏移由显示层处理一次。[平面参考](../../packages/viewer-web/src/canvas/plan-reference.ts) · [现有屏幕投影](../../packages/viewer-web/src/canvas/plan-drag-handle.tsx) · [Box 显示](../../packages/nodes/src/block/render.tsx)

## 包职责

| 位置 | 职责 |
| --- | --- |
| `packages/viewer-web/src/canvas/`、`renderers/` | 提供楼层局部落点、对象到节点 ID 的映射、对象包围范围与屏幕投影。轮廓、线和手柄接收视口输入和显示参数，场地与构件复用短点击和投影计算 |
| `packages/editor-web/src/tools/placement/` | `useNodePlacement` 维护新建和移动的候选、确认与取消，两侧从同一份候选派生预览。工具切换与输入归属由 [工具会话](../../packages/editor-web/src/tools/use-tool-session.ts) 协调 |
| `packages/editor-web/src/selection/`、`panels/` | 根据命中维护会话中的悬停和选中，按当前可用动作显示一处浮动操作条。视口中的共用反馈区呈现当前工具提示或失败原因 |
| `packages/nodes/src/block/` | Box 的创建、显示、尺寸语义和落地占用体。预览复用已有几何和锚点。S2 在此维护长方体初始拓扑和编辑规则，尺寸、轮廓与占用体均从拓扑派生 |
| `apps/web/src/components/editor-session.tsx`、`apps/web/src/lib/` | 宿主组装工具、楼层参考、渲染与领域贡献，并把提交交给当前 Store。应用专用高亮和状态色从根样式 token 读取后传入视口 |
| `packages/core/src/store/` | 管理正式文档与历史。现有 `addNode` 和 `updateNode` 通过 `validateSceneDocument` 校验候选文档，成功后发布一次不可变快照 |
| `packages/core/src/placement/` | 通过 `NodeDefinition` 读取构件提供的楼层局部占用体，共用同层碰撞查询 |
| `packages/core/src/spatial/` | 计算网格吸附、对齐偏移、辅助线和占用体相交结果 |

构件的创建和校验入口由 Web 宿主注入，`editor-web` 依赖公开的通用接口。新增文件按独立职责确定，优先在现有工具、视口、注册和构件目录中落地。只有跨包调用才加导出。[GL 文件架构约定](../文件架构约定.md) · [ADR 0003](../decisions/0003-campus-editor-architecture.md)

复用边界以实际操作为准。家具可以提供落地和移动能力，墙提供端点、厚度与门窗宿主规则，楼栋提供自身变换与子节点关系规则。它们都能使用同一份选择和操作条、草稿生命周期与提交入口。涉及宿主或多节点联动的操作，由领域计算完整候选变更后交给 Store 原子校验发布。纯空间计算或编辑编排出现独立消费者时，再按 ADR 评估 `spatial` 与 `editor-core` 的抽取时机

## 共用反馈与校验

### 共用的视口反馈

构件卡片把用户选择交给工具，视口用一处 `role="status"` 展示提示。待落点显示操作指引，候选被阻止时显示具体原因，提交被拒绝时保留草稿供调整。提示从候选状态与提交回执得出。落点变化或退出操作时清理该次失败，提示文案变化时才更新播报

宿主将 Store 回执转成这次操作的一条反馈。`addNode` 拒绝时可使用回执里的可读校验原因。第三轮的 `updateNode` 返回 `false` 时提示「未能完成移动，请调整落点或按 Esc 取消」。构件只提供自身参数、预览和规则。视口用现有主题 token 显示反馈，遇到另一个实际复用它的位置再提炼通用组件

预览按当前规则的结果显示。无落点收起预览，有落点且规则尚未接入时保持中性，通过后显示绿色线框或底面，阻止时显示红色并给出文字原因。正式对象的材质继续由节点参数驱动，轮廓与草稿状态色在显示层表达

### 第一轮就接入的检查

1. 指针适配返回当前楼层的有效落点，平行于楼层或没有交点时回到待落点。命中后用普通半透明预览表示即将放在哪里
2. 主键短点击使用本次指针坐标重算落点。宿主以最新场景的活动楼层构造新增候选，交给 `addNode` 执行字段、ID 和关系校验
3. 连续指针输入只更新预览。为一次摆放取一次 Box 尺寸、朝向和锚点参数，指针移动只改候选位置。右键和相机拖动走原有导航

### 第四轮接入的空间规则

- 查询读取通过 `NodeDefinition.getFloorPlacementVolume` 提供的占用体，比较候选与同楼层的参与节点。移动时按原节点 ID 排除自身。公共算法用底面中心和尺寸算楼层局部的 XZ 占地与 Y 高度区间。三个轴都有超过接触容差的重叠才拦截，默认朝向的 Box 贴面、贴边或贴角均通过。接触容差取 `1e-6 m` 吸收坐标计算的浮点误差
- 楼层局部 AABB 负责粗筛和对齐。对绕 Y 轴旋转的占用体，SAT 继续检查两块矩形各自的长宽轴，沿用相同接触容差。仅当任一构件显式声明占用体为近似形状时，冲突提示写「包围盒重叠」
- 同一规则用于预览和确认。确认使用最新快照，在调用 Store 前同步重算。返回第一个冲突即可给出提示并阻止提交。以后有楼层可摆放轮廓和对应业务规则时，用同一个校验入口检查占地范围。当前 `Site.boundary` 表达场地外环，Box 是首个接入公共占用体契约的正式构件
- 空间规则约束本次新增或移动的候选。过去用侧栏重复点出的重叠 Box 仍能载入和修整，移动到合法位置即可提交。文档关系继续走现有的 `validateSceneDocument`，楼层归属由已注册的 Box 定义校验。[Box 归属约束](../../packages/nodes/src/block/definition.ts) · [文档校验](../../packages/core/src/validation/scene-document.ts) · [实施规划 M3 与 M4](../Pascal类3D编辑器-从零到完整项目实施规划.md)

## 实施轮次与验收

以下按最初实施顺序保留回归场景。前四轮已有实现，未勾选的交互场景待实测

### 第一轮 · 新建 Box 跟随、确认和取消

场地拖动和 Box 摆放已使用共用的屏幕投影。摆放使用中性半透明预览，复用 Box 的底面锚点

| 已接入范围 | 工作 |
| --- | --- |
| `packages/viewer-web/src/canvas/` 的 `plan-pointer-projection.ts`、`plan-drag-handle.tsx`、`scene-pointer-events.ts`、`3D-viewer.tsx`，以及 `interaction/short-click.ts` | 共用射线投影，Viewer 提供视口内落点和短点击 |
| 新增 `packages/editor-web/src/tools/placement/use-node-placement.ts`、`3D-placement-preview.tsx`，修改该包的 `src/index.ts` 和 `src/panels/editor-viewports.tsx` | 对宿主提供构件工具，视口呈现一处反馈，预览订阅候选 |
| `packages/editor-web/src/tools/site/use-site-boundary-drag.ts`、`apps/web/src/components/editor-session.tsx` 和 `build-palette.tsx` | 用场地工具现有草稿和摆放状态决定输入归属。宿主组装卡片激活、Box 默认参数与正式提交 |
| `packages/nodes/src/block/render.tsx` | 同一绘制入口接收预览所需的透明度和拾取设置，复用底面锚点 |

- [x] 点卡片后正式场景节点数不变。移动鼠标可以预览，点击非原点落下一个 Box，输出坐标是当前楼层的局部坐标
- [x] Esc 清空草稿。离开视口或切到单 2D 后回到待落点。收起 Build 后还能从 Split 的三维侧摆放
- [x] 拖相机回到按下的位置再松手，发布次数为零。场地拖动期间 Box 卡片禁用，摆放期间场地边角点让出编辑输入
- [x] 临时给楼栋设置平移、旋转并改变楼层标高，预览与确认后的底面落点一致。退出工具后可继续拖场地
- [x] 一次有效点击只发布一次。提交失败时共用反馈区显示原因，正式快照保持原样

### 第二轮 · 三维悬停和单选

在 `viewer-web` 的节点渲染根建立稳定 ID 的命中映射，子 Mesh 命中回到同一文档节点。沿用现有事件管理器分发悬停、短点击和空白点击。`editor-web/src/selection/` 管理 `hoveredNodeId` 和 `selectedNodeId`。同一轮廓绘制入口接收这两种状态，宿主从根样式 token 提供颜色

候选范围是 `viewer-web` 现有场景渲染与输入入口、`editor-web` 的选择状态和公开入口、`apps/web` 的编辑会话和根样式。Box 显示入口按通用高亮参数的实际接入需要修改

- [x] 悬停显示轮廓，移出清掉悬停。短点击显示选中轮廓，点空白清选。两个 Box 前后遮挡时选中靠前的可选节点
- [x] 使用临时多子 Mesh 样本验证各子 Mesh 都归同一 ID。侧栏、相机手势和场地手柄分别接收自己的输入，分屏及收放侧栏后仍能准确点选
- [x] 悬停与选中产生零次 Store 发布。摆放时指针经过已放置的 Box 继续驱动草稿，普通悬停轮廓保持隐藏。场地选边及顶点拖动通过回归验收

### 第三轮 · 浮动操作条与移动已有 Box

从选中 ID 与 `NodeDefinition.movable` 生成操作条，首个动作为「移动」。声明 `movable: "floor"` 并提供楼层占用体的构件共用默认工具。由 `viewer-web` 提供三维对象的投影锚点，`editor-web` 在视口叠层放置操作条。使用 `ui-web` 的通用按钮，图标按钮有可读名称。点击后进入第一轮的摆放协调器，从同一渲染映射取得半透明模型，候选预览接管原位置显示，确认时向 `updateNode` 提交位置

主要落点是 `packages/editor-web/src/tools/`、`packages/editor-web/src/panels/` 和 `apps/web/src/components/editor-session.tsx`。默认工具按原构件的楼层局部 Y 高度取得落点，确认只更新 XZ。宿主按最新快照检查碰撞，公用的移动策略再核对源节点的楼层、位置和占用体。[默认楼层移动](../../packages/editor-web/src/tools/placement/floor-node-move.ts)

- [x] 操作条跟随对象，在相机转动和侧栏展开后仍与对象对齐。点击操作条只启动移动，下一次画布短点击才确认；工具运行时隐藏操作条
- [x] 选择一个 Box，移动到另一位置并确认，节点数量和 ID 一致，只有位置变化。[移动回归（已完成）](../../apps/web/e2e/editor.spec.ts)
- [x] 移动中按 Esc，Box 回到原位，正式快照保持原样。再次移动能走完整流程
- [x] 新建和移动实际使用同一套落点计算、取消和视口反馈

### 第四轮 · 同层 Box 空间校验

通过 `@gl/core` 的 `checkFloorPlacement` 提供纯数据判定，Box 在节点定义里声明占用体。宿主将同一个节点注册表交给场景 Store 和碰撞查询，新建和移动沿用共用的摆放协调器。[公共查询](../../packages/core/src/placement/check-floor-placement.ts) · [Box 节点定义](../../packages/nodes/src/block/definition.ts)

- [x] 两个同层 Box 重叠时拦截，贴边、贴角和分离时可提交。用具有不同尺寸的 Box 验证底面与高度区间
- [x] 旋转 Box 的 AABB 相交但实体分离时允许摆放，贴边和贴角允许摆放，实际穿透超过容差时拦截
- [x] 已通过规则的候选显示绿色，冲突显示红色及原因，预览和确认走同一规则。浮动操作条、预览轮廓与底面叠层各自按当前工具状态更新
- [x] 移动排除自身，另一个 Box 仍参与校验。异层 Box 及高度不重叠的 Box 不挡住本次落点
- [x] 预览后用临时验证数据改变场景，再点击确认，按最新快照决定结果。失败和取消均产生零次发布
- [x] 用原点叠放的旧数据打开场景，可以将其中一个 Box 移到合法位置

### 第五轮起 · 吸附与测量、参数编辑、复制删除和历史

分项验收沿用下表，执行先后统一见[近期执行顺序](../README.md#近期执行顺序)。入口沿用现有操作栏与工具会话

| 切片 | 交付与验收 |
| --- | --- |
| 吸附与对齐距离 | 按 Pascal Block 的规则让新建和移动共用网格、对齐线和关闭吸附三种模式。匹配到附近构件时，辅助线标注两端的间距。预览和确认都校验应用模式后的落点，冲突时仍可显示有效的参考线 |
| 一步撤销与重做 | Store 记录正式操作。一次新建或移动对应一步历史，撤销与重做各发布一次，撤销后再提交会截断 redo。连续预览、取消与失败各产生零条记录 |
| 复制和删除 | 浮动操作条按能力接入删除，复制用现有摆放工具生成新 ID 的候选，确认前可取消。首版删除单个 Box 时核对引用和子节点，复杂联动由对应领域提供原子操作。移动、复制、删除都能各自一步撤销和重做 |
| 整体变换 | [S2-5、S2-6](./构件选择与编辑手柄实施计划（进行中）.md#s2-从-box-到可编辑-block) 完善对象操作栏和底部移动、旋转手柄。旋转时显示圆环与角度，按住 Alt 临时解除角度吸附，松开恢复，仍需复核碰撞 |
| 网格编辑 | S2-7 点击「编辑网格」后进入点边面选择，S2-8、S2-9 用 Gizmo 移动、旋转和缩放组件。原单轴改宽归入 S2-8，移动侧面时对侧和局部原点固定。S2-10 做单面挤出，S2-11 联合验收 |
| 本地文件回环 | H5 用手动 JSON 往返验证 Block，门窗复查后由 H6 补本地项目重开。重开后保留放置变换、拓扑和组件 ID，原件与副本可独立选面编辑，加载复用 `validateSceneDocument` |

#### 摆放与移动的吸附模式

摆放和移动默认使用 `0.5 m` 网格，视口控件与轻按 Shift 共用模式切换，轻按 Ctrl 或点步长按钮轮换网格间距。工具会话记录当前设置，切换后用同一个原始落点重算预览。[共享摆放协调器](../../packages/editor-web/src/tools/placement/use-node-placement.ts) · [网格计算](../../packages/core/src/spatial/snapping/grid-snapping.ts)

Pascal 的 Block 声明结构类吸附，整体摆放与移动使用默认开启网格的 `polygon` 上下文。GL 的 Box 用这组模式做首版，后续家具可按 Pascal 的 `item` 上下文默认使用对齐线。宿主注入构件的吸附能力和参考面，编辑会话按操作上下文保存模式，新建和移动由同一协调器读取。Viewer 根据传入的楼层参考、格距与辅助线数据绘制。[Pascal Block 定义](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/definition.ts#L66-L78) · [默认模式](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/snapping-mode.ts#L80-L94) · [交互上下文与快捷键](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/wiki/architecture/interaction-scope.md#L128-L152)

- **网格**是默认模式。以活动楼层局部原点和 XZ 轴为基准，将 Box 的底面中心对齐到最近的格点。步长默认 `0.5 m`，轻按 Ctrl 按 `0.5 m → 0.25 m → 0.1 m → 0.05 m` 循环。例如半米网格下 `[1.26, -0.74]` 落到 `[1.5, -0.5]`。[Pascal 步长设置](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/store/use-editor.tsx#L620-L645)
- **对齐线**使用同楼层构件的 XZ 占地包围盒角点，移动时排除自身。每轴筛选偏差在 `0.08 m` 内的角点对，优先选另一轴间距最小的一对，同距再比较吸附轴偏差。候选沿匹配轴贴齐，虚线连接匹配角点并标注间距。超出阈值时该轴跟随指针。以后由墙、楼板等提供各自的对齐锚点。[Pascal 占地角点](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/services/alignment-anchors.ts#L114-L127) · [匹配与距离](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/services/alignment.ts#L165-L250) · [摆放的对齐阈值](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/shared/floor-placement.ts#L13)
- **关闭吸附**时直接使用楼层投影落点。网格和关闭吸附模式下，匹配到的对齐线也可作为测量参考。视口显示当前模式和网格步长，点击模式控件或轻按 Shift 按「网格 → 对齐线 → 关闭吸附」循环。退出工具时清理辅助线。[Pascal 模式分派](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/lib/snapping-mode.ts#L27-L48) · [辅助线的显示条件](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/store/use-editor.tsx#L1742-L1754)

**三维距离辅助线。** 在活动楼层上用蓝紫色虚线连接候选占用体与参考构件各自轴对齐包围盒的 XZ 角点，两端用绿色圆点标出，线中点显示米制距离，保留两位小数。对齐线模式显示吸附后的角点距离，网格与关闭吸附模式显示实际预览位置上的参考距离。每轴最多一条，重合端点省略距离标签。碰撞时保留有效测量线，松手确认、Esc、移出 3D 视口或切到单 2D 时随草稿清理。参考图的 `80"` 是英寸，GL 随当前文档使用米制

**实现落点。** `core` 的公共查询从同一份快照派生同层占用体，复用包围盒做对齐和碰撞。所有坐标使用 GL 的楼层局部 XZ，Viewer 使用同一楼层参考将虚线和圆点变换到世界坐标，距离标签沿用现有视口浮层。新增构件通过注册定义提供占用体即可参与，工具和视口沿用同一条链路。[对齐匹配](../../packages/core/src/spatial/alignment/floor-alignment.ts) · [三维辅助线](../../packages/viewer-web/src/renderers/3D-alignment-guides.tsx) · [Pascal 三维辅助线](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/components/editor/alignment-3d-guide-layer.tsx#L12-L28)

- [x] 在新建和移动中切换三种模式。用平移并旋转过的楼栋确认格线、草稿和正式位置一致，用不同尺寸的 Box 验证按角点对齐及单轴吸附，关闭吸附时按指针落点摆放
- [x] 三种模式都用本次点击和最新场景计算确认候选，再执行同层空间校验。测试原始落点合法、吸附后重叠时显示红色和原因并阻止确认。切换模式和 Esc 取消产生零次发布
- [x] 测量同层构件的角点间距，验证虚线、圆点和标签随预览移动，碰撞时保持可读，确认和取消后清空

### 2026-12-14 基础验收记录

| 场景 | 核验结果 |
| --- | --- |
| 单 3D、单 2D、分屏 | 三种布局各新增、移动一次，分别只有两次正式发布。原 Box 的 ID 与 0.7 m 底面高度保持不变。原位确认、重叠、Esc 不发布，重试可成功。收起 Build 后仍可从三维侧新增 |
| 选择与输入 | 前后两个 Box 选中前景。操作条随视角和侧栏变化保持水平对齐。拖相机后回到按下点再松手不提交。拖场地时 Box 卡片禁用，摆放时场地手柄撤下。多子网格命中见[双视口专项](./双视口同步、楼层与遮挡高亮实施计划（部分通过）.md#实测通过范围) |
| 同层占用 | 不同尺寸、贴面、贴角、上下相接、异层、排除移动原件和保留其他障碍均符合预期。旋转 45° 的 4 × 1 × 1 m Box 局部偏移 `[4,1]` 可贴角，`[3.999,0.999]` 被拒。旧文档两 Box 同在原点，选中其中一个可移动到空位 |
| 网格、对齐线、关闭吸附 | 楼栋平移并旋转后，新建与移动共用三种模式。单轴匹配只改 X，双轴匹配从 `[1.54,1.04]` 到 `[1.5,1]`。关闭吸附后按最终点击投影提交。两侧均读到同一条 1.50 m 标注 |
| 吸附后复核 | 已有 Box 中心 X 为 1.02 m，候选 X 为 2.10 m，两者宽均为 1 m。关闭吸附时净距 0.08 m 可放，切到 0.5 m 网格后 X 为 2 m，穿入 0.02 m 被拦截。三种模式均在预览后插入障碍，除插入障碍本身外，失败点击、切档及取消零发布 |

### 后续专项 · 自由 Mesh 编辑

Pascal 的 Block 有顶点、边和面选择、组件移动/旋转/缩放，`Operations` 按选择提供挤出、内插、环切、合并、溶解、倒角等操作。「更多」里有全选、反选、清选、X-ray 与删除组件。对勾退出编辑模式，每条已确认命令独立提交。GL 先完成整体旋转、组件选择和变换，再用长方体初始网格验证单面挤出。[Pascal 编辑工具条和命令](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx#L3767-L3958) · [Pascal Block 数据](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/schema/nodes/block.ts#L249-L263)

- [S2 的迁移约定](./构件选择与编辑手柄实施计划（进行中）.md#s2-从-box-到可编辑-block)沿用现有 Box 的节点身份。旧尺寸经校验生成初始拓扑后移除 `size`，保留节点 ID、父级、放置变换、颜色与扩展字段。显示网格、拾取映射和空间占用都从拓扑派生
- 普通选中 Block 只显示对象操作栏和底部整体手柄。点击「编辑网格」后隐藏并停用整体手柄，切换到网格操作栏。选中点、边或面并激活变换工具后才显示三轴 Gizmo。悬停、空选择和退出编辑时均不可拾取 Gizmo
- [ ] S2-7 至 S2-9 验证两套手柄互斥。轴向与平面移动、组件旋转和缩放均有可提交样例。Esc 先取消当前手势，对勾退出并恢复整体手柄，未提交的草稿不发布
- [ ] S2-10、S2-11 验证连续挤出得到 L 形，凹口可放置小 Box。每次确认只发布一次，JSON 往返后仍可按 ID 选中新增面
- [ ] M3 分段验证整体变换、组件变换和每次挤出可独立撤销与重做，复制后修改副本不影响原件，H5 手动导入及 H6 本地重开后分别可继续选面编辑
- [ ] 内插、环切、倒角等命令另轮验收。墙、门窗和楼栋继续从各自领域提供端点、宿主或整体变换能力，共用选择、工具会话和提交机制

## 逐轮检查

每轮先核对该轮文件和 Pascal 的对应实现，修改后对照架构约定检查 diff。给接入同一摆放流程的构件复用工具、反馈和提交路径。每个新增判断对应一个可复现的输入、校验规则或反馈行为。字段与关系交给已有校验，预期的空落点由工具状态表达

针对真实入口做类型检查和 `/editor` 浏览器验收。需要订阅计数或构造场景样本时使用一次性验证代码，验收后清理
