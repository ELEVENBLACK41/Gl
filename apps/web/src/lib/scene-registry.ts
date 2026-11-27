/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import {
  buildingDefinition,
  levelDefinition,
  siteDefinition,
  wallDefinition,
} from '@gl/architecture/definitions'
import { type NodeDefinition, NodeRegistry } from '@gl/core'
import { boxDefinition } from '@gl/nodes'

/* 文档注册和平面显示共用宿主启用的构件清单 */
export const sceneDefinitions: readonly NodeDefinition[] = [
  siteDefinition,
  buildingDefinition,
  levelDefinition,
  wallDefinition,
  boxDefinition,
]

/* 由 Web 宿主统一注册建筑与构件节点，供服务端生成初始文档和客户端创建会话 */
export function createEditorSceneRegistry() {
  const registry = new NodeRegistry()
  for (const definition of sceneDefinitions) registry.register(definition)
  // console.log("createEditorSceneRegistry registry12321321:", registry);
  return registry
}
