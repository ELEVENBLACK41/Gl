/** 为宿主注册的构件提供属性编辑、量测和双视口标记 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  collectWallSnapTargets,
  createWallDragLimit,
  createWallEndpointValidator,
  createWallMoveValidator,
  type createWallThicknessValidator,
  type getWallIndependence,
  prepareWallActions,
  type prepareWallCornerMove,
  type prepareWallJointMove,
  type RoomMeasurement,
  type WallDragBlock,
  type WallNode,
  WallNodeSchema,
} from '@gl/architecture'
import {
  getWallSelection,
  WallPlanSelection,
  WallRenderer,
  WallSceneSelection,
} from '@gl/architecture/render'
import {
  type FloorAlignmentGuide,
  type FloorPlanPolygon,
  measurePlanSegment,
  resolveFloorPointAlignment,
  type SceneSnapshot,
  snapPointToGrid,
} from '@gl/core'
import {
  createDrawToolCursor,
  createFaceResize,
  DrawToolCursor,
  type FaceResize,
  FaceResizeHandles,
  NodePropertyGroup,
  type projectDrawingPoint,
  type useToolSession,
} from '@gl/editor-web'
import { type BlockNode, getBlockDisplayBounds } from '@gl/nodes'
import { Button } from '@gl/ui-web/components/button'
import { Input } from '@gl/ui-web/components/input'
import {
  AlignmentGuides2D,
  AlignmentGuides3D,
  type MeshPreviewSource,
  PlacementGrid,
  type PlanPoint,
  type PlanReference,
  type PlanScreenDistance,
} from '@gl/viewer-web'
import { type ReactNode, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type { useSitePalette } from '../hooks/use-site-palette'
import type { createEditorOperations } from './editor-operations'
import type { getSceneLevels } from './scene-levels'

type Palette = NonNullable<ReturnType<typeof useSitePalette>>

type InspectorTools = Pick<
  ReturnType<typeof useToolSession>,
  'placement' | 'startPlacement' | 'feedback' | 'selection'
>

interface NodeInspection {
  title: ReactNode
  showInPlan?: boolean
  content: ReactNode
  /** 构件提供楼层局部锚点，交由平面视口投影 */
  planActionAnchor?: PlanPoint
  plan?: (
    view: Parameters<typeof projectDrawingPoint>[1] & {
      distanceFrom: (
        pointer: Pick<PointerEvent, 'clientX' | 'clientY'>,
      ) => PlanScreenDistance | undefined
    },
  ) => ReactNode
  scene?: (palette: Palette, reference: PlanReference) => ReactNode
  wallMove?: {
    snapshot: SceneSnapshot
    disabledReason?: string
    curveDisabledReason?: string
    splitDisabledReason?: string
    selection: NonNullable<ReturnType<typeof getWallSelection>>
    relation: ReturnType<typeof getWallIndependence>
  }
  editor?: (tools: InspectorTools) => ReactNode
  resize?: FaceResize & MeshPreviewSource
  roomPreview?: {
    /** 标签只订阅变化通知，推墙手柄和弓高会话分别保留各自的草稿类型 */
    subscribe: (listener: () => void) => () => void
    getSnapshot: () => ReadonlyMap<string, RoomMeasurement> | undefined
  }
  feedback?: ReactNode
}

export type InspectNode = (
  node: SceneSnapshot['nodes'][string],
  levels: ReturnType<typeof getSceneLevels>,
  operations: ReturnType<typeof createEditorOperations>,
) => NodeInspection | undefined

/** thickness 为米制原值，墙厚预览和属性栏共用读数，消除浮点尾差且不把小数显示为零 */
function formatWallThickness(thickness: number) {
  const rounded = Number(thickness.toPrecision(12))
  return rounded === Number(rounded.toFixed(2)) ? rounded.toFixed(2) : String(rounded)
}

/** source 提供两侧共用的数值会话，thickness 为正式墙厚，编辑时保留未舍入的输入 */
function WallThicknessField({ source, thickness }: { source: FaceResize; thickness: number }) {
  const { numericText, reason } = useSyncExternalStore(
    source.subscribe,
    source.getSnapshot,
    source.getSnapshot,
  )
  const input = useRef<HTMLInputElement>(null)
  const editing = numericText !== undefined
  useLayoutEffect(
    /** 进入数值编辑时选中原文，离开窗口与输入框都取消 */
    () => {
      if (!editing) return
      input.current?.focus()
      input.current?.select()
      window.addEventListener('blur', source.cancel)
      return /** 结束本轮监听 */ () => window.removeEventListener('blur', source.cancel)
    },
    [editing, source],
  )
  const value = formatWallThickness(thickness)
  if (!editing)
    return (
      <Button
        variant="ghost"
        aria-label={`厚度 ${value} m`}
        className="-my-1.5 -mr-1.5 h-7 w-full justify-end px-1.5 font-mono text-xs font-normal"
        onClick={source.startNumber}
      >
        {value} m
      </Button>
    )
  return (
    <label className="-my-1.5 -mr-1.5 flex h-7 items-center justify-end gap-1 rounded-md bg-accent px-1.5">
      <Input
        ref={input}
        aria-label="厚度 (m)"
        aria-invalid={!!reason}
        inputMode="decimal"
        className="h-6 min-w-0 border-0 bg-transparent px-0 text-right font-mono text-xs shadow-none focus-visible:ring-0 md:text-xs dark:bg-transparent"
        value={numericText}
        onChange={
          /** event 保留不完整的小数原文 */ (event) => source.updateNumber(event.target.value)
        }
        onBlur={source.cancel}
        onKeyDown={
          /** event 只在输入法完成后处理确认或取消 */ (event) => {
            if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape'))
              return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Escape') source.cancel()
            else source.updateNumber(event.currentTarget.value, true)
          }
        }
      />
      <span>m</span>
    </label>
  )
}

