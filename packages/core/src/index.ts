/** 公开文档、节点注册、摆放查询与网格吸附能力 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */
export { projectToSegmentInterior } from "./spatial/geometry/project-to-segment.js";
export { getAxisAlignedBounds } from "./spatial/collision/aabb.js";
export { overlapsFloorVolumes } from "./spatial/collision/sat.js";
export {
  checkFloorPlacement,
  type FloorPlacementResult,
} from "./placement/check-floor-placement.js";
export type { FloorAlignmentGuide, FloorAlignmentMode } from "./spatial/alignment/floor-alignment.js";
export { snapAlongSegment, snapPointToGrid } from "./spatial/snapping/grid-snapping.js";
export { measureNearestAxisAngle, measurePlanSegment } from "./spatial/measurement/plan-segment.js";
export { NodeRegistry } from "./registry/registry.js";
export type {
  FloorPlacementVolume,
  FloorPlanGeometryBuilder,
  FloorPlanPoint,
  FloorPlanPolygon,
  FloorPlanRing,
  NodeDefinition,
} from "./registry/types.js";
export { createSceneStore, type SceneSnapshot } from "./store/scene-store.js";
export { validateSceneDocument } from "./validation/scene-document.js";
