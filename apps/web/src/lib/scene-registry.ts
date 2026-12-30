/** 组装宿主启用的基础节点与建筑构件
 *  有几个比较关键的问题 就是NodeDefinition到底是什么，为什么每种节点都需要一个Definition
 *  NodeRegistry为什么需要注册节点？ 直接在diamagnetic中写死不行吗？
 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { roomDefinition, validateRoomDocument, wallDefinition } from '@gl/architecture'
import { type NodeDefinition, NodeRegistry } from '@gl/core'
import {
  blockDefinition,
  buildingDefinition,
  levelDefinition,
  siteDefinition,
  validateBuildingDocument,
} from '@gl/nodes'

/** 文档注册和平面显示共用宿主启用的构件清单
 *  目的主要是告诉系统，当前应用允许使用这些节点类型
 */
export const sceneDefinitions: readonly NodeDefinition[] = [
  siteDefinition,
  buildingDefinition,
  levelDefinition,
  wallDefinition,
  roomDefinition,
  blockDefinition,
]

/* 由 Web 宿主统一注册建筑与构件节点，供服务端生成初始文档和客户端创建会话 */
export function createEditorSceneRegistry() {
  // 整个场景得额外校验
  const registry = new NodeRegistry(
    /** document 为加载或提交前的冻结候选，context 统一收集建筑骨架和房间关系错误 */
    (document, context) => {
      validateBuildingDocument(document, context)
      validateRoomDocument(document, context)
    },
  )
  for (const definition of sceneDefinitions) registry.register(definition)
  // console.log("createEditorSceneRegistry registry12321321:", registry);
  return registry
}
