/** 定义节点注册、平面几何和楼层摆放的公共数据契约 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import type { Immutable } from 'immer'
import type { z } from 'zod'
import type { BaseNode, SceneDocument } from '../schema/index.js'
import type { FloorBox, FloorCompound, FloorConvex, FloorPrism } from '../spatial/collision/aabb.js'
import type { FloorPlanPolygon } from '../spatial/collision/polygon.js'

export type {
  FloorPlanPoint,
  FloorPlanPolygon,
  FloorPlanRing,
} from '../spatial/collision/polygon.js'

/* 楼层局部米制占用体，分别由长方体参数、竖直拉伸轮廓或凸体顶点与面环表达 */
export type FloorPlacementVolume = (FloorBox | FloorPrism | FloorConvex | FloorCompound) & {
  readonly levelId: string
  /* 占用体只近似表达实际形状时标记 */
  readonly approximate?: boolean
}

/* 由 node 派生零个或多个平面多边形，供俯视、测量和出图复用 */
export type FloorPlanGeometryBuilder = (node: Readonly<BaseNode>) => readonly FloorPlanPolygon[]

/* 纯数据节点定义；N 由领域节点类型指定，不包含渲染和编辑界面依赖 */
export interface NodeDefinition<N extends BaseNode = BaseNode> {
  readonly type: N['type']
  readonly schema: z.ZodType<N>
  /* 由构件提供楼层局部平面几何，供正式显示与工具预览共用 主要为2D投影轮廓*/
  readonly floorplan?: FloorPlanGeometryBuilder
  /* floor 使用默认楼层平移，修改局部 position 的 XZ 并保留 Y 和父级 移动能力 */
  readonly movable?: 'floor'
  /* structural 在楼层摆放和平移时默认使用网格吸附 吸附策略*/
  readonly snapProfile?: 'structural'
  /* 只有明确声明占用层恒为父节点的构件，才可直接用父链索引裁剪查询 */
  readonly placementLevel?: 'parent'
  /* 从同一父节点下的同类 nodes 派生正式轮廓，供显示和碰撞共同使用 */
  readonly buildFloorPlans?: (
    nodes: readonly Readonly<BaseNode>[],
  ) => ReadonlyMap<string, FloorPlanPolygon>
  /* node 为已解析的构件，footprint 为宿主按邻接关系派生的正式占地，返回 null 表示不参与查询 */
  getFloorPlacementVolume?(
    node: Readonly<N>,
    footprint?: FloorPlanPolygon,
  ): FloorPlacementVolume | null
  /* 校验已解析的 node 与 document 的领域关系，通过 context 返回文档路径上的错误 领域关系校验*/
  validateRelations?(
    node: Immutable<N>,
    document: Immutable<SceneDocument>,
    context: z.RefinementCtx,
  ): void
}

/**
 * 如box 的 definition 里，定义了一个纯数据节点类型的描述对象，
 * 包含了类型、schema、平面几何构建器、移动能力、吸附策略、
 * 占用体获取方法和关系校验方法等属性
 * 这个接口用于在系统中注册和管理不同类型的节点
 * 确保它们在文档中的正确使用和验证
 */