/** selection 为当前墙，relation 给出限制，preview 使用毫米精度，bending 保留弧量测，curveField 和 thicknessField 提供弓高与墙厚编辑，linked 为联动邻墙，branchLabels 标明各分支的动作 */
function WallSelectionInfo({
  selection,
  relation,
  preview,
  bending,
  curveField,
  thicknessField,
  linked,
  branchLabels,
}: {
  selection: NonNullable<ReturnType<typeof getWallSelection>>
  relation: ReturnType<typeof getWallIndependence>
  preview: boolean
  bending: boolean
  curveField?: ReactNode
  thicknessField?: ReactNode
  linked?: readonly WallNode[]
  branchLabels?: readonly string[]
}) {
  const { wall, length, curve } = selection
  const compact = linked && !bending
  const faces = selection.arcFaces ?? selection.faces
  return (
    <>
      {/* 墙长按中心线量测，接角延伸不计入长度 */}
      <NodePropertyGroup
        title="尺寸"
        action={compact && curveField}
        fields={{
          高度: `${wall.height.toFixed(2)} m`,
          [curve || bending ? '中心线长度（弧长）' : '中心线长度']:
            `${(curve?.length ?? length).toFixed(curve || bending ? 3 : 2)} m`,
          厚度: thicknessField ?? `${wall.thickness.toFixed(preview ? 3 : 2)} m`,
          ...(curve || bending
            ? {
                弧度: `${(curve?.arc?.angle ?? 0).toFixed(3)} rad`,
                弦长: `${length.toFixed(3)} m`,
                ...(!curveField ? { 弓高: `${(wall.curveOffset ?? 0).toFixed(3)} m` } : {}),
              }
            : {}),
        }}
      >
        {!compact && curveField}
      </NodePropertyGroup>
      {faces.length ? (
        /** 按原墙方向列出各段，隔墙占用的缺口不计入墙面长度 */
        <NodePropertyGroup
          title="墙面净长"
          fields={Object.fromEntries(
            faces.map(
              /** label 与平面尺寸线共用同一编号 */ ({ label, length }) => [
                `${label} 面`,
                `${length.toFixed(2)} m`,
              ],
            ),
          )}
        />
      ) : relation.connected ? (
        <p className="border-t border-border p-3 text-muted-foreground">
          接角不完整，暂不显示墙面净长
        </p>
      ) : null}
      {linked ? (
        <div className="space-y-2 border-t border-border p-3 text-muted-foreground">
          {linked.map(
            /** side 按准备时的顺序排列，index 对应端点或分支标签 */ (side, index) => (
              <div key={side.id} className="flex items-center justify-between gap-2">
                <span>
                  {branchLabels?.[index] ??
                    (linked.length > 2
                      ? `邻墙 ${index + 1} · ${side.curveOffset ? '弦长' : '长度'}`
                      : `${linked.length === 1 ? '' : index === 0 ? '起点' : '终点'}邻墙${side.curveOffset ? '弦长' : '长'}`)}
                </span>
                <span className="whitespace-nowrap font-mono text-popover-foreground">
                  {measurePlanSegment(side.start, side.end)?.length.toFixed(3)} m
                </span>
              </div>
            ),
          )}
        </div>
      ) : (
        !relation.independent && (
          <div className="border-t border-border p-3 text-muted-foreground">
            {relation.hasAttachments ? '有挂载构件，暂不支持编辑' : '连接墙暂不支持独立编辑'}
          </div>
        )
      )}
    </>
  )
}

/** selection 是原墙，relation 提供墙网信息，tools 共用取点草稿，prepare 仅在直接编辑时调用，thicknessField 仅空闲时可用，movement 按推墙顺序配对邻墙和动作 */
function WallCurveEditor({
  selection,
  relation,
  linked,
  movement,
  thicknessField,
  tools,
  prepare,
}: {
  selection: NonNullable<ReturnType<typeof getWallSelection>>
  relation: ReturnType<typeof getWallIndependence>
  tools: InspectorTools
  linked?: readonly WallNode[]
  movement?: { neighbors: readonly WallNode[]; labels: readonly string[] }
  thicknessField?: ReactNode
  prepare: () => ReturnType<ReturnType<typeof createEditorOperations>['prepareWallCurve']>
}) {
  const { numeric, preview, updateNumber } = tools.placement
  const input = useRef<HTMLInputElement>(null)
  const editing = numeric?.text !== undefined
  useLayoutEffect(
    /** 仅在切入输入态时选中原值，后续键入不移动光标 */
    () => {
      if (editing) {
        input.current?.focus()
        input.current?.select()
      }
    },
    [editing],
  )

  /** 只在侧栏消费当前候选，指针移动不刷新整个编辑器 */
  function getCandidate() {
    const { draft } = preview.getState()
    return draft?.shape ? draft.placement : null
  }

  const draft = useSyncExternalStore(preview.subscribe, getCandidate, getCandidate)
  const volume = draft && 'volume' in draft.result ? draft.result.volume : undefined
  const current =
    draft && volume
      ? (getWallSelection(
          { ...selection.wall, curveOffset: Number(draft.candidate.curveOffset ?? 0) },
          'footprint' in volume ? volume.footprint : undefined,
        ) ?? selection)
      : selection

  /** text 是弓高原文，confirm 为真时提交，菜单已进入取点时直接接管原草稿 */
  function editCurve(text: string, confirm = false) {
    if (!numeric) {
      const curve = prepare()
      if (!curve) {
        tools.selection.setActionError('墙体或工作楼层已变化，请重新选择墙体')
        return
      }
      tools.startPlacement(curve.node, curve.commit, { shape: curve.shape })
    }
    updateNumber(text, confirm)
  }

  /* 空闲时显示整轴联动，进入弯曲后只列本次改弯涉及的邻墙 */
  const movementInfo = numeric ? undefined : movement
  const offset = current.wall.curveOffset ?? 0
  const field = (
    <div
      className={
        linked && !numeric
          ? '-my-1.5 text-muted-foreground'
          : '-mx-1.5 -mt-1.5 mb-1.5 text-muted-foreground'
      }
    >
      {editing ? (
        <label className="flex h-7 items-center justify-between gap-1 rounded-md bg-accent px-1.5">
          弓高
          {/* 单位留在输入框外，原始值不经过显示舍入 */}
          <Input
            ref={input}
            aria-label="弓高 (m)"
            className="ml-auto h-6 w-24 border-0 bg-transparent px-0 text-right font-mono text-xs text-popover-foreground shadow-none focus-visible:ring-0 md:text-xs dark:bg-transparent"
            value={numeric.text}
            onChange={
              /** event 允许暂存负号等不完整输入 */ (event) => editCurve(event.target.value)
            }
            onBlur={numeric.cancel}
            onKeyDown={
              /** event 在输入法完成后响应确认或取消 */ (event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape') {
                  event.preventDefault()
                  numeric.cancel()
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  editCurve(event.currentTarget.value, true)
                }
              }
            }
          />
          <span>m</span>
        </label>
      ) : (
        /* 整行支持点击和键盘激活，默认与尺寸读数对齐 */
        <Button
          variant="ghost"
          className="h-7 w-full justify-between px-1.5 py-0 text-xs font-normal"
          onClick={/** 使用未舍入的弓高开始编辑 */ () => editCurve(String(offset))}
        >
          弓高
          <span className="font-mono text-popover-foreground">
            {Number(offset.toFixed(3)) || offset} m
          </span>
        </Button>
      )}
      {numeric && tools.feedback && (
        <p role="status" className="px-1.5 py-1">
          {tools.feedback}
        </p>
      )}
    </div>
  )
  return (
    /** 原位编辑弓高，其他尺寸与两侧预览共用同一墙带 */
    <WallSelectionInfo
      selection={current}
      relation={relation}
      preview={false}
      bending={!!numeric}
      curveField={field}
      linked={movementInfo?.neighbors ?? linked}
      branchLabels={movementInfo?.labels}
      thicknessField={numeric ? undefined : thicknessField}
    />
  )
}

