/** Web 宿主安装通用移动、墙体与 Block 操作，按编辑器会话隔离注册表 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import { wallDefinition } from '@gl/architecture'
import { WallPlanSelection, WallSceneSelection, WallSplitPreview } from '@gl/architecture/render'
import type { SceneSnapshot } from '@gl/core'
import {
  type ActionView,
  createNodeActionRegistry,
  type FloorMoveTarget,
  type NodeAction,
  type NodeActionPlugin,
  type NodeActionPolicy,
  type useToolSession,
} from '@gl/editor-web'
import {
  type BlockNode,
  blockDefinition,
  extrudeBlockSelection,
  getBlockRotation,
  resolveBlockSelection,
  rotateBlockComponents,
  scaleBlockComponents,
  translateBlockComponents,
} from '@gl/nodes'
import {
  BoxIcon,
  CheckIcon,
  FoldHorizontalIcon,
  Grid2X2Icon,
  MoveIcon,
  ScissorsIcon,
  SplineIcon,
  SquareDashedTopSolidIcon,
  SquareIcon,
  VectorSquareIcon,
} from '@gl/ui-web'
import { PlanOverlay, type PlanPoint } from '@gl/viewer-web'
import { useSyncExternalStore } from 'react'
import type { createEditorOperations } from './editor-operations'
import type { MeshState } from './mesh-preview'
import type { InspectNode } from './node-inspection'
import { planRenderers, sceneRenderers } from './scene-renderers'
import type { prepareWallMergePreview } from './wall-merge-preview'

type SceneNode = SceneSnapshot['nodes'][string]
type Tools = Pick<
  ReturnType<typeof useToolSession>,
  | 'startPlacement'
  | 'selection'
  | 'startMeshEdit'
  | 'finishMeshEdit'
  | 'changeMeshMode'
  | 'toggleMeshExtrusion'
  | 'mesh'
  | 'handleInput'
  | 'capturedNode'
  | 'selectionEnabled'
>
interface ActionContext {
  node: SceneNode
  moveTarget?: FloorMoveTarget
  wallMove?: NonNullable<ReturnType<InspectNode>>['wallMove']
  wallMerge?: ReturnType<typeof prepareWallMergePreview>
  toolSession: Tools
  operations: ReturnType<typeof createEditorOperations>
}
interface SelectionPolicy extends NodeActionPolicy {
  menu?: (context: ActionContext) => {
    label: string
    focusAction?: string
    focusOnMount?: boolean
    attributes?: Record<`data-${string}`, string | null | undefined>
  }
  resolveSelection?: (
    node: SceneNode,
    mesh: NonNullable<Tools['mesh']>,
  ) => ReturnType<typeof resolveBlockSelection>
  extrude?: (
    source: SceneNode,
    mesh: NonNullable<Tools['mesh']>,
    distance: number,
  ) => ReturnType<typeof extrudeBlockSelection>
  translate?: (
    source: SceneNode,
    mesh: NonNullable<Tools['mesh']>,
    delta: readonly [number, number, number],
  ) => ReturnType<typeof translateBlockComponents>
  commitTranslation?: (
    operations: ActionContext['operations'],
  ) => ActionContext['operations']['commitBlockTranslation']
  scale?: (
    source: SceneNode,
    mesh: NonNullable<Tools['mesh']>,
    factors: readonly [number, number, number],
  ) => ReturnType<typeof scaleBlockComponents>
  commitScale?: (
    operations: ActionContext['operations'],
  ) => ActionContext['operations']['commitBlockScale']
  rotateComponents?: (
    source: SceneNode,
    mesh: NonNullable<Tools['mesh']>,
    rotation: Parameters<typeof rotateBlockComponents>[2],
  ) => ReturnType<typeof rotateBlockComponents>
  commitComponentRotation?: (
    operations: ActionContext['operations'],
  ) => ActionContext['operations']['commitComponentRotation']
  topology?: (node: SceneNode) => BlockNode['topology']
  rotation?: (
    context: ActionContext,
    target: FloorMoveTarget,
  ) => (release: () => void, start: PlanPoint, free: boolean) => void
}

export type EditorNodeActionPlugin = NodeActionPlugin<ActionContext, SelectionPolicy>

/** run 启动当前构件的摆放会话，disabledReason 由选中目标的编辑限制提供 */
function moveAction(run: () => void, disabledReason?: string): NodeAction {
  return {
    id: 'move',
    label: '移动',
    tooltip: 'Move',
    icon: (
      /* 四向箭头标识整体移动 */
      <MoveIcon aria-hidden="true" />
    ),
    disabledReason,
    run,
  }
}

