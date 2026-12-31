/** 公开文档、节点注册、摆放查询与网格吸附能力 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

export {
  checkFloorPlacement,
  type FloorPlacementResult,
  getFloorPlacementObstacles,
  resolveFloorPointAlignment,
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
export {
  type FloorAlignmentGuide,
  type FloorAlignmentMode,
  resolveFloorAlignment,
} from './spatial/alignment/floor-alignment.js'
export {
  CONTACT_TOLERANCE,
  getAxisAlignedBounds,
  getVolumeCorners,
} from './spatial/collision/aabb.js'
export { intersectArcBand } from './spatial/collision/arc-band.js'
export { overlapsFloorVolumes } from './spatial/collision/sat.js'
export {
  firstInvalidFaceContact,
  invalidFaceContact,
  preparePlanarFace,
} from './spatial/geometry/face-contact.js'
export { getPolygonIntersectionArea } from './spatial/geometry/polygon-intersection.js'
export { projectToSegmentInterior } from './spatial/geometry/project-to-segment.js'
export { createSegmentRangeQuery } from './spatial/geometry/segment-range.js'
export { cornerTurn, getSimpleRingWinding } from './spatial/geometry/simple-ring.js'
export { buildSolidColumns } from './spatial/geometry/solid-columns.js'
export { measureNearestAxisAngle, measurePlanSegment } from './spatial/measurement/plan-segment.js'
export { snapAlongSegment, snapPointToGrid } from './spatial/snapping/grid-snapping.js'
export { createSceneStore, isSceneSnapshot, type SceneSnapshot } from './store/scene-store.js'

import type { NodeRegistry } from './registry/registry.js'
import { validateSceneDocument as validate } from './validation/scene-document.js'

/* 对外按 registry 校验 input 后返回独立可写文档，Store 内部直接使用冻结候选 */
export function validateSceneDocument(input: unknown, registry: NodeRegistry) {
  const result = validate(input, registry)
  if (result.success) result.data = structuredClone(result.data)
  return result
}
