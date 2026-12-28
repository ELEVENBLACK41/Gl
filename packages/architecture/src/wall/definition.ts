/** 墙节点的注册定义与归属约束
 *  此文件说明了墙体具备哪些能力，假设有100面墙，100面墙都有各自得数据，但是共用一份Definition定义，墙体的几何计算和楼层局部占用体计算都由Definition提供得能力
 *  类似于组件 组件是共用得只不过参数是不同得
 *
 */
/* 最后修改时间：2026-12-28；Edit By 性感蟑螂-Sliye */

import { getAxisAlignedBounds, type NodeDefinition, overlapsFloorVolumes } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { LevelNodeSchema, validateParentType } from '@gl/nodes'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans } from './joins.js'
import { buildWallPlanGeometry } from './plan.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCurveFootprint } from './wall-curve.js'
import { touchesCurveEnd } from './wall-junctions.js'

/** 墙定义，由宿主注册后参与正式文档加载和提交校验
 *  1. type: 节点类型标识符，必须唯一
 *  2. schema: 节点数据结构的 Zod 验证器，确保节点数据符合预期
 *  3. floorplan: 提供楼层局部平面几何构建器，用于俯视图和测量工具
 *  4. getFloorPlacementVolume: 根据节点数据计算楼层局部占用体，计算构件占用的三维空间
 *  5. validateRelations: 判断构件与其他节点的关系是否合法
 *  6. satisfies 检查整个定义是否符合公共接口
 */
export const wallDefinition = {
  type: WallNodeSchema.shape.type.value, // type: 'architecture:wall' .shape取得内部各个字段得定义，再取type 继续范文value得到字符串architecture:wall
  schema: WallNodeSchema,
  floorplan: buildWallPlanGeometry /* 墙体在 2D 平面中的表达方式 */,
  placementLevel: 'parent',
  /* 菜单移动使用与 Block 共用的结构类网格和对齐线 */
  snapProfile: 'structural',
  buildFloorPlans: buildJoinedWallPlans,
  /** node 提供候选参数，正式墙复用 footprint，独立直墙保留长方体快速路径 */
  getFloorPlacementVolume(node, footprint) {
    const plan = footprint ?? getWallCurveFootprint(node)
    if (plan === null) return null
    if (plan) return { levelId: node.parentId, footprint: plan, minY: 0, maxY: node.height }
    const geometry = getWallGeometry(node)
    if (!geometry) return null

    const { center, length, rotation } = geometry
    return {
      levelId: node.parentId,
      position: [center[0], 0, center[1]],
      size: [length, node.height, node.thickness],
      rotation,
    }
  },
  /** 检查 document 中墙 node 的楼层归属和可用轮廓，通过 context 报告错误 */
  validateRelations(node, document, context) {
    validateParentType(node, document, context, LevelNodeSchema.shape.type.value)
    if (!node.curveOffset) return
    if (!getWallCurveFootprint(node)) {
      context.addIssue({
        code: 'custom',
        path: ['nodes', node.id, 'curveOffset'],
        message: '当前弓高和墙厚无法生成有效弧墙轮廓',
      })
      return
    }
    if (findConnectedCurve(document.nodes) === node.id)
      context.addIssue({
        code: 'custom',
        path: ['nodes', node.id, 'curveOffset'],
        message: '仅支持独立弧墙或无挂载的等高直角 L 接、矩形，墙面不得穿插',
      })
  },
} satisfies NodeDefinition<WallNode>

/* 同一次文档校验只分组一次，非墙变更可沿用同层冻结墙节点的通过结果 */
const connectedCurves = new WeakMap<object, string | null>()
const checkedFloors = new WeakMap<WallNode, WallNode[]>()

/** nodes 已通过通用校验，仅在含弧楼层检查尚未支持的墙体关系 */
function findConnectedCurve(nodes: Readonly<Record<string, Readonly<BaseNode>>>): string | null {
  const cached = connectedCurves.get(nodes)
  if (cached !== undefined) return cached
  const levels = new Map<string, WallNode[]>()
  const mounted = new Set<string>()
  for (const node of Object.values(nodes)) {
    if (node.parentId && nodes[node.parentId]?.type === WallNodeSchema.shape.type.value)
      mounted.add(node.parentId)
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = node as WallNode
    const group = levels.get(wall.parentId)
    if (group) group.push(wall)
    else levels.set(wall.parentId, [wall])
  }
  for (const walls of levels.values()) {
    const first = walls.find(/** 以首面弧墙为本层缓存键 */ (wall) => wall.curveOffset)
    if (!first) continue
    const previous = checkedFloors.get(first)
    if (
      previous?.length === walls.length &&
      walls.every(
        /** 子节点可能变化而宿主 wall 不变，挂载所在层不能只按墙引用复用 */ (wall, i) =>
          previous[i] === wall && !mounted.has(wall.id),
      )
    )
      continue
    const conflict = checkCurveNeighbors(walls, mounted)
    if (conflict) {
      connectedCurves.set(nodes, conflict)
      return conflict
    }
    checkedFloors.set(first, walls)
  }
  connectedCurves.set(nodes, null)
  return null
}

/** wall 的原始弧带 nominal 与未接角墙 other 检查端盖续接，bounds 和 otherBounds 为收口后的实际范围 */
export function hasUnjoinedCurveContact(
  wall: WallNode,
  nominal: NonNullable<ReturnType<typeof getWallCurveFootprint>>,
  bounds: ReturnType<typeof getAxisAlignedBounds>,
  other: WallNode,
  otherBounds: ReturnType<typeof getAxisAlignedBounds>,
) {
  const { x, z } = otherBounds
  if (x[0] > bounds.x[1] || bounds.x[0] > x[1] || z[0] > bounds.z[1] || bounds.z[0] > z[1])
    return false
  /* 预览由选中墙发起，双弧沿用文档校验的 ID 顺序 */
  return other.curveOffset && other.id < wall.id
    ? touchesCurveEnd(wall, getWallCurveFootprint(other)!.outer)
    : touchesCurveEnd(other, nominal.outer)
}

/** walls 在同一楼层，mounted 标识有直属挂载的墙，直墙之间的历史关系保持不变 */
function checkCurveNeighbors(walls: WallNode[], mounted: ReadonlySet<string>) {
  const plans = buildJoinedWallPlans(walls)
  const ranges = []
  for (const wall of walls) {
    const plan = plans.get(wall.id)
    if (plan?.curveWallId && mounted.has(wall.id)) return plan.curveWallId
    const volume = wallDefinition.getFloorPlacementVolume({ ...wall, height: 1 }, plan)
    if (volume) ranges.push({ wall, plan, bounds: getAxisAlignedBounds(volume) })
  }
  /* 由弧墙发起查询，不枚举直墙对。双弧只按 ID 顺序比较一次 */
  for (const { wall, plan, bounds } of ranges) {
    if (!plan?.arcBand) continue
    const nominal = getWallCurveFootprint(wall)!
    for (const other of ranges) {
      const joined = plan.joinedWallIds?.has(other.wall.id)
      if (joined && !other.plan?.arcBand) continue
      if (other.plan?.arcBand && other.wall.id <= wall.id) continue
      /* 公共弧端允许贴合，离开接缝后两条弧带仍可能再次穿插 */
      if (
        (!joined && hasUnjoinedCurveContact(wall, nominal, bounds, other.wall, other.bounds)) ||
        overlapsFloorVolumes(bounds, other.bounds)
      )
        return wall.id
    }
  }
  return null
}
