/** 注册宿主启用的节点类型和业务文档规则 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { Immutable } from 'immer'
import type { z } from 'zod'
import type { SceneDocument } from '../schema/index.js'
import type { NodeDefinition } from './types.js'

/* 每个宿主显式创建自己的节点注册表，导入模块时不注册节点 */
export class NodeRegistry {
  /* validateDocument 由宿主按业务文档类型提供，允许通用注册表加载空场景 */
  constructor(
    readonly validateDocument?: (
      document: Immutable<SceneDocument>,
      context: z.RefinementCtx,
    ) => void,
  ) {}

  private readonly definitions = new Map<string, NodeDefinition>()

  /* 注册 definition；重复类型明确报错，浅冻结描述以保持注册键与定义一致 */
  register(definition: NodeDefinition): void {
    if (this.definitions.has(definition.type)) {
      throw new Error(`节点类型「${definition.type}」已注册`)
    }

    this.definitions.set(definition.type, Object.freeze({ ...definition }))
  }

  /* 按 type 查找节点定义，未注册时返回 undefined */
  get(type: string): NodeDefinition | undefined {
    return this.definitions.get(type)
  }
}
