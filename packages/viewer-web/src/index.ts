/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

/** 导出 Web 视口、输入与场景绘制能力 */
export { useViewer2D, Viewer2D } from './canvas/2D-viewer'
export { Viewer } from './canvas/3D-viewer'
export { AxisHandleOverlay, EndpointHandleOverlay } from './canvas/axis-handle-overlay'
export { PlanDragHandle } from './canvas/plan-drag-handle'
export { PlanEdgeOverlay } from './canvas/plan-edge-overlay'
export { PlanOverlay } from './canvas/plan-overlay'
export { type PlanProjection, ScenePlanOverlay } from './canvas/scene-plan-overlay'
export {
  type PlanPoint,
  type PlanReference,
  type PlanScreenDistance,
  planToWorld,
  worldToPlan,
} from './canvas/plan-reference'
export { type PlanNavigation, type PlanNavigationPose } from './canvas/use-orbit-navigation'
export { ObjectOverlay } from './canvas/viewport-overlay'
export { usePlanPointerDrag } from './interaction/use-plan-pointer-drag'
export { usePointerDrag } from './interaction/use-pointer-drag'
export { AlignmentGuides2D } from './renderers/2D-alignment-guides'
export {
  PlanNodeGeometry,
  type PlanNodeRenderer,
  PlanSceneRenderer,
} from './renderers/2D-renderer'
export { AlignmentGuides3D } from './renderers/3D-alignment-guides'
export { type SceneNodeRenderer, SceneRenderer } from './renderers/3D-renderer'
export type {
  MeshExtrusion,
  MeshMoveDelta,
  MeshMoveDrag,
  MeshRotationDelta,
} from './renderers/mesh-picking'
export type { MeshPreviewSource } from './renderers/mesh-preview'
export { PlacementGrid } from './renderers/placement-grid'
export { PlacementVolumeFeedback } from './renderers/placement-volume-feedback'
export { PlanSurface } from './renderers/plan-surface'