type WallDisplay = {
  node: SceneSnapshot['nodes'][string]
  roomMeasurements?: ReadonlyMap<string, RoomMeasurement>
  bridge?: readonly { node: WallNode; footprint: FloorPlanPolygon }[]
  deletionIds?: readonly string[]
  jointPreview?: ReadonlyMap<string, ReturnType<MeshPreviewSource['getSnapshot']>>
  linked?: readonly { node: WallNode; footprint?: FloorPlanPolygon; stroke?: string }[]
  footprint?: FloorPlanPolygon
  selection: NonNullable<ReturnType<typeof getWallSelection>>
  reason?: string
  conflictId?: string
  action?: ReturnType<FaceResize['getSnapshot']>['action']
  distance?: number
  cursor?: ReturnType<typeof createDrawToolCursor>
  snapLabel?: string
  guides?: readonly FloorAlignmentGuide[]
  grid?: { point: PlanPoint; step: number }
  stroke?: string
}

/** display 只包含安全位置的整组轮廓，blocked 保留首次触碰对象和原因，不把越界位置交给视口 */
function showBoundary(display: WallDisplay, blocked?: WallDragBlock): WallDisplay {
  if (!blocked) return display
  const conflictId = blocked.status === 'conflict' ? blocked.nodeId : undefined
  const reason = blocked.reason ?? `与同层构件重叠（ID 尾号 ${conflictId?.slice(-8)}），请回拖`
  return { ...display, conflictId, reason, stroke: 'var(--editor-site-invalid)' }
}

/** source 提供本次墙体编辑的唯一显示结果，render 只刷新当前视口的墙或读数 */
function WallPreview({
  source,
  render,
}: {
  source: ReturnType<typeof createFaceResize<WallDisplay>>
  render: (display: WallDisplay) => ReactNode
}) {
  return render(useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot))
}

/* 正式快照不可变，联动墙的属性行在拖动中复用同一份编号 */
const wallTitles = new WeakMap<SceneSnapshot, Map<string, string>>()

/** 按 snapshot 中墙体的顺序跨楼层编号，wallId 仍是选择、编辑和文件引用的唯一身份 */
function getWallTitle(snapshot: SceneSnapshot, wallId: string) {
  let titles = wallTitles.get(snapshot)
  if (!titles) {
    titles = new Map()
    for (const node of Object.values(snapshot.nodes)) {
      if (node.type === WallNodeSchema.shape.type.value)
        titles.set(node.id, `Wall ${titles.size + 1}`)
    }
    wallTitles.set(snapshot, titles)
  }
  return titles.get(wallId) ?? 'Wall'
}

