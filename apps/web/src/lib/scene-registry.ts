/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */

import {
  buildingDefinition,
  levelDefinition,
  siteDefinition,
} from "@gl/architecture/definitions";
import { NodeRegistry } from "@gl/core";
import { boxDefinition } from "@gl/nodes/box";

/* 由 Web 宿主统一注册建筑与构件节点，供服务端生成初始文档和客户端创建会话 */
export function createEditorSceneRegistry() {
  const registry = new NodeRegistry();
  registry.register(siteDefinition);
  registry.register(buildingDefinition);
  registry.register(levelDefinition);
  registry.register(boxDefinition);
  // console.log("createEditorSceneRegistry registry12321321:", registry);
  return registry;
}
