/** 从最新正式快照复核编辑意图，确认后只发布一次 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  createWallCurveValidator,
  createWallEndpointValidator,
  createWallMoveValidator,
  createWallNode,
  createWallPolygonChanges,
  createWallPolygonValidator,
  createWallThicknessValidator,
  planRoomAdditions,
  planWallMerge,
  prepareWallCornerMove,
  prepareWallJointMove,
  prepareWallSplit,
  roomDefinition,
  wallDefinition,
} from '@gl/architecture'
import {
  checkFloorPlacement,
  type createSceneStore,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  getFloorContext,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { type FloorMoveTarget, type PlacementNode, resolveFloorMove } from '@gl/editor-web'
import {
  type BlockNode,
  blockDefinition,
  extrudeBlockSelection,
  rotateBlockComponents,
  SiteNodeSchema,
  scaleBlockComponents,
  translateBlockComponents,
} from '@gl/nodes'
import type { PlanPoint, PlanReference } from '@gl/viewer-web'
import { type DrawTool, polygonTool } from './drawing-tools'
import { getSceneLevels } from './scene-levels'

/* sceneStore 与 registry 属于同一会话，getActiveLevelId 读取当前工作层，siteId 固定手势开始的场地 */
export function createEditorOperations(
  sceneStore: ReturnType<typeof createSceneStore>,
  registry: NodeRegistry,
  getActiveLevelId: () => string | null,
  siteId?: string,
) {
  /* 对已完成吸附的 node 复核最终位置，movingNodeId 只排除本次移动原件 */
  function checkCommit(node: PlacementNode, movingNodeId?: string) {
    return placementIssue(validatePlacement(node, movingNodeId))
  }

  /* result 统一给预览和确认提供楼层判定原因 */
  function placementIssue(result: FloorPlacementResult) {
    switch (result.status) {
      case 'clear':
        return null
      case 'invalid':
        return result.reason
      case 'conflict':
        return '与同层构件重叠'
      case 'unsupported':
        return '当前构件不支持楼层摆放'
    }
  }

  /* source 是按下时的正式节点，translation 为组件变换产生的拓扑候选，冲突实体只供显示 */
  function previewMeshTranslation(
    source: SceneSnapshot['nodes'][string],
    translation:
      | ReturnType<typeof translateBlockComponents>
      | ReturnType<typeof rotateBlockComponents>,
  ) {
    if (sceneStore.getState().nodes[source.id] !== source)
      return { reason: '构件已变化，请重新拖动' }
    if (!translation.success) {
      /* 越界候选只用于双视口，reason 始终阻止正式发布。碰撞时保留起始实体 */
      if ('preview' in translation && translation.preview) {
        const candidate = translation.preview
        const error = placementIssue(validatePlacement(candidate, source.id))
        if (error) return { reason: translation.issue.message + '，' + error }
        const degrees = Number(((translation.safeAngle * 180) / Math.PI).toFixed(4))
        return {
          candidate,
          reason: translation.issue.message + '，预览停在 ' + degrees + '°，松手取消',
        }
      }
      return { reason: translation.issue.message }
    }
    const candidate = translation.data
    if (candidate === source) return { reason: null }
    const result = validatePlacement(candidate, source.id)
    return {
      candidate: result.status === 'clear' || result.status === 'conflict' ? candidate : undefined,
      reason: placementIssue(result),
    }
  }

  /* reference、source 和 selection 固定启动时的楼层与面，distance 来自确认点击的最终测量 */
  function commitBlockExtrusion(
    reference: PlanReference,
    source: SceneSnapshot['nodes'][string],
    selection: Parameters<typeof extrudeBlockSelection>[1],
    distance: number,
  ) {
    return commitBlockTransform(reference, source, selection, distance, extrudeBlockSelection)
  }

  /* reference 和 source 固定按下时的参考面与节点，selection 和 delta 为锁定组件与释放位移 */
  function commitBlockTranslation(
    reference: PlanReference,
    source: SceneSnapshot['nodes'][string],
    selection: Parameters<typeof translateBlockComponents>[1],
    delta: readonly [number, number, number],
  ) {
    return commitBlockTransform(reference, source, selection, delta, translateBlockComponents)
  }

  /* reference、source 与 selection 固定按下时的上下文，factors 为松手时重算的局部倍率 */
  function commitBlockScale(
    reference: PlanReference,
    source: SceneSnapshot['nodes'][string],
    selection: Parameters<typeof scaleBlockComponents>[1],
    factors: readonly [number, number, number],
  ) {
    return commitBlockTransform(reference, source, selection, factors, scaleBlockComponents)
  }

  /* reference、source 和 selection 固定按下时的上下文，rotation 为释放时的局部轴和弧度 */
  function commitComponentRotation(
    reference: PlanReference,
    source: SceneSnapshot['nodes'][string],
    selection: Parameters<typeof rotateBlockComponents>[1],
    rotation: Parameters<typeof rotateBlockComponents>[2],
  ) {
    return commitBlockTransform(reference, source, selection, rotation, rotateBlockComponents)
  }

  /* 复核 reference 和 source 后，用 transform 对原选择 selection 应用最终参数 values */
  function commitBlockTransform<T>(
    reference: PlanReference,
    source: SceneSnapshot['nodes'][string],
    selection: Parameters<typeof translateBlockComponents>[1],
    values: T,
    transform: (
      node: BlockNode,
      selection: Parameters<typeof translateBlockComponents>[1],
      values: T,
    ) => ReturnType<typeof translateBlockComponents>,
  ) {
    /* 插件只允许正式 Block 进入组件变换，快照身份由预览和确认共用的入口复核 */
    if (source.type !== blockDefinition.type) return '构件已变化，请重新拖动'
    if (source.parentId !== getActiveLevelId()) return '构件所属楼层已切换'
    /* 楼栋和楼层可独立于构件更新，世界坐标系变化后旧射线失效 */
    const { activeLevel, building, x, y, z } = getSceneLevels(
      sceneStore.getState(),
      registry,
      source.parentId,
    )
    const [startX, startY, startZ] = reference.origin
    if (
      activeLevel?.id !== source.parentId ||
      !building ||
      x !== startX ||
      y + activeLevel.elevation !== startY ||
      z !== startZ ||
      building.rotation !== reference.rotation
    )
      return '楼层参考面已变化，请重新拖动'
    const result = transform(source as BlockNode, selection, values)
    if (!result.success) return result.issue.message
    const { candidate, reason } = previewMeshTranslation(source, result)
    if (reason || !candidate) return reason
    return sceneStore.updateNode(source.id, { topology: candidate.topology })
      ? null
      : '未能完成组件变换'
  }

  /* 对比 previousBoundary 和当前场地，防止把过时手势的 points 写入新轮廓 */
  function commitSiteBoundary(
    points: readonly PlanPoint[],
    previousBoundary: readonly PlanPoint[],
  ) {
    if (!siteId) return false
    const current = SiteNodeSchema.safeParse(sceneStore.getState().nodes[siteId])
    const currentBoundary = current.success ? current.data.boundary : undefined
    if (currentBoundary?.length !== previousBoundary.length) return false
    const matches = currentBoundary.every(
      /* 将当前的 [x, z] 与手势开始时相同 index 的坐标比较 */
      ([x, z], index) => {
        const previous = previousBoundary[index]
        return previous?.[0] === x && previous[1] === z
      },
    )
    return matches && sceneStore.updateNode(siteId, { boundary: points })
  }

  /*
   * 从最新快照校验 node 的占用范围和 alignmentMode，并确认仍属于当前工作楼层
   * movingNodeId 是移动时排除的原构件
   */
  function validatePlacement(
    node: PlacementNode,
    movingNodeId?: string,
    alignmentMode?: FloorAlignmentMode,
  ) {
    const result = checkFloorPlacement(node, sceneStore.getState(), registry, {
      movingNodeId,
      alignmentMode,
    })
    return 'volume' in result && result.volume.levelId !== getActiveLevelId()
      ? ({ status: 'invalid', reason: '构件所属楼层已切换' } as const)
      : result
  }

  /* tool 按最终对角或端点 first 与 opposite 构造 levelId 所属的墙组 */
  function commitTwoPointDrawing(
    tool: DrawTool,
    levelId: string,
    first: PlanPoint,
    opposite: PlanPoint,
  ) {
    if (tool.shape === 'polygon') return '多边形尚未闭合'
    return commitDrawnWalls(tool, levelId, [first], opposite)
  }

  /* 用最新快照复核 levelId 的 points 与 point，已有闭合路径由文档保留 */
  function commitPolygon(levelId: string, points: readonly PlanPoint[], point: PlanPoint) {
    return commitDrawnWalls(polygonTool, levelId, points, point)
  }

  /** 按 tool 画法在最新 levelId 墙网上复核 points 与 point，闭合时将新房间和墙一起发布 */
  function commitDrawnWalls(
    tool: DrawTool,
    levelId: string,
    points: readonly PlanPoint[],
    point: PlanPoint,
  ) {
    const snapshot = sceneStore.getState()
    if (levelId !== getActiveLevelId()) return '绘制楼层已切换'
    const { activeLevelId, levelHeight, levelNodes, footprints, nodesByLevel } = getSceneLevels(
      snapshot,
      registry,
      levelId,
    )
    if (levelId !== activeLevelId || levelHeight === undefined) {
      return '绘制楼层已切换'
    }
    const validate = createWallPolygonValidator(levelNodes, levelId, {
      registry,
      height: levelHeight,
      footprints,
      nodesByLevel,
    })
    const plan = validate(points, point, tool.shape)
    if (plan.kind === 'invalid') return plan.reason
    if (plan.kind === 'append') return '已有墙端点未形成闭环'
    let changes: ReturnType<typeof tool.createNodes>
    try {
      changes = tool.createNodes(levelId, levelHeight, plan)
    } catch {
      return '无法构造墙体，请调整落点或按 Esc 取消'
    }
    /* 切割旧墙时新增列表也含旧墙子段，不能把它们当作新画的围护墙 */
    const { additions, replacements } = changes
    const rooms = replacements.length || changes.roomAdditions.length
      ? changes.roomAdditions
      : planRoomAdditions(levelId, levelHeight, levelNodes, additions)
    const result = sceneStore.applyNodeChanges(
      [...additions, ...rooms],
      [...replacements, ...changes.roomReplacements],
    )
    return result.success ? null : (result.error.issues[0]?.message ?? '无法创建墙体')
  }

  /* 新建 node 并把场景校验回执转成工具可显示的反馈 */
  function commitNewNode(node: PlacementNode) {
    const reason = checkCommit(node)
    if (reason) return reason
    const result = sceneStore.addNode(node)
    return result.success ? null : (result.error.issues[0]?.message ?? '无法放置构件')
  }

  /* 核对 source 后将确认的楼层平移交给正式 Store 一次发布 */
  function commitNodeMove(source: FloorMoveTarget, position: PlacementNode['position']) {
    if (sceneStore.getState().nodes[source.node.id] !== source.node) return '构件已变化，请重新移动'
    const result = resolveFloorMove(
      source,
      sceneStore.getState().nodes[source.node.id],
      position,
      registry,
    )
    if (result.status === 'rejected') return result.reason
    if (result.status === 'unchanged') return null
    const reason = checkCommit({ ...source.node, position: result.position }, source.node.id)
    if (reason) return reason
    return sceneStore.updateNode(source.node.id, { position: result.position })
      ? null
      : '未能完成移动，请调整落点或按 Esc 取消'
  }

  /* source 是按下时的冻结节点，rotation 是松开时的局部 Y 轴弧度，只发布朝向字段 */
  function commitBlockRotation(source: FloorMoveTarget, rotation: number) {
    const { node } = source
    if (node.type !== blockDefinition.type || sceneStore.getState().nodes[node.id] !== node)
      return '构件已变化，请重新旋转'
    if (node.rotation === rotation) return null
    const reason = checkCommit({ ...node, rotation }, node.id)
    if (reason) return reason
    return sceneStore.updateNode(node.id, { rotation }) ? null : '未能完成旋转'
  }

  /** snapshot 锁定编辑起点，wallId 指定原墙，input 是目标墙厚或手柄抓取面与楼层位移 */
  function commitWallThickness(
    snapshot: SceneSnapshot,
    wallId: string,
    ...input: [thickness: number] | [face: 'A' | 'B', delta: PlanPoint]
  ) {
    const current = sceneStore.getState()
    if (current !== snapshot || current.nodes[wallId]?.parentId !== getActiveLevelId()) return false
    const validator = createWallThicknessValidator(wallId, current, registry)
    if (validator.status !== 'ready') return false
    const result =
      input.length === 1
        ? validator.validateValue?.(input[0])
        : validator.validate(input[0], input[1])
    return result?.status === 'clear' && sceneStore.applyNodeChanges([], [result.candidate]).success
  }

  /** snapshot 和 wallId 必须仍对应当前工作层的正式墙，旧菜单不能接管新场景 */
  function currentWall(snapshot: SceneSnapshot, wallId: string) {
    return (
      snapshot === sceneStore.getState() && snapshot.nodes[wallId]?.parentId === getActiveLevelId()
    )
  }

  /** snapshot 和 wallId 锁定菜单原件，单刀与滚轮等分共用一个纯几何规划 */
  function prepareSplit(snapshot: SceneSnapshot, wallId: string) {
    if (!currentWall(snapshot, wallId)) return
    const split = prepareWallSplit(wallId, snapshot, registry)
    if (!split) return
    const { wall, center, plan, distances } = split
    const node: PlacementNode = { ...wall, position: [center[0], 0, center[1]] }
    const volume = wallDefinition.getFloorPlacementVolume(wall, undefined)!
    /* 指针在同一档位内移动时复用接角计算，提交仍需按最终切点独立复核 */
    let previous:
      | { candidate: typeof node & { cuts: number[] }; result: FloorPlacementResult }
      | undefined
    return {
      node,
      wall,
      maxCuts: split.maxCuts,
      /** point 为目标表面命中，mode、step 来自本次吸附档位，count 是切线数 */
      evaluate(point: PlanPoint, { mode, step }: { mode: string; step: number }, count: number) {
        const cuts = distances(point, count, mode === 'grid' ? step : undefined, mode === 'lines')
        if (
          previous &&
          previous.candidate.cuts.length === cuts.length &&
          cuts.every(/** d 按同一有向距离与上帧比较 */ (d, i) => d === previous!.candidate.cuts[i])
        )
          return previous
        const candidate = { ...node, cuts }
        const checked = plan(cuts)
        const result: FloorPlacementResult = checked.split
          ? { status: 'clear', volume }
          : { status: 'invalid', reason: checked.reason }
        previous = { candidate, result }
        return previous
      },
      /** candidate 只交付有向距离，确认后才为后续墙段分配正式 ID */
      commit(candidate: PlacementNode) {
        if (sceneStore.getState() !== snapshot || getActiveLevelId() !== wall.parentId)
          return '墙体或工作楼层已变化，请重新切割'
        const checked = plan(candidate.cuts as number[])
        if (!checked.split) return checked.reason
        const changes = createWallPolygonChanges(wall.parentId, wall.height, checked.split)
        return sceneStore.applyNodeChanges(changes.additions, [
          ...changes.replacements,
          ...changes.roomReplacements,
        ]).success
          ? null
          : '切割后的墙段未通过文档校验'
      },
    }
  }

  /** snapshot 锁定多选时的文档，ids 首项为保留墙，确认时整组重算并只发布一次 */
  function commitWallMerge(snapshot: SceneSnapshot, ids: readonly string[]) {
    const current = sceneStore.getState()
    const [keepId, ...removeIds] = ids
    if (!keepId || current !== snapshot || current.nodes[keepId]?.parentId !== getActiveLevelId())
      return '墙体或工作楼层已变化，请重新选择'
    const plan = planWallMerge(keepId, removeIds, current, registry)
    if (plan.status === 'invalid') return plan.reason
    const result = sceneStore.applyNodeChanges(
      [],
      [...plan.replacements, ...(plan.roomReplacements ?? [])],
      plan.deletionIds,
    )
    return result.success ? null : '合并后的墙体未通过文档校验'
  }

  /** snapshot 和 wallId 锁定菜单目标，取点限位与精确输入共用领域校验 */
  function prepareWallCurve(snapshot: SceneSnapshot, wallId: string) {
    if (!currentWall(snapshot, wallId)) return
    const validator = createWallCurveValidator(wallId, snapshot, registry)
    if (validator.status !== 'ready') return
    const { validate, constrainOffset } = validator
    const source = snapshot.nodes[wallId]!
    const [x, z] = validator.center
    const node: PlacementNode = { ...source, position: [x, 0, z] }
    const sides = validator.neighbors?.map(
      /** side 保留正式 ID，仅替换双视口使用的显示引用 */ (side) => ({ ...side }),
    )
    const original = sides && getFloorContext(snapshot, registry).footprints.get(wallId)

    /** offset 为请求弓高，point 存在时按指针限位，精确输入不改写用户给定值 */
    function evaluateOffset(offset: number, point?: PlanPoint) {
      const result = point ? constrainOffset(offset) : validate(offset)
      if (original && (result.status === 'unchanged' || result.status === 'invalid')) {
        const volume = {
          footprint: original,
          levelId: source.parentId!,
          minY: 0,
          maxY: Number(source.height),
        }
        return {
          candidate: node,
          result:
            result.status === 'invalid'
              ? { ...result, volume }
              : { status: 'clear' as const, volume },
        }
      }
      if (result.status === 'unchanged')
        return {
          candidate: node,
          result: checkFloorPlacement(source, snapshot, registry, { movingNodeId: wallId }),
        }
      if (result.status === 'invalid') return { candidate: node, result }
      const position: PlacementNode['position'] = point ? [point[0], 0, point[1]] : node.position
      const related = sides?.map(
        /** side 与主墙同帧取接角轮廓 */ (side) => ({
          node: side,
          footprint: result.footprints?.get(side.id),
        }),
      )
      return { candidate: { ...result.candidate, position }, result, related }
    }

    return {
      node,
      shape: {
        hint: '取点调整弧度，或在 3D 属性栏点击弓高',
        neighbors: validator.neighbors,
        numeric: {
          initial: Number(source.curveOffset ?? 0),
          evaluate: evaluateOffset,
        },
        /** point 来自两侧工作面，只有指针走吸附 */
        evaluate(point: PlanPoint) {
          return evaluateOffset(validator.offsetAtPoint(point), point)
        },
      },
      /** candidate 只提供弓高，分段端由领域复核，临时锚点不写回墙节点 */
      commit(candidate: PlacementNode) {
        if (candidate === node) return null
        return commitWallCurve(snapshot, wallId, candidate.curveOffset as number)
          ? null
          : '墙体或楼层已变化，请取消后重新弯曲'
      },
    }
  }

  /** snapshot 锁定编辑来源，wallId 指定原墙，curveOffset 是取点或输入的最终弓高 */
  function commitWallCurve(snapshot: SceneSnapshot, wallId: string, curveOffset: number) {
    const current = sceneStore.getState()
    if (current !== snapshot || current.nodes[wallId]?.parentId !== getActiveLevelId()) return false
    const validator = createWallCurveValidator(wallId, current, registry)
    if (validator.status !== 'ready') return false
    const result = validator.validate(curveOffset)
    return result.status === 'clear' && sceneStore.applyNodeChanges(
      [], [result.candidate, ...(result.roomReplacements ?? [])],
    ).success
  }

  /** snapshot 锁定手势来源，wallId 与 endpoint 指定活动端，point 是最终落点，join 表示命中了正式墙 */
  function commitWallEndpoint(
    snapshot: SceneSnapshot,
    wallId: string,
    endpoint: 'start' | 'end',
    point: PlanPoint,
    join = false,
  ) {
    const current = sceneStore.getState()
    if (current !== snapshot || current.nodes[wallId]?.parentId !== getActiveLevelId()) return false
    const validator = createWallEndpointValidator(wallId, endpoint, current, registry)
    if (validator.status !== 'ready') return false
    const result = validator.validate(point, join)
    if (result.status !== 'clear') return false
    if ('changes' in result) {
      const { additions, replacements } = result.changes()
      return sceneStore.applyNodeChanges(additions, replacements).success
    }
    return sceneStore.updateNode(wallId, { [endpoint]: result.candidate[endpoint] })
  }

  /** snapshot 和 wallId 固定手势来源，position 只作为摆放工具的临时墙心锚点 */
  function prepareWallMove(snapshot: SceneSnapshot, wallId: string) {
    if (!currentWall(snapshot, wallId)) return
    const validator = createWallMoveValidator(wallId, snapshot, registry)
    if (validator.status !== 'ready') return
    const [x, z] = validator.center
    const node: PlacementNode = { ...snapshot.nodes[wallId]!, position: [x, 0, z] }
    const blocked = new WeakSet<PlacementNode>()
    const { constrainAt } = validator
    /** result 与当前候选共用接角墙带。复制邻墙显示引用，让两侧使用候选轮廓 */
    function linkedWalls(result: ReturnType<typeof constrainAt>) {
      if (result.status !== 'clear' || !result.hosts) return
      return Array.from(
        result.hosts,
        /** id 为本次闭合的承接墙 */ (id) => ({
          node: { ...snapshot.nodes[id]! },
          footprint: result.footprints?.get(id),
        }),
      )
    }
    let linked: ReturnType<typeof linkedWalls>
    let hosts: ReadonlySet<string> | undefined
    return {
      node,
      /** point 已按网格模式处理，alignmentMode 决定普通对齐，snapPoint 用于识别附近的完整缺口 */
      evaluateMove(
        point: PlanPoint,
        alignmentMode?: FloorAlignmentMode,
        snapPoint: PlanPoint | null = point,
      ) {
        const result = constrainAt(point, alignmentMode, snapPoint)
        const candidate: PlacementNode = {
          ...result.candidate,
          position: [result.center[0], 0, result.center[1]],
        }
        if (result.status !== 'clear') blocked.add(candidate)
        if (hosts !== result.hosts) {
          hosts = result.hosts
          linked = linkedWalls(result)
        }
        return { candidate, result, related: linked }
      },
      /** candidate 来自最后一次取点，只用锚点复核，不把草稿字段写入文档 */
      commit(candidate: PlacementNode) {
        if (blocked.has(candidate)) return '平移路径受阻，请回到可行位置'
        const [targetX, , targetZ] = candidate.position
        if (!currentWall(snapshot, wallId)) return '墙体或楼层已变化，请取消后重新移动'
        return applyWallMove(snapshot, wallId, [targetX, targetZ], validator)
          ? null
          : '无法移动墙体，请重新选择落点'
      },
    }
  }

  /** snapshot 和 wallId 锁定原墙，target 是法向位移或楼层墙心落点，两个端点只发布一次 */
  function commitWallMove(snapshot: SceneSnapshot, wallId: string, target: number | PlanPoint) {
    if (!currentWall(snapshot, wallId)) return false
    return applyWallMove(
      snapshot,
      wallId,
      target,
      createWallMoveValidator(wallId, snapshot, registry),
    )
  }

  /** snapshot 和 wallId 锁定原墙，validator 沿菜单实际绕行路径或手柄法向复核最终目标 target */
  function applyWallMove(
    snapshot: SceneSnapshot,
    wallId: string,
    target: number | PlanPoint,
    validator: ReturnType<typeof createWallMoveValidator>,
  ) {
    if (validator.status !== 'ready') return false
    const { result, blocked } =
      typeof target === 'number'
        ? validator.constrain(target)
        : { result: validator.constrainAt(target), blocked: undefined }
    if (blocked || result.status !== 'clear') return false
    if (result.candidate === snapshot.nodes[wallId]) return true
    if (result.createRoom)
      return sceneStore.applyNodeChanges([result.createRoom()], [result.candidate]).success
    const { start, end } = result.candidate
    return sceneStore.updateNode(wallId, { start, end })
  }

  /** snapshot 和 wallId 锁定原墙，endpoint 指定公共端，point 为释放时的楼层落点 */
  function commitWallJointMove(
    snapshot: SceneSnapshot,
    wallId: string,
    endpoint: 'start' | 'end',
    point: PlanPoint,
  ) {
    const current = sceneStore.getState()
    if (current !== snapshot || current.nodes[wallId]?.parentId !== getActiveLevelId()) return false
    const result = prepareWallJointMove(wallId, endpoint, current, registry)?.validate(point)
    return (
      result?.status === 'clear' && sceneStore.applyNodeChanges([], result.replacements).success
    )
  }

  /** snapshot 和 wallId 锁定按下时的墙组，distance 为松手时沿主墙法向的总位移 */
  function commitWallCornerMove(snapshot: SceneSnapshot, wallId: string, distance: number) {
    const current = sceneStore.getState()
    if (current !== snapshot || current.nodes[wallId]?.parentId !== getActiveLevelId()) return false
    const move = prepareWallCornerMove(wallId, current, registry)
    if (move.status !== 'ready') return false
    const result = move.validate(distance)
    if (result.status !== 'clear') return false
    /* 正式 ID 只在松手复核通过后分配，保留领域选择的续接饰面 */
    const { deletionIds, replacements } = result
    const additions = result.additions.map(
      /** 每面连接墙保留其方向与饰面，只替换临时身份 */ (addition) => ({
        ...addition,
        id: createWallNode(addition).id,
      }),
    )
    const changes = [...replacements, ...result.roomReplacements]
    return sceneStore.applyNodeChanges(additions, changes, deletionIds).success
  }

  /** source 固定改名前的房间，text 留空时清除名称，编号和边界始终沿用原值 */
  function commitRoomName(source: SceneSnapshot['nodes'][string], text: string) {
    if (source.type !== roomDefinition.type || source.parentId !== getActiveLevelId() ||
      sceneStore.getState().nodes[source.id] !== source) return false
    const name = text.trim() || undefined
    return name === source.name || sceneStore.updateNode(source.id, { name })
  }

  return {
    commitRoomName,
    prepareWallMove,
    commitWallCornerMove,
    commitWallJointMove,
    prepareWallCurve,
    prepareSplit,
    commitWallMerge,
    commitWallMove,
    commitWallCurve,
    commitWallEndpoint,
    commitWallThickness,
    commitBlockRotation,
    commitBlockTranslation,
    commitBlockExtrusion,
    commitBlockScale,
    commitComponentRotation,
    previewMeshTranslation,
    validatePlacement,
    commitSiteBoundary,
    commitTwoPointDrawing,
    commitPolygon,
    commitNewNode,
    commitNodeMove,
  }
}
