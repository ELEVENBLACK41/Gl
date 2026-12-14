/** 公开文档、节点注册、摆放查询与网格吸附能力 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

export {
  checkFloorPlacement,
  type FloorPlacementResult,
} from './placement/check-floor-placement.js'
export { getFloorContext } from './placement/floor-context.js'
export { NodeRegistry } from './registry/registry.js'
export type {
  FloorPlacementVolume,
  FloorPlanGeometryBuilder,
  FloorPlanPoint,
  FloorPlanPolygon,
  FloorPlanRing,
  NodeDefinition,
} from './registry/types.js'
export type {
  FloorAlignmentGuide,
  FloorAlignmentMode,
} from './spatial/alignment/floor-alignment.js'
export { CONTACT_TOLERANCE, getAxisAlignedBounds } from './spatial/collision/aabb.js'
export { overlapsFloorVolumes } from './spatial/collision/sat.js'
export { projectToSegmentInterior } from './spatial/geometry/project-to-segment.js'
export { measureNearestAxisAngle, measurePlanSegment } from './spatial/measurement/plan-segment.js'
export { snapAlongSegment, snapPointToGrid } from './spatial/snapping/grid-snapping.js'
export { createSceneStore, type SceneSnapshot } from './store/scene-store.js'

import type { NodeRegistry } from './registry/registry.js'
import { validateSceneDocument as validate } from './validation/scene-document.js'

/* 对外校验 input 始终按 registry 重新解析，只有 Store 内部能提供可信的旧索引 */
export function validateSceneDocument(input: unknown, registry: NodeRegistry) {
  return validate(input, registry)
}