/** initial 为正式显示，corner、thickness 和 joints 分别锁定推墙、调厚和公共角，ids 核对接缝，levels 与 operations 负责吸附和提交 */
function createCornerResize(
  initial: WallDisplay,
  corner: Extract<ReturnType<typeof prepareWallCornerMove>, { status: 'ready' }> | undefined,
  thickness:
    | {
        neighbors: WallNode[]
        preview: (face: 'A' | 'B') => (distance: number) => WallDisplay
        commit: (face: 'A' | 'B', distance: number) => boolean
        numeric?: {
          initial: number
          evaluate: (value: number) => WallDisplay
          commit: (value: number) => boolean
        }
      }
    | undefined,
  joints: Record<'start' | 'end', ReturnType<typeof prepareWallJointMove>>,
  ids: readonly string[],
  levels: ReturnType<typeof getSceneLevels>,
  operations: ReturnType<typeof createEditorOperations>,
) {
  const wall = initial.selection.wall
  const neighbors = new Set(corner?.neighbors)
  for (const side of thickness?.neighbors ?? []) neighbors.add(side)
  for (const joint of [joints.start, joints.end]) {
    for (const other of joint?.related ?? []) neighbors.add(other)
  }
  const source = createFaceResize<WallDisplay>(
    initial,
    /** face 只影响调厚方向，action 在按下时锁定，distance 始终沿原墙 A 面法向 */
    (face, action) => {
      if (action === 'resize') return thickness!.preview(face)
      const push = corner!
      const limit = createWallDragLimit(0, wall.thickness, push.validate, push.alignment)
      /** request 为吸附后的位移，distance 只量取实际显示的可行距离 */
      return (request) => {
        const { result, value: distance, blocked } = limit(request)
        if (result.status === 'unchanged') return showBoundary(initial, blocked)
        if (result.status === 'invalid') return { ...initial, reason: result.reason }
        const [node, ...affected] = result.affected
        /* 收段会改变替换列表，按原 ID 恢复面板与联动订阅顺序 */
        const linked = push.segment
          ? push.neighbors
              .filter(/** 待删节点另行隐藏 */ (side) => !result.deletionIds.includes(side.id))
              .map(
                /** 按原墙身份匹配本帧轮廓 */ (side) =>
                  affected.find(/** item 是当前接角候选 */ (item) => item.id === side.id)!,
              )
          : affected
        const bridge = result.additions.map(
          /** 两侧视口按临时 ID 取同一轮的连接墙轮廓 */ (node) => ({
            node,
            footprint: result.footprints.get(node.id)!,
          }),
        )
        const footprint = result.footprints.get(node.id)
        const selection = getWallSelection(node, footprint, push.segment ? undefined : ids)
        if (!selection) return { ...initial, reason: '无法计算接角尺寸' }
        const conflict = blocked?.status === 'conflict' ? blocked : undefined
        const blockedBridge = bridge.some(
          /** 任一端受阻都取消整组提交 */ (item) => item.node.id === conflict?.wallId,
        )
        const reason = conflict
          ? `${conflict.wallId === node.id ? '主墙' : blockedBridge ? '连接墙' : '邻墙'}受阻 · ${conflict.reason}，请回拖`
          : blocked?.reason
        return {
          node,
          selection,
          footprint,
          bridge,
          deletionIds: result.deletionIds,
          roomMeasurements: result.status === 'clear' ? result.roomMeasurements : undefined,
          distance,
          reason,
          conflictId: conflict?.nodeId,
          linked: linked.map(
            /** side 和主墙使用同一轮接角轮廓 */ (side) => ({
              node: side,
              footprint: result.footprints.get(side.id),
              stroke: reason ? 'var(--editor-site-invalid)' : 'var(--editor-node-hover)',
            }),
          ),
        }
      }
    },
    /** 按 action 复核最终 distance，调厚保留抓取面 face */ (face, distance, action) =>
      action === 'resize'
        ? thickness!.commit(face, distance)
        : operations.commitWallCornerMove(levels.snapshot, wall.id, distance),
    /** endpoint 绑定原公共端，拖动时排除所有活动墙，不吸回旧角或自动拆墙 */
    (endpoint) => {
      const joint = joints[endpoint]!
      const limit = createWallDragLimit(wall[endpoint] as PlanPoint, wall.thickness, joint.validate)
      /** point 为楼层落点，mode 与 step 取当前档位，free 只关闭吸附 */
      return (point, { mode, step }, free) => {
        const origin = wall[endpoint]
        const atOrigin = point[0] === origin[0] && point[1] === origin[1]
        const grid = !atOrigin && !free && mode === 'grid'
        const lines = !atOrigin && !free && mode === 'lines'
        const raw = grid ? snapPointToGrid(point, step) : point
        const alignment = resolveFloorPointAlignment(
          raw,
          levels.snapshot,
          levels.registry,
          wall.parentId,
          joint.moving,
          lines ? 'snap' : 'reference',
        )
        const target: PlanPoint = [raw[0] + alignment.offset[0], raw[1] + alignment.offset[1]]
        const { result, blocked } = limit(target)
        return {
          /** 同帧发布全部活动端和受影响的远端收口 */
          preview() {
            if (result.status === 'unchanged') return showBoundary(initial, blocked)
            if (result.status === 'invalid') return { ...initial, reason: result.reason }
            const [node, ...peers] = result.replacements
            const footprint = result.footprints.get(node.id)
            const selection = getWallSelection(node, footprint, ids)
            if (!selection) return { ...initial, reason: '无法计算公共角尺寸' }
            const conflict = blocked?.status === 'conflict' ? blocked : undefined
            const jointPreview = new Map<string, ReturnType<MeshPreviewSource['getSnapshot']>>()
            for (const other of joint.related) {
              if (!result.changed.has(other.id)) continue
              const peer = peers.find(
                /** 按正式身份匹配另一侧的活动端 */ (side) => side.id === other.id,
              )
              /* 固定墙只换显示对象，让渲染器读取候选轮廓，正式节点不参与写入 */
              jointPreview.set(other.id, {
                node: peer ?? { ...other },
                footprint: result.footprints.get(other.id),
                stroke: peer
                  ? conflict
                    ? 'var(--editor-site-invalid)'
                    : 'var(--editor-node-hover)'
                  : undefined,
              })
            }
            return {
              node,
              footprint,
              selection,
              jointPreview,
              linked: peers.map(/** side 与主墙共用同一落点 */ (side) => ({ node: side })),
              guides: joint.sliding || blocked ? undefined : alignment.guides,
              grid: grid && !joint.sliding && !blocked ? { point: target, step } : undefined,
              snapLabel: joint.sliding
                ? '公共角 · 沿贯通轴滑动'
                : grid
                  ? `公共角 · 网格 ${step} m`
                  : lines
                    ? '公共角 · 对齐线'
                    : '公共角 · 自由',
              reason: blocked?.reason,
              conflictId: conflict?.nodeId,
            }
          },
          /** 松手按最终位置重新验证整组 */
          confirm() {
            if (!blocked) operations.commitWallJointMove(levels.snapshot, wall.id, endpoint, target)
          },
        }
      }
    },
    undefined,
    corner?.alignment === undefined ? false : { alignment: corner.alignment },
    thickness?.numeric,
  )
  const related = new Map<string, MeshPreviewSource>()
  for (const neighbor of neighbors) {
    const original = { node: neighbor }
    const hidden = { node: neighbor, hidden: true }
    related.set(neighbor.id, {
      subscribe: source.subscribe,
      /** 推墙和调厚使用不同邻墙集合，按正式 ID 订阅，取消或未参与时恢复原墙 */
      getSnapshot: () => {
        const state = source.getSnapshot()
        if (state.deletionIds?.includes(neighbor.id)) return hidden
        if (state.jointPreview) return state.jointPreview.get(neighbor.id) ?? original
        return (
          state.linked?.find(/** side 只匹配本次候选 */ (side) => side.node.id === neighbor.id) ??
          original
        )
      },
    })
  }
  return {
    ...source,
    related,
    /** face 与 release 锁定抓取侧和取消入口，action 按各自的编辑资格开始 */
    start(face: 'A' | 'B', release: () => void, action?: 'resize' | 'move') {
      return !!(action === 'move' ? corner : thickness) && source.start(face, release, action)
    },
    /** endpoint 只允许已确定的公共角，release 由抓取视口提供 */
    startEndpoint(endpoint: 'start' | 'end', release: () => void) {
      return !!joints[endpoint] && source.startEndpoint(endpoint, release)
    },
  }
}

