/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

/** 导出 Web 视口、输入与场景绘制能力 */
export { useViewer2D, Viewer2D } from './canvas/2D-viewer'
export { PlanDragHandle } from './canvas/plan-drag-handle'
export { PlanEdgeOverlay } from './canvas/plan-edge-overlay'
export { PlanOverlay } from './canvas/plan-overlay'
export {
  type PlanPoint,
  type PlanScreenDistance,
  type PlanReference,
  planToWorld,
  worldToPlan,
} from './canvas/plan-reference'
export { type PlanNavigation, type PlanNavigationPose } from './canvas/use-orbit-navigation'
export { Viewer } from './canvas/3D-viewer'
export { usePlanPointerDrag } from './interaction/use-plan-pointer-drag'
export {
  PlanNodeGeometry,
  type PlanNodeRenderer,
  PlanSceneRenderer,
} from './renderers/2D-renderer'
export type {
  MeshExtrusion,
  MeshMoveDelta,
  MeshMoveDrag,
  MeshRotationDelta,
} from './renderers/mesh-picking'
export { type SceneNodeRenderer, SceneRenderer } from './renderers/3D-renderer'
export { AlignmentGuides2D } from './renderers/2D-alignment-guides'
export { AlignmentGuides3D } from './renderers/3D-alignment-guides'
export { PlacementGrid } from './renderers/placement-grid'
export { PlacementVolumeFeedback } from './renderers/placement-volume-feedback'
export { PlanSurface } from './renderers/plan-surface'
