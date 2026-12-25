/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */
/** 提供编辑器面板、工具和交互能力的公开入口 */

export { EditorSidebar } from './panels/editor-sidebar'
export { EditorViewports } from './panels/editor-viewports'
export { type CloudCover, EnvironmentPanel } from './panels/environment-panel'
export { NodeActionMenu } from './panels/node-action-menu'
export { NodeInspector, NodePropertyGroup } from './panels/node-inspector'
export {
  type ActionView,
  createNodeActionRegistry,
  type NodeAction,
  type NodeActionPlugin,
  type NodeActionPolicy,
} from './selection/node-actions'
export { useNodeSelection } from './selection/use-node-selection'
export { createDrawToolCursor, DrawToolCursor } from './tools/drawing/draw-tool-cursor'
export { projectDrawingPoint } from './tools/drawing/drawing-measurements'
export type { DrawingCandidate } from './tools/drawing/use-node-drawing'
export { PlanNodePlacementPreview } from './tools/placement/2D-placement-preview'
export { NodePlacementPreview } from './tools/placement/3D-placement-preview'
export { createFaceResize, type FaceResize, useFaceResize } from './tools/placement/face-resize'
export { FaceResizeHandles, PlanFaceActionBounds } from './tools/placement/face-resize-handles'
export {
  type FloorMoveTarget,
  getFloorMoveTarget,
  resolveFloorMove,
} from './tools/placement/floor-node-move'
export { type PlacementNode, useNodePlacement } from './tools/placement/use-node-placement'
export { createPlanToolPointers } from './tools/plan-tool'
export { SiteBoundaryEditor3D } from './tools/site/3D-site-boundary-editor'
export { type BoundaryDraft, useSiteBoundaryDrag } from './tools/site/use-site-boundary-drag'
export { useToolSession } from './tools/use-tool-session'
export { Editor2D } from './viewports/2D-editor'
export { Editor3D, type LevelLayer } from './viewports/3D-editor'
export { createViewportNavigation } from './viewports/viewport-navigation'
