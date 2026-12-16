/** 从最新正式快照复核编辑意图，确认后只发布一次 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { createWallPolygonValidator } from '@gl/architecture'
import {
  checkFloorPlacement,
  type createSceneStore,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { type FloorMoveTarget, type PlacementNode, resolveFloorMove } from '@gl/editor-web'
import { blockDefinition, SiteNodeSchema, type translateBlockComponents } from '@gl/nodes'
import type { PlanPoint } from '@gl/viewer-web'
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

  /* source 是按下时的正式节点，translation 是本帧的局部平移结果，冲突实体只供显示 */
  function previewMeshTranslation(
    source: SceneSnapshot['nodes'][string],
    translation: ReturnType<typeof translateBlockComponents>,
  ) {
    if (sceneStore.getState().nodes[source.id] !== source)
      return { reason: '构件已变化，请重新拖动' }
    if (!translation.success) return { reason: translation.issue.message }
    const candidate = translation.data
    if (candidate === source) return { reason: null }
    const result = validatePlacement(candidate, source.id)
    return {
      candidate: result.status === 'clear' || result.status === 'conflict' ? candidate : undefined,
      reason: placementIssue(result),
    }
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

  /* 按 tool 画法在最新 levelId 墙网上复核 points 与 point，整组通过后一次发布 */
  function commitDrawnWalls(
    tool: DrawTool,
    levelId: string,
    points: readonly PlanPoint[],
    point: PlanPoint,
  ) {
    const snapshot = sceneStore.getState()
    if (levelId !== getActiveLevelId()) return '绘制楼层已切换'
    const { activeLevelId, levelHeight, levelNodes } = getSceneLevels(snapshot, registry, levelId)
    if (levelId !== activeLevelId || levelHeight === undefined) {
      return '绘制楼层已切换'
    }
    const validate = createWallPolygonValidator(levelNodes, levelId, {
      registry,
      height: levelHeight,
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
    const result = sceneStore.applyNodeChanges(changes.additions, changes.replacements)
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

  return {
    commitBlockRotation,
    previewMeshTranslation,
    validatePlacement,
    commitSiteBoundary,
    commitTwoPointDrawing,
    commitPolygon,
    commitNewNode,
    commitNodeMove,
  }
}