const floorMove: EditorNodeActionPlugin = {
  id: 'floor-move',
  /* moveTarget 已由节点注册能力和当前楼层占用体解析 */
  actions({ moveTarget, toolSession, operations }) {
    if (!moveTarget) return []
    return [
      moveAction(
        /** 确认时复核最新快照 */
        () =>
          toolSession.startPlacement(
            moveTarget.node,
            /* candidate 只提交平移后的坐标 */
            (candidate) => operations.commitNodeMove(moveTarget, candidate.position),
          ),
      ),
    ]
  },
}

const wallActions: EditorNodeActionPlugin = {
  id: 'wall',
  type: wallDefinition.type,
  modes: ['object', 'multiple'],
  policy: {
    splitView: 'active',
    /** wallMerge 为整组提供独立的菜单名称 */
    menu: ({ wallMerge }) => ({ label: wallMerge ? '墙体合并操作' : '构件操作' }),
  },
  /** wallMove 与手柄共用独立性判定，node 指定目标，operations 生成工具会话所需的墙心和取点规则 */
  actions({ wallMove, wallMerge, node, operations, toolSession }) {
    if (wallMerge) {
      if (!wallMerge.valid) return []
      const { selection } = toolSession
      return [
        {
          id: 'merge',
          label: '合并墙体',
          icon: (
            /** 向内箭头标识多段合并 */
            <FoldHorizontalIcon aria-hidden="true" />
          ),
          /** 成功后重新单选保留墙，失败保留整组选择及拒绝原因 */
          run() {
            const error = operations.commitWallMerge(wallMerge.snapshot, selection.selectedNodeIds)
            if (error) selection.setActionError(error)
            else selection.setSelectedNodeId(node.id)
          },
        },
      ]
    }
    if (!wallMove) return []
    /** 菜单显示后快照或楼层可能改变，未能接管时保留选择并提示重新操作 */
    function unavailable() {
      toolSession.selection.setActionError('墙体或工作楼层已变化，请重新选择墙体')
    }
    return [
      moveAction(
        /** 只在进入工具时准备一次墙网，沿用通用摆放会话 */
        () => {
          const move = operations.prepareWallMove(wallMove.snapshot, node.id)
          if (!move) return unavailable()
          toolSession.startPlacement(move.node, move.commit, { evaluateMove: move.evaluateMove })
        },
        wallMove.disabledReason,
      ),
      {
        id: 'curve',
        label: '弧度',
        tooltip: '弯曲墙体 · Curve',
        icon: (
          /** 在原有操作栏追加弯曲取点入口 */
          <SplineIcon aria-hidden="true" />
        ),
        disabledReason: wallMove.curveDisabledReason,
        /** 两侧视口共享一次弯曲预览，确认时由宿主复核 */
        run() {
          const curve = operations.prepareWallCurve(wallMove.snapshot, node.id)
          if (!curve) return unavailable()
          toolSession.startPlacement(curve.node, curve.commit, { shape: curve.shape })
        },
      },
      {
        id: 'split',
        label: '切割墙体',
        tooltip: '切割墙体 · 滚轮等分',
        icon: (
          /** 墙操作栏剪刀入口 */
          <ScissorsIcon aria-hidden="true" />
        ),
        disabledReason: wallMove.splitDisabledReason,
        /** 只在进入切割时准备一次接角与吸附端点，双视口共享同一候选 */
        run() {
          const edit = operations.prepareSplit(wallMove.snapshot, node.id)
          if (!edit) return unavailable()
          const { wall, maxCuts, evaluate } = edit
          const theme = getComputedStyle(document.documentElement)
          const invalidColor = theme.getPropertyValue('--editor-site-invalid').trim()
          const selectionColor = theme.getPropertyValue('--editor-node-selection').trim()
          /* 旧主题缺少切割色时不能传空串，否则 SVG 丢失色芯，三维材质还会沿用上帧的错误色 */
          const cutColor = theme.getPropertyValue('--editor-wall-cut').trim() ||
            theme.getPropertyValue('--editor-wall-endpoint').trim() || selectionColor
          const outlineColor = theme.getPropertyValue('--editor-wall-face').trim()
          toolSession.startPlacement(edit.node, edit.commit, {
            shape: {
              hint: '滚轮增减切线 · 点击墙面确认 · Esc 取消',
              evaluate,
              division: {
                maxCuts,
                /** candidate 保存有向距离，valid 决定颜色，比例与朝向保持标签正向 */
                plan: (candidate, valid, pixelsPerMeter, heading) => (
                  <>
                    {/* 保留原件选中斜线，切割期间隐藏总长和编辑手柄 */}
                    <WallPlanSelection selection={wallMove.selection} relation={wallMove.relation} heading={heading} cutting />
                    {/* 平面切线和分段长度 */}
                    <WallSplitPreview wall={wall} cuts={candidate.cuts as number[]}
                      color={valid ? cutColor : invalidColor} plan={{ pixelsPerMeter, heading }} />
                  </>
                ),
                /** candidate 和 valid 复用平面候选，reference 定位三维工作层 */
                scene: (candidate, valid, reference) => (
                  /** 楼层内的竖向切面和墙顶读数 */
                  <group position={reference.origin} rotation={[0, reference.rotation, 0]}>
                    {/* 目标墙原端棱与切面分开标记 */}
                    <WallSceneSelection selection={wallMove.selection} color={selectionColor} />
                    {/* 三维切面不进入正式拾取 */}
                    <WallSplitPreview wall={wall} cuts={candidate.cuts as number[]}
                      color={valid ? cutColor : invalidColor}
                      outlineColor={outlineColor}
                      label={/** point 为墙顶锚点，text 为米制读数，index 标识段序 */ (point, text, index) => (
                        /** 跟随相机的长度标签 */
                        <PlanOverlay key={index} point={point} reference={reference} lift={wall.height}>
                          <span data-wall-cut-label className="block -translate-y-7 whitespace-nowrap rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground shadow-sm">
                            {text}
                          </span>
                        </PlanOverlay>
                      )}
                    />
                  </group>
                ),
              },
            },
          })
        },
      },
    ]
  },
}

