/** 公开建筑构件的纯数据定义与类型 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

export { roomDefinition } from './room/definition.js'
export { planRoomAdditions } from './room/room-creation.js'
export { prepareRoomMerge, prepareRoomOpening } from './room/room-enclosure.js'
export { type RoomNode, RoomNodeSchema } from './room/schema.js'
export {
  getRoomFloorPlans,
  getRoomMeasurements,
  type RoomMeasurement,
  validateRoomDocument,
} from './room/validate-room-document.js'
export { type CreateWallNodeInput, createWallNode } from './wall/create.js'
export { wallDefinition } from './wall/definition.js'
export { buildRectangleWallSegments } from './wall/draft.js'
export type { WallSegment } from './wall/geometry.js'
export { buildJoinedWallPlans } from './wall/joins.js'
export {
  buildPolygonWallSegments,
  planWallPolygonClosure,
  validateWallPolygonPoint,
} from './wall/polygon.js'
export {
  collectWallEndpoints,
  collectWallSnapTargets,
  createWallPolygonChanges,
  createWallPolygonValidator,
} from './wall/polygon-wall-network.js'
export { prepareWallActions } from './wall/wall-actions.js'
export { type WallNode, WallNodeSchema } from './wall/schema.js'
export {
  createWallCurveValidator,
  createWallEndpointValidator,
  createWallMoveValidator,
} from './wall/wall-edit.js'
export { getWallIndependence } from './wall/wall-junctions.js'
export { prepareWallJointMove } from './wall/wall-joint-move.js'
export { createWallDragLimit, type WallDragBlock } from './wall/wall-limit.js'
export { planWallMerge } from './wall/wall-merge.js'
export { prepareWallCornerMove } from './wall/wall-move.js'
export { prepareWallSplit } from './wall/wall-split.js'
export { createWallThicknessValidator } from './wall/wall-thickness.js'
