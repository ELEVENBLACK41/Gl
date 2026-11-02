/* 最后修改时间：2026-11-02；Edit By 性感蟑螂-Sliye */

import type { SceneDocument } from "@gl/core/schema";
import {
  BuildingNodeSchema,
  LevelNodeSchema,
  SiteNodeSchema,
} from "../schema/index.js";

/* 使用固定 ID 构造场地根节点，便于复现和检查引用关系 */
const site = SiteNodeSchema.parse({
  id: "site-001",
  type: "architecture:site",
  parentId: null,
});

/* 在场地原点放置一座建筑，位置单位为米，旋转单位为弧度 */
const building = BuildingNodeSchema.parse({
  id: "building-001",
  type: "architecture:building",
  parentId: site.id,
  position: [0, 0, 0],
  rotation: 0,
});

/* 在建筑原点建立楼层，其基准面标高为 0 米 */
const level = LevelNodeSchema.parse({
  id: "level-001",
  type: "architecture:level",
  parentId: building.id,
  elevation: 0,
});

/* 提供文档校验和 JSON 往返验证使用的最小建筑场景样本 */
export const minimalScene = {
  schemaVersion: 1,
  units: "meters",
  nodes: {
    [site.id]: site,
    [building.id]: building,
    [level.id]: level,
  },
  rootNodeIds: [site.id],
} satisfies SceneDocument;
