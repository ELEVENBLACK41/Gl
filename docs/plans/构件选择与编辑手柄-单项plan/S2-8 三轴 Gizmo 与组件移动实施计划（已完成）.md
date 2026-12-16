<!-- 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye -->

# S2-8 三轴 Gizmo 与组件移动实施计划

**状态　已完成 · 2026-12-16**　S2-8a～h 全部通过，返回[构件选择与编辑手柄主计划](../构件选择与编辑手柄实施计划（进行中）.md#s2-从-box-到可编辑-block)推进 S2-9

**用户验收主线**　选中 Block → 编辑网格 → 在 3D 选中右侧面 → 沿局部 +X 拖动 1 m → 两侧看到宽度从 2 m 变为 3 m → 松手提交一次 → 再拖顶面改高，按 Esc 恢复。整个过程保持节点原点、对侧位置、拓扑连接和组件 ID 稳定

| 交付节点 | 步骤 | 到此可以验证 |
| --- | --- | --- |
| 手柄可用 | a～c | 正确定位、显示、悬停和捕获，尚不改形状 |
| 移动可计算 | d～f | 轴向和平面位移可复算，点、边、面命令能独立给出候选或诊断 |
| 编辑可提交 | g～h | 双视口预览、空间复核、取消和正式提交形成完整流程 |

每步开始前按[文件架构约定](../../文件架构约定.md)核对目标目录、公开入口和实际 diff。下文列的是职责落点和复用依据，具体改动文件在该步开工时确定。每步结束后记录用例、结果、遗留项和 GPT-6.2 Sol High 独立只读 CR 结论。未通过的步骤保持未勾选

## 已有边界与设计选择

- **入口与状态**　复用[节点操作插件](../../../apps/web/src/lib/node-actions.tsx)和[网格会话](../../../packages/editor-web/src/tools/use-tool-session.ts)。本期建议网格模式默认激活移动工具，组件空选时没有手柄。现有点、边、面是选择方式，移动是作用于选择的操作。组件移动不调用整件移动命令
- **视口**　Gizmo 只在 3D 显示和拾取。单 2D 从「编辑网格」切入 3D，分屏只有一处 3D 操作栏。2D 可取景并显示候选投影，不新增组件拾取。高度单独变化时平面轮廓可以不变，距离提示仍要更新
- **坐标**　建议首版采用 Block 局部轴，Y 向上，米制。世界取点经过楼层和构件的逆变换回到局部空间。显示网格为精度所做的居中补偿只应用一次。手柄锚点、派生几何中心和节点放置原点各有用途，不能互相覆盖
- **数据**　拖动会话保留源节点、所在楼层、组件种类与 ID、约束、起始取点和当前候选。位移始终相对按下时计算。正式修改只更新 `topology.vertices` 中受影响的坐标，保留扩展字段。手柄、相机、射线、悬停和草稿不入文档
- **几何**　按[主计划的形状扩展条件](../构件选择与编辑手柄实施计划（进行中）.md#s2-从-box-到可编辑-block)先验证当前支持的实体。每种新增形状须同时具备实体校验、三角化、投影和真实占用规则。不能通过静默拆面、连带移动未选顶点或只检查包围盒让无效候选通过

### 参考源码与取舍

以 [ADR 0003](../../decisions/0003-campus-editor-architecture.md) 固定的 Pascal 提交 [16b7d23](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants) 为准

| 参考 | GL 采用的边界 |
| --- | --- |
| E-001、E-002，[Block 选择扩展](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/definition.ts#L137-L155) | 宿主按节点类型安装操作，nodes 负责组件含义，viewer-web 负责相机与拾取，core 不依赖具体构件 |
| E-005～007，[手柄组装](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx#L3649-L3694)与[拖动计算](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx#L2287-L2368) | 借鉴局部锚点、轴参数差和约束平面求交。GL 在 editor-web 维护一份草稿，3D 输入、两侧消费，正式 Store 只接收确认结果 |
| [组件平移命令](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/commands.ts#L953-L984) | 按 ID 展开并去重共享顶点，返回新拓扑与选择。GL 复用自己的实体校验和楼层碰撞规则 |
| 仓库已安装的 Three.js `examples/jsm/controls/TransformControls.js` 中的 `pointerDown`、`pointerMove` | 参考起点快照和轴锁定。它默认写入目标 Object3D 的变换，GL 需要局部顶点命令和正式提交复核，故建议复用现有指针链路，自行实现移动手柄，无新增依赖计划 |

## 八步实施与验收

### S2-8a　选择解析与锚点

- [x] **交付**　从当前节点 ID、组件种类和组件 ID 解析唯一顶点集合及局部锚点。点取自身，边取中点，面取面环去重顶点的算术平均。凹面平均点可能落在轮廓外，保留确定性，不把它当作面内命中依据
- **落点**　[Block 拓扑](../../../packages/nodes/src/block/topology.ts)提供数据。选择解析由 nodes 的 Block 领域提供纯函数，供手柄和后续变换命令共用。[宿主插件](../../../apps/web/src/lib/node-actions.tsx)按能力接入，[工具会话](../../../packages/editor-web/src/tools/use-tool-session.ts)继续持有选择
- **验收**　2 m 立方体的 `t2`、`vertical-2`、`side-1` 锚点依次为 `[1,2,1]`、`[1,1,1]`、`[1,1,0]`。重排顶点表后结果不变。空选、ID 已删除、种类不匹配或目标已切换时无锚点。同时给出可执行方向的判定依据。当前实体规则下，整块顶面可沿 Y 改高，默认长方体单角点没有合法的非零单点平移，保留选中反馈并解释限制；分片顶面内部点可沿 XZ 移动。仅在拖动后才能判断的越界或碰撞交给 f、g。此次不绘制手柄、不写 Store

### S2-8b　三轴与平面手柄显示

- [x] **交付**　点、边、面有效选择均显示三根箭头、三个平面柄、三个缩放点和三段旋转弧，悬停单独变黄。有效选择可按下任一手柄，候选变形和提交时再判断实体是否合法。手柄跟随局部锚点和方向，世界尺寸固定，随构件一起投影缩放。轴色、悬停色和激活色从根主题读取
- **落点**　[3D 编辑层](../../../packages/editor-web/src/viewports/3D-editor.tsx)负责是否挂载，viewer-web 处理世界变换和投影，参考[组件标记](../../../packages/viewer-web/src/renderers/mesh-components.tsx)与[楼层变换](../../../packages/viewer-web/src/canvas/plan-reference.ts)。可见几何和悬停范围分离，本步只显示和悬停，不提交变换
- **验收**　普通选中、网格空选、退出编辑和切层时均不显示。切换组件后锚点立即变化。楼层标高 4 m、节点局部 Y 为 0.5 m 时，2 m 高顶面的世界高度为 6.5 m（楼栋基准 Y 为 0）。节点旋转 90° 后局部 +X 指向楼层 −Z。近远取景和分屏切换后尺寸可读

### S2-8c　拾取、输入互斥与取消

- [x] **交付**　逐个验证六种平移、三种旋转和三种缩放的命中、悬停和激活反馈。按下时记录唯一指针、操作与源选择，暂停相机和组件拾取。点、边、面均开放全部手柄，未命中时交还原有输入
- **落点**　复用[三维事件分发](../../../packages/viewer-web/src/canvas/scene-pointer-events.ts)、[组件拾取](../../../packages/viewer-web/src/renderers/mesh-picking.ts)和[指针捕获](../../../packages/viewer-web/src/interaction/use-plan-pointer-drag.ts)已有的生命周期。现有平面拖动只返回二维坐标，按需提取通用捕获逻辑，三维求交保留独立输入。网格会话按「取消拖动 → 清组件 → 退出编辑」统一分派 Esc，避免直接叠加两个 window 监听器，让一次按键同时清选和取消
- **验收**　悬停不改变选择。重叠处手柄优先，按住拖动不转相机、不穿选背后组件，松手不触发额外短点击。Esc、失焦、取消、捕获丢失、卸载均释放一次。已选组件拖动时第一次 Esc 只取消拖动并保留组件。切换组件种类、清选、换目标、切层或切回单 2D 时通过同一取消入口释放捕获。无手柄时原拾取和相机行为正常，全程零发布

### S2-8d　单轴位移求解

- [x] **交付**　按下时固定世界锚点与轴方向，求指针射线沿该轴的最近参数。当前参数减起始参数，转换为 Block 局部位移，只保留活动轴。提供有符号距离反馈
- **落点**　相机射线和退化判断归 viewer-web，工具会话保存初始参数与约束。沿用[屏幕线段计算](../../../packages/viewer-web/src/canvas/screen-segment.ts)的投影约定，区分像素距离与米制位移
- **验收**　三轴正反向、偏心抓取、旋转节点和非零楼层均通过。一次拖 1 m 与多帧拖至同一终点的结果一致，原地按下为零。视线近乎平行于轴时禁用不稳定输入，不能跳变或输出非有限值。无效释放不提交上一次有效结果

### S2-8e　平面位移与距离反馈

- [x] **交付**　以锚点和锁定轴构造约束平面。当前交点减初始交点，换回局部空间后把法向分量置零。与单轴共用位移、单位和距离显示
- **落点**　viewer-web 处理射线和平面交点，editor-web 持有原始与最终位移。建议先验自由移动，再复用[吸附档位](../../../packages/editor-web/src/tools/snapping/snapping-shortcuts.ts)验证按位移吸附。仅活动分量参与取整，Alt 临时释放步进，不能关闭碰撞。组件步长属于本专项建议，实施时与整件网格偏好核对
- **验收**　输入 `[1,2,3]` 的局部原始位移，XY、XZ、YZ 分别得到 `[1,2,0]`、`[1,0,3]`、`[0,2,3]`。平行射线、相机背后交点和无交点均不可确认。启用步进时复验负位移、离网起点、拖回原点及静止切换 Alt

### S2-8f　点边面平移命令与实体校验

- [x] **交付**　用 a 的顶点集合与 d/e 的最终局部位移，从源拓扑生成独立候选。共享顶点只更新一次，面环顺序、组件 ID、未选顶点和节点放置变换不变。失败返回组件路径及原因
- **落点**　命令归 [nodes/block](../../../packages/nodes/src/block/)，复用 [validateBlockPrism](../../../packages/nodes/src/block/validate-block-prism.ts) 及其连接与朝向检查。正式解析走 [BlockNodeSchema](../../../packages/nodes/src/block/schema.ts)。不在 Schema 里遍历文档，也不把手柄规则塞进渲染器
- **验收**　下表的点、边、面均有成功与拒绝样例。先验证命令无输入突变和无累计误差，再验证 [三角化及面映射](../../../packages/nodes/src/block/geometry.ts)、[平面与占用](../../../packages/nodes/src/block/plan.tsx) 一致。某个合法目标若需要新实体表达，须在本步列出缺口、补齐对应规则并单独复验，不能把全部点移动拒绝后标成完成

### S2-8g　共享预览与空间复核

- [x] **交付**　从同一候选同步更新 3D 实体、锚点、位移提示和 2D 投影。无效拓扑不送入实体渲染，保留可显示的原件并标出失败原因；几何有效但碰撞时可显示冲突候选，禁止确认
- **落点**　参考[摆放草稿](../../../packages/editor-web/src/tools/placement/use-node-placement.ts)的订阅方式与[二维](../../../packages/editor-web/src/tools/placement/2D-placement-preview.tsx)、[三维预览](../../../packages/editor-web/src/tools/placement/3D-placement-preview.tsx)的显示分工。组件变形需要从候选拓扑重建几何，不能只对初始网格平移。由[宿主](../../../apps/web/src/components/editor-session.tsx)将[活动层显示列表](../../../apps/web/src/lib/scene-levels.ts)中的原件按同一 ID 替换为候选，保留 3D 手柄与捕获。整件摆放继续使用 `hiddenNodeId`。复用 [checkFloorPlacement](../../../packages/core/src/placement/check-floor-placement.ts) 排除原件，并检查最新邻居与正式墙角
- **验收**　原宽 2 m 侧面外移 1 m，两侧宽度同步变成 3 m。改高时只变高度和占用。贴墙允许，超过接触容差的穿入拒绝；异层或竖向分离不误拦。拖动任意帧，正式快照引用及发布计数均不变。有效实体候选在两侧各显示一份，无双影或重合面闪烁。拓扑无效时恢复原件，取消后两侧恢复，反复拖动不堆积临时几何

### S2-8h　正式提交与联合验收

- [x] **交付**　用松手位置重新求解最终参数，先核对当前手势、移动工具、选择种类和组件 ID，再从最新快照核对节点、源拓扑、放置变换、活动楼层和邻居。按相同命令与占用规则复算，通过后一次提交。保持有效组件选择，未提交草稿可完整取消
- **落点**　[宿主命令](../../../apps/web/src/lib/editor-operations.ts)负责复核，[场景 Store](../../../packages/core/src/store/scene-store.ts)负责经 [validateSceneDocument](../../../packages/core/src/validation/scene-document.ts) 校验并发布。组件命令不可绕过宿主直写 Store。记录一次确认边界，历史本身留给 M3
- **验收**　有效确认发布一次，等值、取消、校验失败、源数据过期均零次。按下后仅改拓扑 ID 且保持包围盒不变也要拒绝。邻居改变时复核最新碰撞。拖动中用键盘切换点边面模式或清选，再松开原指针必须零发布。Esc 取消拖动并保留选择，再按清选择，再按退出；对勾取消未提交草稿并退出。复验单 3D、分屏、单 2D 切入、换层、目标删除和 JSON 往返，重载后可按原 ID 再次选中

## 数值回归与形状边界

基准为 `createBoxTopology([2,2,2])`，节点未旋转，局部底面中心为零。下列六项于 2026-12-15 使用当前构建产物在内存中修改样例副本并调用 `validateBlockPrism`。表中为开工前的实体校验基线，正式命令、交互和发布结果见验收记录

| 选择与位移（米） | 现有实体校验实测 | f～h 验收要点 |
| --- | --- | --- |
| 正 X 面 `side-1` 沿 X 移 +1 | 通过 | X 范围从 [−1,1] 到 [−1,2]，宽 3，派生中心 X 为 0.5，节点原点不变 |
| 顶面 `top` 沿 Y 移 +0.5 | 通过 | 高 2.5，底面和 XZ 轮廓不变 |
| 竖边 `vertical-2` 沿 XZ 移 [0.25,0.25] | 通过 | 仅 `b2`、`t2` 同步移动，斜边投影和占用一致 |
| 将顶面分为四个同向三角面，共用中心点 [0,2,0]，中心点沿 XZ 移 [0.25,0.25] | 通过 | 只移动中心点，保持外轮廓，所有分片仍可拾取 |
| 只将角点 `t2` 沿 X 移 +0.25 | 拒绝，面环顶点不共面 | 标记受影响面，禁止提交，不自动移动底点或拆面 |
| 正 X 面沿 X 移 −2.1 | 拒绝，闭合网格整体朝内 | 复测恰好 −2 的零宽退化、越界与取消 |

另补一项边拒绝用例，竖边 `vertical-2` 平移到相邻竖边，使两点重合。对 f 的点成功用例须用明确构造的拓扑装入编辑器验证，不能只用默认长方体演示。若希望普通长方体角点离面后仍能提交，必须先明确非共面面环的拆分、稳定 ID 与碰撞语义；现有规则下保持明确拒绝，并单列后续决策

## 验收记录与交接

### 2026-12-16　S2-8h 正式提交与联合验收

- 对照 Pascal [结束平移手势](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx#L2404-L2449) 与 [提交拓扑](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/hosted-edit.ts)，一次有效手势只发布一次。GL 以松手射线为准，最后一次移动有效但松手位置无效时拒绝整次操作
- [网格会话](../../../packages/editor-web/src/tools/use-tool-session.ts)核对手势、源选择和移动约束，用最新档位及 Alt 重算局部位移。[宿主](../../../apps/web/src/lib/editor-operations.ts)复核活动层、按下参考面、节点身份、实体和最新邻居，通过后只更新 topology。等值、过期和取消路径零发布。有效提交保留组件选择，可接着编辑
- [正式文档测试](../../../apps/web/test/editor.test.ts)验证 2 m 改宽至 3 m、反向恢复、点和竖边移动、扩展字段、仅拓扑 ID 变化、切层、邻居进入冲突区和非法变形。使用删除目标后的文档重建 Store 验证旧手势被拒绝。JSON 往返后按原 ID 再次移动同一面。跨刷新保存与撤销历史仍归 M3
- [Chrome 回归](../../../apps/web/e2e/editor.spec.ts)覆盖单 3D、分屏、单 2D 切入、键盘换模式、换层和退出。实测侧面贴合邻居时提交，只有释放坐标进入冲突区时拒绝。按住顶面手柄时用对勾退出，未释放的高度草稿被取消。Esc 依次取消拖动、清选、退出
- GPT-6.2 Sol High 独立只读 CR 发现楼层标高或楼栋旋转变化后原手势仍可提交。先复现再补参考面校验，并让切档、取消和释放直接读取同一份会话状态，最终复核通过
- 联合验收通过。pnpm test 共 22 个文件、193 项通过，pnpm typecheck:editor 和 pnpm build:editor 通过，Chrome 下 pnpm test:e2e 共 11 项通过，变更代码 Biome lint 和 git diff --check 通过

**交接 S2-9**　复用已有手柄捕获、候选覆盖、空间检查和单次发布边界。旋转弧和缩放点已能悬停与捕获，变形计算和提交留给 S2-9。优先复核非共面面环的处理、三角化与不同高度的占用规则，再决定扩大形状支持范围

### 2026-12-16　S2-8g

- 参考 Pascal [displayTopology](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx)、[createBlockTopologyPreview](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/hosted-edit.ts) 和 [useLiveNodeOverrides](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/store/use-live-node-overrides.ts)。按 E-005～007，GL 两侧共用同一个活动层显示列表和同一个候选，正式快照只读。按 ID 原位覆盖保留手柄捕获，菜单、拓扑标记、三角化和锚点随候选变化。无效拓扑显示原件，碰撞显示冲突候选并标红。松手或 Esc 恢复正式显示
- [宿主回归](../../../apps/web/test/editor.test.ts)验证宽 2 m 正侧外移 1 m 后两侧共用宽 3 m 的候选、锚点 X 为 2 m、快照引用不变且零发布。改高不改占地，贴墙和容差内接触允许，穿入接角墙拒绝。复验异层、上下分离、最新邻居和源节点已替换。[Chrome 回归](../../../apps/web/e2e/editor.spec.ts)覆盖分屏接触、冲突、越过对面及取消。另在分屏放大后截图确认侧面、轴和投影同步移动
- GPT-6.2 Sol High 只读 CR 与 WebGL 探针确认，旧位置属性先解除绑定时几何释放无法回收缓冲。改由标记几何持有位置属性并显式释放。Chrome 分屏每轮移动 20 次，修复前 5 轮缓冲数从 143 增到 227，修复后 5 轮均为 122，顶点模式另测 3 轮均为 123。临时探针已删除。最终复核通过，188 项单测、10 项 Chrome 用例、类型检查、生产构建和变更文件 Biome lint 通过


### 2026-12-16　S2-8f

- 参考 Pascal [translateComponents](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/commands.ts#L953-L984) 和 [beginTranslationDrag](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx#L2287-L2410)。[GL 平移命令](../../../packages/nodes/src/block/translate-components.ts)与锚点复用同一个顶点 ID 集合解析入口。宿主按 E-001、E-002 注册 Block 操作，按 E-007 保留按下时的正式节点。拖动和松手均以累计局部位移求候选，错误返回组件路径与原因。S2-8g 才将候选交给视口和碰撞查询，S2-8h 负责确认
- [命令回归](../../../packages/nodes/test/block-translation.test.ts)验证 2 m 立方体改宽至 3 m、中心 X 偏移 0.5 m、顶面改高至 2.5 m、竖边斜移、顶面四分片中心点平移。射线核对各三角形的面 ID，平面轮廓与占用一致。单角点不共面、竖边重合、零宽和面整体朝内均拒绝。Chrome 用临时服务端样例分别装入源和候选，中心点仍可选，越过外环时显示错误，回到面内清除。探针和临时页面已移除
- GPT-6.2 Sol High 独立只读 CR 发现超大有限位移与末帧漏检。先复现 1e39 m 候选无法三角化，再提取共用的居中显示范围检查，4e38 m 跨距仍可用。Chrome 验证仅在松手时横移角点也能报告不共面。复核通过，185 项单测、9 项 Chrome、受影响包类型检查、Web 构建及变更文件 Biome lint 通过
- **后续与 Pascal 对齐**　固定版本的 [inspectBlockTopology](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/core/src/schema/nodes/block.ts)侧重组件引用与边界。GL 现有竖直拉伸体要求面环共面、侧面竖直。要支持角点离面及顶面水平错移，需统一非共面面环的三角化、拾取身份、二维投影与不同高度占用规则，本轮不隐式拆面或联动其他顶点


### 2026-12-16　S2-8e

- 对照 Pascal 固定版本 [beginTranslationDrag](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx#L2287-L2368)，[平面求解](../../../packages/viewer-web/src/canvas/plane-drag.ts)用当前交点减起始交点，在构件局部坐标中将法向分量归零。与单轴共用[冻结投影](../../../packages/viewer-web/src/canvas/drag-projection.ts)，捕获后允许移出画布。平行、反向、超出裁剪深度或不稳定的输入无效，松手重新求交
- [组件吸附](../../../packages/editor-web/src/tools/snapping/mesh-move.ts)只处理活动分量的累计位移。进入网格默认自由移动，初始步长取整件当前偏好，之后独立切档。Shift 切换，Ctrl 轮换 0.5、0.25、0.1、0.05 m，Alt 暂时释放步进。半档沿用 GL 与 Pascal 的 Math.round 规则。编辑会话保留原始和最终位移，后续 S2-8f 使用局部位移生成候选并校验实体
- [平面回归](../../../packages/viewer-web/test/plane-drag.test.ts)及[步进回归](../../../packages/editor-web/test/mesh-move.test.ts)覆盖离网、负位移、旋转、分帧、回零和无效释放。Chrome 分屏 XZ 从 0.5 m 档切至 0.25 m 档总距离由 0.707 m 变为 0.354 m，静止切换 Alt 可恢复原始读数。斜视角下同一屏幕位移右 35 px、上 21 px，XY、XZ、YZ 分别测得 0.260、0.206、0.344 m，临时探针已移除
- GPT-6.2 Sol High 独立只读 CR 复现正交视角每像素 0.15 m 被误拒，补回归后按最大方向放大率判断，0.15 m 可测，0.21 m 拒绝。同时修正 Alt 组合状态及松手后切档覆盖结果，最终复核通过。178 项单测、9 项 Chrome 回归、受影响包类型检查、Web 构建及变更文件 Biome lint 通过


### 2026-12-16　S2-8d

- 参考 Pascal 固定版本 `selection.tsx` 的 `beginTranslationDrag` 和 `closestAxisParameterToRay`。[单轴求解](../../../packages/viewer-web/src/canvas/axis-drag.ts)固定按下时的锚点、局部正轴、画布和相机，计算当前射线与起始射线的轴参数差。[工具会话](../../../packages/editor-web/src/tools/use-tool-session.ts)保存起始参数和局部位移，显示带符号的米数，保留三位小数。无效结果覆盖上帧，松手用最终指针独立复算，本步不发布文档
- GL 对近似平行、射线反向、深度越界和投影不稳定的输入返回无效。轴与视线夹角小于 2° 或指针周围四邻域估算的变化率超过 0.2 m/CSS px 时提示调整视角。GPT-6.2 Sol High 独立只读 CR 发现相机原点的深度舍入误判、近轴远景和偏离轴线后的米级跳变。先复现再修正，使用射线垂直分量和相邻像素的实际求解结果复核，最终通过
- [单轴回归](../../../packages/viewer-web/test/axis-drag.test.ts)记录相机、锚点与指针坐标。8 项覆盖旋转三轴、非零标高、偏心抓取、往返与分帧一致性、正交和退化输入。169 项 Vitest、9 项 Chrome、受影响包类型检查、Web 构建和 Biome lint 通过。Chrome 实测顶面 Y 轴从零到正、负和回零，Esc 保留选中。S2-8e 继续处理 XY、XZ、YZ 平面位移


### 2026-12-16　S2-8c

- 参考固定版本 Pascal 的 `selection.tsx` 中 `beginTranslationDrag` 与 `beginInputDrag`，按 E-005、E-007 将选择和取消入口留在网格会话。[通用指针捕获](../../../packages/viewer-web/src/interaction/use-pointer-drag.ts)由平面手柄和三维移动手柄共用，只有平面适配层计算工作面坐标。移动手柄锁定节点、模式、组件 ID、指针和约束，不更新顶点或发布文档
- 初版按住有效移动手柄时显示激活色并暂停相机和组件拾取。Esc 先释放捕获并保留组件，再清选，再退出。按实体许可挂载移动热区，缩放点和旋转弧保留悬停。Chrome 正式场景覆盖顶面 Y、侧面 X、Z、XZ 与移出画布取消。临时测试页只给视口提供三轴全开的许可，逐一确认 X、Y、Z、XY、XZ、YZ 命中。另复测失去捕获、pointercancel、失焦、Esc、键盘换模式，均释放手势。临时用例已移除
- GPT-6.2 Sol High 独立只读 CR 发现默认相机下旋转弧拦截 Z、面板 Esc 同时清选、捕获失败可能残留状态。复现后改为移动约束优先、面板先处理冒泡、先确认捕获再启动会话。操作栏局部关闭提示退场动画，解决快速返回 Face 时旧提示监听误关新提示。最终复核通过
- 161 项 Vitest、9 项 Chrome 浏览器回归、两个受影响包类型检查、Web 生产构建和变更文件 Biome lint 通过。S2-8d 接入单轴位移求解，当前松手只释放输入


### 2026-12-16　S2-8c 补充调整

- 对照 Pascal 的 `beginTranslationDrag`、`beginRotationDrag`、`beginScaleDrag`，有效点、边、面均可进入全部 12 种手势。保留领域方向判断，取消它对显示、悬停与按下的限制。三维热区重叠时按射线深度选择，避免移动轴挡住整条旋转弧
- Chrome 在正常长方体顶面斜视取景下逐一按下 12 个手柄，均锁定对应操作。默认视角回归覆盖顶面横移、缩放点、侧面 X 弧与 Z 杆分别命中、边和单角点横移。独立 CR 复核通过。平面正好侧对相机时投影可能退化成线，需换角度
- 手势状态只表示输入已捕获。平移计算仍在 S2-8d、e，变形校验、预览与提交在 S2-8f～h，旋转和缩放计算在 S2-9。单点绕自身旋转、以自身为中心缩放不会产生位移，等值结果不发布

### 2026-12-15　S2-8a、b

- **选择**　沿用 Pascal E-001、E-002 的能力边界，宿主插件调用 [Block 选择解析](../../../packages/nodes/src/block/selection.ts)。2 m 盒的 t2、vertical-2、side-1 锚点分别为 [1,2,1]、[1,1,1]、[1,1,0]。按端面等高与侧面竖直判定方向，单角点保留选中提示，分片顶面内部点允许 XZ。GPT-6.2 Sol High 独立只读 CR 发现极端坐标均值上溢与下溢，先复现再改为按轴归一，22 项实体回归通过并完成复核
- **初版显示（已由下文调整）**　沿用 E-005～007 的会话边界，复用 3D 编辑层现有活动层过滤。[移动手柄](../../../packages/viewer-web/src/renderers/mesh-gizmo.tsx)只读局部锚点和主题，未接入拾取。GPT-6.2 Sol High 独立只读 CR 发现手柄会改变菜单包围盒，改用独立场景组。浏览器截图发现透视深度符号错误，先用回归复现再修正。楼层 4 m、节点 0.5 m、顶面 2 m 得到 6.5 m，旋转 90° 后 +X 指向 −Z，近远两组投影均为 115 CSS px。Chrome 实测顶面显示 Y，侧面显示 X、Z 与 XZ。菜单为手柄预留高度，顶栏空间不足时横移。独立复核 720 px 高视口、距焦点 7.5 m 的遮挡用例，菜单与箭头水平间隔约 116 px
- **按截图调整**　参考 Pascal [toolbar-state.ts](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/toolbar-state.ts) 的固定世界尺寸和 [selection.tsx](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/block/selection.tsx) 的独立热区。GL 使用 Pascal 的 50% 尺寸，箭头长 0.35 m，缩放点距锚点 0.42 m，弧半径 0.2275 m，悬停范围同比缩小。原 115 px 回归改为验证近远投影与 1 m 参照线的比例。Chrome 核对顶面、边中点、顶点跟随与近远缩放。独立 CR 发现共面悬停被截断，提高手柄事件优先级并保持移动事件传播，复测平面、点、弧与箭头单独变黄，底层组件仍可选
- **操作栏跟随**　2D 和 3D 操作栏始终跟随构件上沿，覆盖初版的贴边、停靠和侧移策略。放大时 3D 菜单顶部从 77 px 移到 −26 px，超出视口的部分自然裁剪。独立 CR 发现聚焦画面外的按钮可能滚动容器，画布改用 overflow: clip
- **验证与遗留**　160 项 Vitest、编辑器类型检查、Web 生产构建通过。Chrome 网格拾取通过。网格会话用例在快速悬停时等待 Face 提示超时，另用临时探针在各提示间移出并等待 400 ms，提示可见时单次 Esc 未退出空选网格。该现象发生在手柄挂载前，本轮未修改提示与键盘事件，S2-8c 需复核取消优先级

每步保留对应的算法和数据回归。改动前先复现已知错误，改动后复测。可复用[几何回归](../../../packages/nodes/test/block-geometry.test.ts)、[实体回归](../../../packages/nodes/test/block-prism.test.ts)、[拾取回归](../../../packages/viewer-web/test/mesh-picking.test.ts)、[宿主回归](../../../apps/web/test/editor.test.ts)和[浏览器用例](../../../apps/web/e2e/editor.spec.ts)。一次性探针验完删除

| 检查 | 执行时机与证据 |
| --- | --- |
| 单步 | 受影响包类型检查、变更文件 Biome、定向 Vitest 或 Chrome 用例；附输入、预期、实测和只读 CR 结论 |
| 联合 | `pnpm test`、`pnpm typecheck:editor`、`pnpm build:editor`，随后在 PowerShell 设定 `$env:PLAYWRIGHT_CHANNEL='chrome'` 并执行 `pnpm test:e2e`。记录实际通过数和失败项 |
| 交接 | 将组件选择、锚点、约束和提交边界交给 S2-9。S2-10 负责新增拓扑的挤出，S2-11 做跨专项验收，M3 接入历史与持久化 |

**已复核**　S2-8c 已修复提示退场与 Esc 的冲突，S2-8h 联合验收再次通过
