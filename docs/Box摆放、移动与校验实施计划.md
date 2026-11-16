<!-- 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye -->

# Box 摆放、移动与校验实施计划

## 目标

在 `/editor` 点击 Build 面板里的 Box，进入摆放工具。鼠标移入三维视口后，半透明方盒跟随当前楼层上的落点，主键短点击确认一次，Esc 取消。选中已有 Box 后可进入移动工具，沿用同样的落点、预览、确认和取消流程

目前 Box 卡片直接把新节点提交到楼层局部原点，`EditorSession` 用 `boxError` 和一段 JSX 展示提交失败。楼层局部渲染、Box 的默认尺寸与锚点、Store 的新增和更新都已有实现。[编辑会话](../apps/web/src/components/editor-session.tsx) · [Box 数据](../packages/nodes/src/box/schema.ts) · [场景 Store](../packages/core/src/store/scene-store.ts)

## Pascal 参考与 GL 落点

- Pascal 的 Item 新建和移动共用 `usePlacementCoordinator` 与草稿能力。GL 复用候选落点到提交的流程，新增和移动各自提供提交回调。现有场地工具已经将拖动预览与正式提交分开，可参考它的会话归属和取消行为。[新建工具](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/item/tool.tsx#L12-L45) · [移动工具](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/nodes/src/item/move-tool.tsx#L140-L195) · [GL 场地工具](../packages/editor-web/src/tools/use-site-boundary-drag.ts)
- 按 E-001、E-002、E-005 和 E-007，构件由宿主注入，交互有一个状态来源，正式写入发生在确认时。GL 用现有编辑会话承载摆放状态，沿用 Store 的文档校验与一次发布。[Pascal 架构约束](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants) · [GL 文件架构约定](./文件架构约定.md)
- Pascal 的落地查询接收楼层、候选变换和排除的节点 ID。GL 先用同楼层的 Box 验证这条契约。当前 GL 的 2D 视口绘制场地轮廓，首版的构件输入和预览放在三维视口。以后平面图绘制构件时，可提供同样的楼层局部落点，接入同一个工具。[空间查询](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/wiki/architecture/spatial-queries.md#canplaceonfloor) · [GL 视口](../packages/editor-web/src/panels/editor-viewports.tsx)

## 操作与状态

| 操作 | 表现与结果 |
| --- | --- |
| 点击 Box 卡片 | 进入待落点状态，取一次 Box 默认参数。反馈区提示移入三维视口，正式文档保留操作前的快照 |
| 指针进入三维视口 | 使用当前相机和楼层参考投射到水平面。拿到落点后，Box 的底面中心跟随指针，预览使用与正式 Box 相同的尺寸和锚点 |
| 主键短点击三维视口 | 用本次点击重算落点，按最新快照校验。合法时提交一次，成功后退出工具 |
| 离开三维视口或切到单 2D | 清空候选和预览，工具回到待落点。单 2D 可用现有视口按钮切回 3D，Split 从三维一侧摆放 |
| 收起 Build 或改变视口大小 | 保留当前工具。下一次指针移动或确认按新画布范围计算落点 |
| Esc、切换工具、切换楼层或结束编辑会话 | 结束当前操作并清理草稿与反馈。场景保留上一次正式提交的结果 |
| 选中已有 Box 后点击「移动」 | 进入同一个摆放流程。存在候选时，用预览呈现这个 Box 的新位置。确认更新原 ID 的位置，取消恢复原位显示 |

三维输入适配在同一视口内判断主键按下、移动和释放，沿用现有场地选边的 4 像素阈值。只要手势曾超过阈值，本次就交给相机导航，回拖到起点也算拖动。正在拖场地时从现有草稿状态派生 Box 卡片的禁用状态，松手提交场地改动或按 Esc 取消后可进入摆放。摆放激活后，二维和三维的场地编辑输入让给当前工具，场地轮廓继续显示。[场地选边](../packages/viewer-web/src/canvas/plan-edge-overlay.tsx) · [场地指针手势](../packages/viewer-web/src/interaction/use-plan-pointer-drag.ts)

场地和楼层各用自己的参考系。Viewer 用楼栋变换和楼层标高定位当前水平面，世界命中点经现有 `worldToPlan` 换算为局部 `[x, z]`。新增投影到楼层水平面，保存 `[x, 0, z]`。移动把投影面抬到原 Box 的底面高度，保留其局部 Y、尺寸、旋转和父级。预览与正式渲染都在同一楼层变换下绘制，Box 的半高偏移由显示层处理一次。[平面参考](../packages/viewer-web/src/canvas/plan-reference.ts) · [现有屏幕投影](../packages/viewer-web/src/canvas/plan-drag-handle.tsx) · [Box 显示](../packages/nodes/src/box/render.tsx)

## 包职责

| 位置 | 职责 |
| --- | --- |
| `packages/viewer-web/src/canvas/` | 承接三维输入，提供楼层局部落点与命中的节点 ID。摆放和场地拖动共用屏幕到参考面的投影计算 |
| `packages/editor-web/src/tools/` | 当前构件工具的生命周期、候选、确认和取消。先实现新建，接入移动时沿用该状态和输入路径 |
| `packages/editor-web/src/selection/` | 根据命中 ID 做选中和清空。选中 ID 属于编辑会话，供高亮及移动入口读取 |
| `packages/editor-web/src/panels/editor-viewports.tsx` | 放置一处共用反馈区，呈现当前工具的提示或失败原因 |
| `packages/nodes/src/box/` | 提供 Box 创建、显示与 Box 空间规则。预览复用已有几何和锚点，透明度属于显示参数 |
| `apps/web/src/components/editor-session.tsx` | 组装工具、侧栏、楼层参考与构件能力，将校验通过的操作提交给当前 Store |
| `packages/core/src/store/` | 现有 `addNode` 和 `updateNode` 通过 `validateSceneDocument` 校验候选文档，成功后发布一次不可变快照 |

构件的创建和校验入口由 Web 宿主注入，`editor-web` 依赖公开的通用接口。新增文件按独立职责确定，优先在现有工具、视口、注册和构件目录中落地。只有跨包调用才加导出。[GL 文件架构约定](./文件架构约定.md) · [ADR 0003](./decisions/0003-campus-editor-architecture.md)

## 共用反馈与校验

### 共用的视口反馈

第一轮删除 `boxError` 和 Box 卡片内的错误 JSX。构件卡片把用户选择交给工具，视口用一处 `role="status"` 展示提示。待落点显示操作指引，候选被阻止时显示具体原因，提交被拒绝时保留草稿供调整。提示从候选状态与提交回执得出。落点变化或退出操作时清理该次失败，提示文案变化时才更新播报

宿主将 Store 回执转成这次操作的一条反馈。`addNode` 拒绝时可使用回执里的可读校验原因。第三轮的 `updateNode` 返回 `false` 时提示「未能完成移动，请调整落点或按 Esc 取消」。构件只提供自身参数、预览和规则。视口用现有主题 token 显示反馈，遇到另一个实际复用它的位置再提炼通用组件

### 第一轮就接入的检查

1. 指针适配返回当前楼层的有效落点，平行于楼层或没有交点时回到待落点。命中后用普通半透明预览表示即将放在哪里
2. 主键短点击使用本次指针坐标重算落点。宿主以最新场景的活动楼层构造新增候选，交给 `addNode` 执行字段、ID 和关系校验
3. 连续指针输入只更新预览。为一次摆放取一次 Box 尺寸、朝向和锚点参数，指针移动只改候选位置。右键和相机拖动走原有导航

### 第四轮接入的空间规则

- 比较当前候选与同一 `Level` 下的 Box。移动时按原节点 ID 排除自身。用 Box 底面中心和尺寸算楼层局部的 XZ 占地与 Y 高度区间。三个轴都有超过接触容差的重叠才拦截，默认朝向的 Box 贴面、贴边或贴角均通过。接触容差用一个米制值，首版取 `1e-6 m` 吸收坐标计算的浮点误差
- `BoxNodeSchema.rotation` 表达绕 Y 轴的旋转。默认朝向用轴对齐区间精准判定，已有旋转数据则用四个底角算楼层局部包围盒。只要任一参与判定的 Box 使用了这个保守近似，冲突提示写「包围盒重叠」
- 同一规则用于预览和确认。确认使用最新快照，在调用 Store 前同步重算。返回第一个冲突即可给出提示并阻止提交。以后有楼层可摆放轮廓和对应业务规则时，用同一个校验入口检查占地范围。当前 `Site.boundary` 表达场地外环，本轮空间规则检查同层 Box 的重叠
- 空间规则约束本次新增或移动的候选。过去用侧栏重复点出的重叠 Box 仍能载入和修整，移动到合法位置即可提交。文档关系继续走现有的 `validateSceneDocument`，楼层归属由已注册的 Box 定义校验。[Box 归属约束](../packages/nodes/src/box/definition.ts) · [文档校验](../packages/core/src/validation/scene-document.ts) · [实施规划 M3 与 M4](./Pascal类3D编辑器-从零到完整项目实施规划.md)

## 实施轮次与验收

### 第一轮 · 新建 Box 跟随、确认和取消

先把场地和摆放会共用的屏幕投影提取出来，验证场地拖动后再接 Box 工具。摆放使用中性半透明预览，复用 Box 的渲染锚点

| 拟改文件 | 工作 |
| --- | --- |
| 新增 `packages/viewer-web/src/canvas/plan-pointer-projection.ts`，修改同目录的 `plan-drag-handle.tsx` 和 `viewer.tsx` | 共用射线投影，Viewer 提供视口内落点和短点击 |
| 新增 `packages/editor-web/src/tools/use-node-placement.ts`，修改该包的 `src/index.ts` 和 `src/panels/editor-viewports.tsx` | 对宿主提供构件工具，视口呈现一处反馈 |
| `packages/editor-web/src/tools/use-site-boundary-drag.ts` 和 `apps/web/src/components/editor-session.tsx` | 用场地工具现有草稿和摆放状态决定输入归属。宿主组装卡片激活、Box 默认参数与正式提交 |
| `packages/nodes/src/box/render.tsx` | 同一绘制入口接收预览所需的透明度和拾取设置，复用底面锚点 |

- [ ] 点卡片后正式场景节点数不变。移动鼠标可以预览，点击非原点落下一个 Box，输出坐标是当前楼层的局部坐标
- [ ] Esc 清空草稿。离开视口或切到单 2D 后回到待落点。收起 Build 后还能从 Split 的三维侧摆放
- [ ] 拖相机回到按下的位置再松手，发布次数为零。场地拖动期间 Box 卡片禁用，摆放期间场地边角点让出编辑输入
- [ ] 临时给楼栋设置平移、旋转并改变楼层标高，预览与确认后的底面落点一致。退出工具后可继续拖场地
- [ ] 一次有效点击只发布一次。提交失败时共用反馈区显示原因，正式快照保持原样

### 第二轮 · 三维点选

在 `viewer-web` 的节点渲染根建立稳定 ID 的命中映射，子 Mesh 命中能回到同一文档节点。视口把命中 ID 交给 `editor-web/src/selection/`，显示层根据选中 ID 高亮。高亮颜色由宿主从根样式 token 提供

拟改 `packages/viewer-web/src/renderers/scene-renderer.tsx` 与 `packages/viewer-web/src/canvas/viewer.tsx`，新增 `packages/editor-web/src/selection/use-node-selection.ts` 并从该包 `src/index.ts` 导出。`apps/web/src/components/editor-session.tsx` 接入选择，`packages/nodes/src/box/render.tsx` 绘制高亮并使用 `apps/web/src/app/globals.css` 提供的选择颜色

- [ ] 点 Box 后高亮，点空白清除。重叠命中选择最前方的可选节点，相机拖动和侧栏点击保留原选中
- [ ] 分屏切换或收放侧栏后仍可准确点选。选中与高亮变化期间 Store 的快照保持原样

### 第三轮 · 移动已有 Box

用选中 ID 接入视口的「移动」入口。给第一轮的工具新增移动意图和提交回调，确认时向 `updateNode` 提交位置。显示层让候选预览替代原位置显示，取消时清除这层预览

拟改 `packages/editor-web/src/tools/use-node-placement.ts`、`packages/editor-web/src/panels/editor-viewports.tsx` 和 `apps/web/src/components/editor-session.tsx`。工具仍通过第一轮的视口输入取得落点，宿主按原 Box 的底面高度给出移动参考面

- [ ] 选择一个 Box，移动到另一位置并确认，节点数量和 ID 一致，只有位置变化
- [ ] 移动中按 Esc，Box 回到原位，正式快照保持原样。再次移动能走完整流程
- [ ] 新建和移动实际使用同一套落点计算、取消和视口反馈

### 第四轮 · 同层 Box 空间校验

新增 `packages/nodes/src/box/placement.ts` 提供纯数据判定，经同目录 `index.ts` 的公开入口由宿主加载。修改 `apps/web/src/components/editor-session.tsx` 和 `packages/editor-web/src/tools/use-node-placement.ts`，将规则接入共用的新建和移动流程

- [ ] 两个同层 Box 重叠时拦截，贴边、贴角和分离时可提交。用具有不同尺寸的 Box 验证底面与高度区间
- [ ] 移动排除自身，另一个 Box 仍参与校验。异层 Box 及高度不重叠的 Box 不挡住本次落点
- [ ] 预览后用临时验证数据改变场景，再点击确认，按最新快照决定结果。失败和取消均产生零次发布
- [ ] 用原点叠放的旧数据打开场景，可以将其中一个 Box 移到合法位置

## 逐轮检查

每轮先核对该轮文件和 Pascal 的对应实现，修改后对照架构约定检查 diff。给接入同一摆放流程的构件复用工具、反馈和提交路径。每个新增判断对应一个可复现的输入、校验规则或反馈行为。字段与关系交给已有校验，预期的空落点由工具状态表达

针对真实入口做类型检查和 `/editor` 浏览器验收。需要订阅计数或构造场景样本时使用一次性验证代码，验收后清理