/** selection 的贯通墙可能在中点被支墙遮住，两侧手柄共用最长连续墙面区间的轴心 */
function wallHandleCenter(selection: WallDisplay['selection']): PlanPoint {
  const {
    center,
    sideA,
    sideB,
    normal: [nx, nz],
  } = selection
  if (sideA.length < 2 && sideB.length < 2) return center

  /** point 为墙面净长的端点，投影到以墙心为原点的有向中心线 */
  function station(point: PlanPoint) {
    return (point[0] - center[0]) * nz - (point[1] - center[1]) * nx
  }

  let length = 0
  let offset = 0
  for (const a of sideA) {
    for (const b of sideB) {
      const start = Math.max(station(a.start), station(b.start))
      const end = Math.min(station(a.end), station(b.end))
      if (end - start <= length) continue
      length = end - start
      offset = (start + end) / 2
    }
  }
  return [center[0] + nz * offset, center[1] - nx * offset]
}

/** 从 node 和同一快照的 levels 计算正式轮廓，operations 只在松手时提交 */
export const inspectWall: InspectNode = (node, levels, operations) => {
  const wall = WallNodeSchema.parse(node)
  const footprint = levels.footprints.get(wall.id)
  const {
    relation,
    corner,
    joints,
    bend,
    thickness: validator,
    splitDisabledReason,
    endpointReasons,
  } = prepareWallActions(wall, levels.snapshot, levels.registry)
  const selection = getWallSelection(wall, footprint, relation.connectedWallIds)
  if (!selection) return
  const initial: WallDisplay = { node, selection, footprint }
  const { normal } = selection
  /** distance 沿原墙 A 面法向，预览与提交共用同一楼层位移 */
  function thicknessDelta(distance: number): PlanPoint {
    return [normal[0] * distance, normal[1] * distance]
  }
  /** face 指定抓取侧，distance 为释放时的总位移，宿主按原快照复核 */
  function commitThickness(face: 'A' | 'B', distance: number) {
    return operations.commitWallThickness(levels.snapshot, node.id, face, thicknessDelta(distance))
  }
  /** 独立推墙按本次按下的正式快照准备校验和行程，取消时随会话释放 */
  function prepare() {
    const move = createWallMoveValidator(node.id, levels.snapshot, levels.registry)
    return move.status === 'ready' ? move.constrain :
      /** 原快照已不满足独立编辑条件时只提供限制提示 */ () => ({ result: move, value: 0, blocked: move })
  }

  /** result 是同层校验后的候选，几何无效时保留原墙，能绘制的冲突墙仍显示实际位置 */
  function preview(
    result: ReturnType<ReturnType<typeof prepare>>['result'] | { status: 'clear'; candidate: typeof wall },
  ): WallDisplay {
    if (result.status === 'unchanged') return initial
    if (result.status === 'invalid' && !('candidate' in result))
      return { ...initial, reason: result.reason }
    const footprint =
      'volume' in result && result.volume && 'footprint' in result.volume
        ? result.volume.footprint
        : undefined
    const selection = getWallSelection(result.candidate, footprint, relation.connectedWallIds)
    const conflictId = result.status === 'conflict' ? result.nodeId : undefined
    const reason =
      result.status === 'invalid'
        ? result.reason
        : conflictId
          ? `与同层构件重叠（ID 尾号 ${conflictId.slice(-8)}），请回拖`
          : undefined
    return {
      node: selection ? result.candidate : node,
      footprint: selection ? footprint : initial.footprint,
      selection: selection ?? initial.selection,
      conflictId,
      reason,
      stroke: reason ? 'var(--editor-site-invalid)' : undefined,
    }
  }

  /** validator 按正式快照锁定调厚范围，原节点会让视口复用旧轮廓，每面邻墙只创建一次同 ID 预览对象 */
  function prepareThickness(validator: ReturnType<typeof createWallThicknessValidator>) {
    if (validator.status !== 'ready') return
    const { neighbors = [], validate, validateValue } = validator
    const sides = neighbors.map(/** side 保留正式端点与尺寸 */ (side) => ({ ...side }))
    /** result 是手柄或输入框共用的墙带，邻墙只换接角，不写正式节点 */
    function showThickness(result: ReturnType<typeof validate>): WallDisplay {
      const display = preview(result)
      const plans = result.footprints
      if (!plans) return display
      return {
        ...display,
        roomMeasurements: result.roomMeasurements,
        linked: sides.map(
          /** side 通过原 ID 读取同批接角 */ (side) => ({
            node: side,
            footprint: plans.get(side.id),
            stroke: display.reason ? 'var(--editor-site-invalid)' : 'var(--editor-node-hover)',
          }),
        ),
      }
    }
    return {
      neighbors,
      commit: commitThickness,
      numeric: validateValue
        ? {
            initial: wall.thickness,
            /** value 为目标墙厚，直接复用占用与接角校验 */
            evaluate(value: number) {
              const result = validateValue(value)
              const display = showThickness(result)
              return result.status === 'conflict'
                ? { ...display, reason: '与同层构件重叠，请调整厚度' }
                : display
            },
            /** value 松手或确认时均由宿主按当前快照复核 */
            commit: (value: number) =>
              operations.commitWallThickness(levels.snapshot, node.id, value),
          }
        : undefined,
      /** face 绑定抓取侧，调厚手柄只限制指针位移，精确输入仍使用 validateValue */
      preview(face: 'A' | 'B') {
        const limit = createWallDragLimit(0, wall.thickness, /** distance 投影回楼层坐标 */ (distance: number) =>
          validate(face, thicknessDelta(distance)))
        return /** distance 是手柄总位移 */ (distance: number) => {
          const { result, blocked } = limit(distance)
          return showBoundary(showThickness(result), blocked)
        }
      },
    }
  }

  const canBend = bend.status === 'ready'
  const settings = prepareThickness(validator)
  const thickness = relation.connected ? settings : undefined
  const anchor = thickness ? wallHandleCenter(selection) : selection.center
  /** center 是当前墙心，推墙时跟随平移，调厚时沿用原墙面位置，避免净长变化导致手柄跳臂 */
  function handleCenter(center: PlanPoint): PlanPoint {
    const origin = initial.selection.center
    if (anchor === origin) return center
    return [center[0] + (anchor[0] - origin[0]), center[1] + (anchor[1] - origin[1])]
  }

  const editableEndpoints = relation.independent
    ? undefined
    : { start: joints.start?.owners, end: joints.end?.owners }
  /* T/X 接的多面邻墙共用一个接点，按选中时的原 ID 标明动作，避免每帧扫描文档 */
  const linkedWalls =
    corner?.status === 'ready'
      ? corner.neighbors
      : (thickness?.neighbors ??
        (joints.start || joints.end
          ? [joints.start?.related[0], joints.end?.related[0]].filter(
              /** side 只列活动端的直接邻墙 */ (side): side is WallNode => !!side,
            )
          : undefined))
  const roles = corner?.status === 'ready' ? corner.roles : undefined
  /* 分支调厚不沿用推墙的伸缩关系，对角线两端的四面邻墙也按正式编号区分 */
  const thicknessLabels =
    thickness &&
    (roles || corner?.status !== 'ready' || corner.segment || thickness.neighbors.length > 2)
      ? thickness.neighbors.map(
          /** side 的节点字段保持不变 */ (side) =>
            `仅更新接缝 · ${getWallTitle(levels.snapshot, side.id)}`,
        )
      : undefined
  const segment = corner?.status === 'ready' && corner.segment
  const moveLabel =
    segment && corner.middle
      ? corner.alignment
        ? '中段推移'
        : '中段推移并补两端'
      : segment && !corner.alignment
        ? '单段推移并补墙'
        : '墙体平移'
  const segmentIssue =
    corner?.status === 'invalid' && 'blockedId' in corner ? corner.reason : undefined
  /* 弯曲输入和普通属性栏共用同一份限制，合并两端相同的原因 */
  const { start, end } = endpointReasons
  const endpointIssue =
    start && start === end
      ? `两端 · ${start}`
      : [start && `起点 · ${start}`, end && `终点 · ${end}`].filter(Boolean).join('；')
  const thicknessIssue =
    validator.status === 'invalid' && !relation.hasAttachments ? validator.reason : undefined
  const restrictions = (segmentIssue || thicknessIssue || endpointIssue) && (
    <div className="space-y-1 break-all border-t border-border p-3 text-muted-foreground">
      {segmentIssue && <p>{segmentIssue}</p>}
      {thicknessIssue && <p>{thicknessIssue}</p>}
      {endpointIssue && <p data-wall-endpoint-reason>{endpointIssue}</p>}
    </div>
  )
  const branchLabels =
    segment && corner.middle
      ? ['起点邻段固定', '终点邻段固定', '起点连接墙', '终点连接墙']
      : segment && corner.cutEnd
        ? corner.neighbors.length === (corner.alignment ? 2 : 1)
          ? ['切点邻段固定', '连接墙伸缩']
          : ['墙角邻墙伸缩', '切点邻段固定', '连接墙伸缩']
        : segment
          ? ['底边伸缩', '共墙联动', '邻段固定', '连接墙伸缩']
          : wall.curveOffset && linkedWalls?.length === 3
            ? ['起点邻墙伸缩', '终点邻墙伸缩', '对边仅更新接缝']
            : roles &&
              linkedWalls?.map(
                /** side 对应固定的预览订阅顺序 */ (side) => {
                  const role = roles.get(side.id)
                  const action =
                    role === 'translate' ? '同轴联动' : role === 'fixed' ? '端点固定' : '伸缩'
                  return `${action} · ${getWallTitle(levels.snapshot, side.id)}`
                },
              )
  const resize = relation.independent
    ? createFaceResize(
        initial,
        /** face 与 action 按下时固定，整次手势共用快照和起点 */
        (face, action) => {
          if (action === 'resize') return settings!.preview(face)
          const limit = prepare()
          /** distance 为沿墙体 A 面法向的总位移，不叠加上一帧变化 */
          return (distance) => {
            const limited = limit(distance)
            return showBoundary({ ...preview(limited.result), distance: limited.value }, limited.blocked)
          }
        },
        /** face 和 distance 沿用预览法向，action 指定松手复核的操作 */
        (face, distance, action) =>
          action === 'move'
            ? operations.commitWallMove(levels.snapshot, node.id, distance)
            : commitThickness(face, distance),
        /** endpoint 固定本轮活动端，吸附只作用于输入点 */
        (endpoint) => {
          const validator = createWallEndpointValidator(
            node.id,
            endpoint,
            levels.snapshot,
            levels.registry,
          )
          const targets = collectWallSnapTargets(
            levels.levelNodes.filter(/** 排除被拖墙的旧端与墙身 */ (other) => other.id !== node.id),
            wall.parentId,
            levels.footprints,
          )
          const cursor = createDrawToolCursor(0.5)
          cursor.setTargets(targets.endpoints, undefined, targets.bodies)
          /** point 是楼层落点，mode 和 step 跟随摆放设置，free 关闭吸附，distance 复用绘墙拾取 */
          return (point, { mode, step }, free, distance) => {
            /* 原端点可能不在当前网格上，点按或拖回原位时保持原坐标 */
            const original = wall[endpoint]
            const atOrigin = point[0] === original[0] && point[1] === original[1]
            const grid = !free && mode === 'grid'
            const lines = !free && mode === 'lines'
            /* 正式端点、中点和墙身优先于网格和普通对齐，命中后不再平移接点 */
            const picking = !wall.curveOffset && !atOrigin && (grid || lines) && distance
            if (picking) cursor.onMove(point, undefined, picking, { step, grid })
            const hit = cursor.store.getState()
            const joined = picking && (hit.endpoint || hit.midpoint || hit.body) ? hit.point : null
            const raw = joined ?? (grid && !atOrigin ? snapPointToGrid(point, step) : point)
            const alignment = resolveFloorPointAlignment(
              raw,
              levels.snapshot,
              levels.registry,
              wall.parentId,
              node.id,
              lines && !atOrigin && !joined ? 'snap' : 'reference',
            )
            const [dx, dz] = alignment.offset
            const target: PlanPoint = [raw[0] + dx, raw[1] + dz]
            const { result, blocked } = validator.status === 'ready'
              ? validator.constrain(target, !!joined) : { result: validator, blocked: validator }
            return {
              /** 拖动帧只生成显示结果，复用按下时准备的校验器 */
              preview() {
                return {
                  ...showBoundary(preview(result), blocked),
                  cursor: joined && !blocked ? cursor : undefined,
                  guides: joined || blocked ? undefined : alignment.guides,
                  grid: grid && !atOrigin && !joined && !blocked ? { point: target, step } : undefined,
                  snapLabel:
                    'splitCount' in result && result.splitCount
                      ? `将分段 ${result.splitCount} 面墙`
                      : joined
                        ? '接墙'
                        : grid
                          ? `网格 ${step} m`
                          : lines
                            ? '对齐线'
                            : '自由',
                }
              },
              /** 松手只交付最终落点，由宿主按最新快照校验 */
              confirm() {
                if (!blocked) operations.commitWallEndpoint(levels.snapshot, node.id, endpoint, target, !!joined)
              },
            }
          }
        },
        undefined,
        false,
        settings?.numeric,
      )
    : corner?.status === 'ready' || thickness || joints.start || joints.end
      ? createCornerResize(
          initial,
          corner?.status === 'ready' ? corner : undefined,
          thickness,
          joints,
          relation.connectedWallIds,
          levels,
          operations,
        )
      : undefined

  const thicknessField =
    resize && settings?.numeric ? (
      /** 直墙和弧墙尺寸栏共用的精确墙厚输入 */
      <WallThicknessField source={resize} thickness={wall.thickness} />
    ) : undefined

  /** render 从同一份候选读取墙体、尺寸及限制 */
  function display(render: (current: WallDisplay) => ReactNode) {
    return resize ? (
      /** 局部订阅侧面编辑预览 */
      <WallPreview source={resize} render={render} />
    ) : (
      render(initial)
    )
  }

  return {
    resize,
    roomPreview: resize && {
      subscribe: resize.subscribe,
      /** 标签只订阅手柄已求得的净区，取消手势后回到正式读数 */
      getSnapshot: () => resize.getSnapshot().roomMeasurements,
    },
    planActionAnchor: selection.center,
    editor: canBend
      ? /** tools 提供当前编辑会话 */ (tools) => (
          <>
            {!tools.placement.numeric && restrictions}
            {/* 独立墙和固定端墙组共用精确弓高编辑 */}
            <WallCurveEditor
              selection={selection}
              relation={relation}
              linked={bend.neighbors ?? linkedWalls}
              movement={
                roles && linkedWalls && branchLabels
                  ? { neighbors: linkedWalls, labels: branchLabels }
                  : undefined
              }
              thicknessField={thicknessField}
              tools={tools}
              prepare={
                /** 直接编辑时按正式快照准备校验器 */ () =>
                  operations.prepareWallCurve(levels.snapshot, wall.id)
              }
            />
          </>
        )
      : undefined,
    wallMove: {
      snapshot: levels.snapshot,
      selection,
      relation,
      curveDisabledReason: bend.status === 'invalid' ? bend.reason : undefined,
      splitDisabledReason,
      disabledReason:
        segmentIssue ??
        (relation.independent
          ? undefined
          : corner?.status === 'ready'
            ? segment
              ? '拖动墙面箭头只推选中段，自动处理连接墙'
              : '请拖动墙面箭头，邻墙将同步伸缩'
            : wall.curveOffset && corner?.status === 'invalid'
              ? corner.reason
              : joints.start || joints.end
                ? '请拖动公共角，当前连接不支持整墙平移'
                : relation.hasAttachments
                  ? '挂载墙暂不支持移动'
                  : (corner?.reason ?? '连接墙暂不支持独立移动')),
    },
    title: getWallTitle(levels.snapshot, wall.id),
    content: display(
      /** selection、linked、action、reason 与画布同帧更新 */ ({
        selection,
        linked,
        action,
        reason,
      }) => (
        <>
          {action === 'curve' && (
            <p role="status" className="border-t border-border p-3">
              弓高 {(selection.wall.curveOffset ?? 0).toFixed(3)} m · {reason ?? '松手确认'}
            </p>
          )}
          {!action && restrictions}
          {/* 墙体专属尺寸和限制 */}
          <WallSelectionInfo
            selection={selection}
            relation={relation}
            thicknessField={!action || action === 'number' ? thicknessField : undefined}
            linked={
              linked?.map(/** side 为当前帧的联动墙 */ (side) => side.node) ??
              (action === 'resize' || action === 'number' ? thickness?.neighbors : linkedWalls)
            }
            branchLabels={
              action === 'endpoint'
                ? linked?.map(
                    /** side 按墙名区分同一接点的两条活动臂 */ (side) =>
                      `联动 · ${getWallTitle(levels.snapshot, side.node.id)}`,
                  )
                : action === 'resize' || action === 'number'
                  ? thicknessLabels
                  : (branchLabels ?? thicknessLabels)
            }
            preview={selection !== initial.selection}
            bending={action === 'curve'}
          />
        </>
      ),
    ),
    feedback: display(
      /** reason 和 conflictId 来自本次占用和几何检查 */ ({
        selection,
        reason,
        conflictId,
        action,
        snapLabel,
        deletionIds,
        bridge,
        distance = 0,
      }) => (
        <span
          data-conflict-node-id={conflictId}
          className={reason ? 'text-destructive' : undefined}
        >
          {action === 'curve'
            ? `弓高 ${(selection.wall.curveOffset ?? 0).toFixed(3)} m · ${reason ?? '松手确认'}`
            : action === 'endpoint'
              ? `端点预览 ${selection.curve ? '弧长 ' : ''}${(selection.curve?.length ?? selection.length).toFixed(3)} m · ${((selection.angle * 180) / Math.PI).toFixed(1)}° · ${snapLabel ? `${snapLabel} · ` : ''}${reason ?? '松手确认'}`
              : reason && selection === initial.selection
                ? reason
                : action === 'move'
                  ? `${deletionIds?.length ? (bridge?.length ? '跨点换墙' : '回齐收墙') : moveLabel} ${Math.abs(distance).toFixed(3)} m · ${reason ?? '松手确认'}`
                  : action === 'number'
                    ? `墙厚预览 ${formatWallThickness(selection.wall.thickness)} m · ${reason ?? 'Enter 确认 · Esc 取消'}`
                    : `墙厚预览 ${selection.wall.thickness.toFixed(3)} m · ${reason ?? '松手确认'}`}
        </span>
      ),
    ),
    /** view 提供本帧平面比例、朝向和可见区域 */
    plan: (view) =>
      display(
        /** selection 提供同一墙带与手柄位置，bridge 是尚未提交的连接墙 */ ({
          selection,
          reason,
          guides,
          cursor,
          action,
          bridge,
        }) => (
          <>
            {bridge?.map(
              /** node 和 footprint 按原端序配对 */ ({ node, footprint }) => (
                <polygon
                  key={node.id}
                  data-wall-bridge={node.id}
                  points={footprint.outer.join(' ')}
                  fill={reason ? 'var(--editor-site-invalid)' : 'var(--editor-node-hover)'}
                  fillOpacity={0.55}
                  pointerEvents="none"
                />
              ),
            )}
            {/* 墙带斜线、端点和长度标注 */}
            <WallPlanSelection
              selection={selection}
              relation={relation}
              invalid={!!reason}
              bending={action === 'curve'}
              heading={view.heading}
            />
            {/* 楼层角点到当前活动端的参考线 */}
            {guides && (
              <AlignmentGuides2D
                guides={guides}
                pixelsPerMeter={view.pixelsPerMeter}
                heading={view.heading}
              />
            )}
            {/* 接墙沿用绘制时的绿色端点、三角中点和墙身提示 */}
            {cursor && (
              <DrawToolCursor
                {...view}
                source={cursor}
                snapOnly
                icon={null}
                color="var(--editor-alignment-line)"
                endpointColor="var(--editor-snap-endpoint)"
              />
            )}
            {/* 平面端点、调厚圆点和平移箭头 */}
            {resize && action !== 'number' && (
              <FaceResizeHandles
                source={resize}
                moveOnly={!relation.independent && !thickness}
                hideMove={!relation.independent && corner?.status !== 'ready'}
                editableEndpoints={editableEndpoints}
                endpoints={selection.wall}
                center={handleCenter(selection.center)}
                angle={selection.angle}
                size={selection.wall.thickness}
                height={wall.height / 2}
                plan={view}
              />
            )}
          </>
        ),
      ),
    /** palette 提供主题颜色，reference 为标注提供世界参考 */
    scene: (palette, reference) =>
      display(
        /** selection 控制端棱与圆点，bridge 和平面共用同一份接角 */ ({
          selection,
          reason,
          guides,
          grid,
          cursor,
          action,
          bridge,
        }) => (
          <>
            {/* 临时连接墙不参与三维拾取 */}
            {bridge?.map(
              /** node 的临时 ID 在本次拖动中保持稳定 */ ({ node, footprint }) => (
                /** 连接墙共用正式渲染器的接角几何 */
                <WallRenderer key={node.id} node={node} footprint={footprint} preview />
              ),
            )}
            {/* 端点网格沿用楼层局部坐标 */}
            {grid && (
              <PlacementGrid
                position={[grid.point[0], 0, grid.point[1]]}
                step={grid.step}
                color={palette.gridColor}
              />
            )}
            {/* 统一使用平面侧的对齐结果 */}
            {guides && (
              <AlignmentGuides3D
                local
                guides={guides}
                reference={reference}
                colors={{ line: palette.alignmentLineColor, marker: palette.selectionColor }}
              />
            )}
            {/* 墙端竖向虚线 */}
            <WallSceneSelection
              selection={selection}
              bending={action === 'curve'}
              color={reason ? palette.invalidColor : palette.resize.ring}
            />
            {/* 三维标签和竖线与平面共享唯一命中 */}
            {cursor && (
              <DrawToolCursor
                source={cursor}
                snapOnly
                icon={null}
                reference={reference}
                gridColor={palette.gridColor}
                color={palette.alignmentLineColor}
                endpointColor={palette.endpointColor}
              />
            )}
            {/* 三维端点、调厚圆点和平移箭头 */}
            {resize && action !== 'curve' && action !== 'number' && (
              <FaceResizeHandles
                source={resize}
                moveOnly={!relation.independent && !thickness}
                hideMove={!relation.independent && corner?.status !== 'ready'}
                editableEndpoints={editableEndpoints}
                endpoints={selection.wall}
                center={handleCenter(selection.center)}
                angle={selection.angle}
                size={selection.wall.thickness}
                height={wall.height / 2}
                reference={reference}
                colors={
                  reason ? { dot: palette.invalidColor, ring: palette.resize.ring } : palette.resize
                }
              />
            )}
          </>
        ),
      ),
  }
}

/** node 已按 Block 类型分派，沿局部轴量测顶点范围，整体旋转不改变尺寸 */
export const inspectBlock: InspectNode = (node) => {
  const block = node as BlockNode
  const bounds = getBlockDisplayBounds(block.topology.vertices)
  if (!bounds) return
  const { min, max } = bounds
  return {
    title: 'Block',
    content: (
      /** 挤出或倾斜后仍显示包围盒跨度，避免误作单条边长 */
      <NodePropertyGroup
        title="局部包围盒"
        fields={{
          '宽度 X': `${(max[0] - min[0]).toFixed(2)} m`,
          '高度 Y': `${(max[1] - min[1]).toFixed(2)} m`,
          '深度 Z': `${(max[2] - min[2]).toFixed(2)} m`,
        }}
      />
    ),
  }
}
