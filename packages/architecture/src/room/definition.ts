/** 注册房间的纯数据契约，房间空间自身不占用楼层摆放体积 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from '@gl/core'
import { LevelNodeSchema, validateParentType } from '@gl/nodes'
import { type RoomNode, RoomNodeSchema } from './schema.js'

export const roomDefinition = {
  type: RoomNodeSchema.shape.type.value,
  schema: RoomNodeSchema,
  /** 核对 room 在 document 中的直属楼层，context 记录父级类型错误 */
  validateRelations(room, document, context) {
    validateParentType(room, document, context, LevelNodeSchema.shape.type.value)
  },
} satisfies NodeDefinition<RoomNode>
