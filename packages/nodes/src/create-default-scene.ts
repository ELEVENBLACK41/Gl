/** 创建并校验默认场地、楼栋和楼层 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import { type NodeRegistry, validateSceneDocument } from "@gl/core";
import { type SceneDocument, SceneDocumentSchema } from "@gl/core/schema";
import { type BuildingNode, BuildingNodeSchema } from "./building/schema.js";
import { defaultLevelHeight } from "./level/height.js";
import { type LevelNode, LevelNodeSchema } from "./level/schema.js";
import { type SiteNode, SiteNodeSchema } from "./site/schema.js";

/*
 * 组装包含默认场地轮廓、一栋楼和两层的新建场景
 * registry 由宿主提供，用于完整文档校验
 */
export function createDefaultScene(registry: NodeRegistry) {
  const site: SiteNode = {
    id: `site_${globalThis.crypto.randomUUID()}`,
    type: SiteNodeSchema.shape.type.value,
    parentId: null,
    /* 新建场地以原点为中心，初始宽 10 米、深 8 米 */
    boundary: [
      [-5, -4],
      [5, -4],
      [5, 4],
      [-5, 4],
    ],
  };

  const building: BuildingNode = {
    id: `building_${globalThis.crypto.randomUUID()}`,
    type: BuildingNodeSchema.shape.type.value,
    parentId: site.id,
    position: [0, 0, 0],
    rotation: 0,
  };

  const level: LevelNode = {
    id: `level_${globalThis.crypto.randomUUID()}`,
    type: LevelNodeSchema.shape.type.value,
    parentId: building.id,
    elevation: 0,
    height: defaultLevelHeight,
  };

  /* 上层与首层同属默认楼栋，初始标高相差 4 米 */
  const upperLevel: LevelNode = {
    ...level,
    id: `level_${globalThis.crypto.randomUUID()}`,
    elevation: level.elevation + defaultLevelHeight,
  };

  const document: SceneDocument = {
    schemaVersion: SceneDocumentSchema.shape.schemaVersion.value,
    units: "meters",
    nodes: {
      [site.id]: site,
      [building.id]: building,
      [level.id]: level,
      [upperLevel.id]: upperLevel,
    },
    rootNodeIds: [site.id],
  };

  return validateSceneDocument(document, registry);
}
