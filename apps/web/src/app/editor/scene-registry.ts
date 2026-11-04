/* 最后修改时间：2026-11-04；Edit By 性感蟑螂-Sliye */

import {
  buildingDefinition,
  levelDefinition,
  siteDefinition,
} from "@gl/architecture/definitions";
import { NodeRegistry } from "@gl/core";

/* 为服务端创建文档和客户端编辑会话提供一致的建筑节点定义 */
export function createEditorSceneRegistry() {
  const registry = new NodeRegistry();
  registry.register(siteDefinition);
  registry.register(buildingDefinition);
  registry.register(levelDefinition);
  return registry;
}