const blockActions: EditorNodeActionPlugin = {
  id: 'block',
  type: blockDefinition.type,
  order: 10,
  modes: ['object', 'mesh'],
  policy: {
    splitView: '3d',
    /* toolSession 决定菜单标题、恢复焦点和组件状态 */
    menu({ toolSession: { mesh } }) {
      return {
        label: mesh ? '网格操作' : '构件操作',
        focusAction: mesh?.mode ?? 'edit-mesh',
        focusOnMount: !!mesh,
        attributes: {
          'data-mesh-target': mesh?.nodeId,
          'data-mesh-selected': mesh?.selected,
          'data-mesh-constraint': mesh?.drag?.constraint,
          'data-mesh-hovered': mesh?.hover,
        },
      }
    },
    /* node 由节点类型匹配且已通过正式文档校验 */
    /* mesh 只提供组件身份，方向由正式节点的实体规则决定 */
    resolveSelection: (node, mesh) => resolveBlockSelection(node as BlockNode, mesh),
    /* distance 始终相对于 source 的起始面，不从上一帧的候选继续挤出 */
    extrude: (source, mesh, distance) => extrudeBlockSelection(source as BlockNode, mesh, distance),
    /* source 固定为按下时的 Block，mesh 保留选择，delta 已按当前步长处理 */
    translate: (source, mesh, delta) => translateBlockComponents(source as BlockNode, mesh, delta),
    /* operations 在释放时按同一领域命令与最新楼层重新校验 */
    commitTranslation: (operations) => operations.commitBlockTranslation,
    /* mesh 锁定原选择，factors 仅作用于 source 中选中的共享顶点 */
    scale: (source, mesh, factors) => scaleBlockComponents(source as BlockNode, mesh, factors),
    /* operations 在松手时复算倍率对应的实体和最新占用 */
    commitScale: (operations) => operations.commitBlockScale,
    /* rotation 只变换 source 中由 mesh 选中的共享顶点 */
    rotateComponents: (source, mesh, rotation) =>
      rotateBlockComponents(source as BlockNode, mesh, rotation),
    /* operations 负责松手时重新校验并一次发布拓扑 */
    commitComponentRotation: (operations) => operations.commitComponentRotation,
    topology: (node) => (node as BlockNode).topology,
    /* moveTarget 是整件旋转的起始快照，toolSession 管理捕获与候选 */
    rotation({ toolSession, operations }, moveTarget) {
      /* release 释放捕获，start 是抓取方向，free 表示按下时已持有 Alt */
      return function start(release: () => void, start: PlanPoint, free: boolean) {
        const { position, rotation } = moveTarget.node
        if (typeof rotation !== 'number') return
        toolSession.startPlacement(
          moveTarget.node,
          /* candidate 仅提交经过占用校验的朝向 */
          (candidate) => operations.commitBlockRotation(moveTarget, candidate.rotation as number),
          {
            cancelDrag: release,
            rotation: {
              start,
              initial: rotation,
              free,
              /* point 从起始方向计算未吸附的转角 */
              angleAt: (point) => getBlockRotation([position[0], position[2]], 0, start, point),
            },
          },
        )
      }
    },
  },
  /* toolSession 只在用户选择编辑网格后切换到组件操作 */
  actions({ toolSession, node, operations }) {
    const { mesh } = toolSession
    if (!mesh)
      return [
        {
          id: 'edit-mesh',
          label: '编辑网格',
          tooltip: 'Edit Mesh',
          icon: (
            /* 网格编辑入口 */
            <Grid2X2Icon aria-hidden="true" />
          ),
          run: toolSession.startMeshEdit,
          openView: '3d',
        },
      ]
    const modes: NodeAction[] = (['vertex', 'edge', 'face'] as const).map(
      /* mode 对应共享会话中的组件种类 */
      (mode) => {
        const { label, tooltip, Icon } = {
          vertex: { label: '点', tooltip: 'Vertex', Icon: VectorSquareIcon },
          edge: { label: '边', tooltip: 'Edge', Icon: SquareDashedTopSolidIcon },
          face: { label: '面', tooltip: 'Face', Icon: SquareIcon },
        }[mode]
        return {
          id: mode,
          label,
          tooltip,
          icon: (
            /* 顶点、实边和填充面分别标明三种选择方式 */
            <Icon aria-hidden="true" className={mode === 'face' ? 'fill-current/25' : undefined} />
          ),
          pressed: mesh.mode === mode,
          views: ['3d'],
          /* 只切换选择种类，不预选组件 */
          run: () => toolSession.changeMeshMode(mode),
        }
      },
    )
    return [
      ...modes,
      {
        id: 'extrude',
        label: '挤出',
        operation: { shortcut: 'E' },
        separator: true,
        views: ['3d'],
        disabledReason:
          mesh.mode !== 'face' || !mesh.selected
            ? '请先选中一个面'
            : mesh.drag || mesh.tool === 'extrude'
              ? '请先结束当前操作'
              : undefined,
        icon: (
          /* 单面挤出工具 */
          <BoxIcon aria-hidden="true" />
        ),
        /* 入口锁定当前节点和选面中心，交由工具会话管理预览与确认 */
        run: () => {
          const face = resolveBlockSelection(node as BlockNode, mesh)
          if (face)
            toolSession.toggleMeshExtrusion(node, face.anchor, operations.commitBlockExtrusion)
        },
      },
      {
        id: 'finish-mesh',
        label: '完成网格编辑',
        separator: true,
        views: ['3d'],
        tooltip: 'Finish Editing',
        icon: (
          /* 完成网格编辑 */
          <CheckIcon aria-hidden="true" />
        ),
        run: toolSession.finishMeshEdit,
      },
    ]
  },
}

