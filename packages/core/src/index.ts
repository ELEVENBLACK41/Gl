/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

export {
  checkFloorPlacement,
  type FloorPlacementResult,
} from "./placement/check-floor-placement.js";
export type { FloorAlignmentGuide, FloorAlignmentMode } from "./placement/floor-alignment.js";
export { snapPointToGrid } from "./placement/snap-point-to-grid.js";
export { NodeRegistry } from "./registry/registry.js";
export type { FloorPlacementVolume, NodeDefinition } from "./registry/types.js";
export { createSceneStore, type SceneSnapshot } from "./store/scene-store.js";
export { validateSceneDocument } from "./validation/scene-document.js";