/* 每个编辑器独立组装内置贡献，新增类型或附加动作在此安装 */
export function createEditorNodeActions() {
  const registry = createNodeActionRegistry<ActionContext, SelectionPolicy>()
  registry.register(floorMove)
  registry.register(wallActions)
  registry.register(blockActions)
  return registry
}

/* registry 为当前实例的插件注册表，node 是正式选中对象，context 提供可选移动能力和本会话命令，菜单不依赖构件能否移动 */
export function useEditorNodeActions(
  registry: ReturnType<typeof createEditorNodeActions>,
  node: SceneNode | undefined,
  context: Omit<ActionContext, 'node'>,
) {
  useSyncExternalStore(registry.subscribe, registry.getSnapshot, registry.getSnapshot)
  const { moveTarget, toolSession } = context
  const { mesh } = toolSession
  if (!node) return {}
  const input = { ...context, node }
  const { policy, actions } = registry.resolve(input, mesh ? 'mesh' : context.wallMerge ? 'multiple' : 'object')
  const views: ActionView[] = []
  if (planRenderers.has(node.type)) views.push('2d')
  if (sceneRenderers.has(node.type)) views.push('3d')
  const topology = mesh?.nodeId === node.id ? policy?.topology?.(node) : undefined
  const handles =
    !mesh && moveTarget && policy?.rotation
      ? {
          ...toolSession.handleInput,
          target: moveTarget,
          captured: !!toolSession.capturedNode,
          start: policy.rotation(input, moveTarget),
        }
      : undefined
  const menu =
    toolSession.selectionEnabled && actions.length
      ? {
          views,
          actions,
          splitView: policy?.splitView,
          ...(policy?.menu?.(input) ?? { label: '构件操作' }),
        }
      : undefined
  /** current 是当前手势的最新测量，以按下时的正式节点生成候选，确认时仍由宿主复核 */
  const resolvePreview = (current: MeshState) => {
    const distance = current.distance ?? 0
    const { delta } = current
    const translation =
      current.source !== node
        ? undefined
        : current.extrusion && distance > 0
          ? policy?.extrude?.(node, current, distance)
          : current.drag && delta
            ? 'angle' in delta
              ? policy?.rotateComponents?.(node, current, delta)
              : 'factors' in delta
                ? policy?.scale?.(node, current, delta.factors)
                : policy?.translate?.(node, current, delta.local)
            : undefined
    const preview = translation && context.operations.previewMeshTranslation(node, translation)
    const candidate = preview?.candidate
    return {
      candidate,
      component: policy?.resolveSelection?.(candidate ?? node, current),
      reason: preview?.reason ?? current.releaseError,
    }
  }
  const commitTranslation = policy?.commitTranslation?.(context.operations)
  const commitScale = policy?.commitScale?.(context.operations)
  const commitComponentRotation = policy?.commitComponentRotation?.(context.operations)
  return {
    menu,
    handles,
    topology,
    resolvePreview,
    commitTranslation,
    commitScale,
    commitComponentRotation,
  }
}
