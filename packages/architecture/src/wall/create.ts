/** 从楼层局部坐标和墙体尺寸创建直墙节点 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import { type WallNode, WallNodeSchema } from './schema.js'

/* 接受工作面提供的只读端点，起终点顺序决定墙体朝向 */
export type CreateWallNodeInput = Pick<WallNode, 'parentId' | 'thickness' | 'height'> & {
  start: FloorPlanPoint
  end: FloorPlanPoint
}

/* 根据 input 的楼层、中心线端点和尺寸创建并校验单墙，场景提交由调用方负责 */
export function createWallNode(input: CreateWallNodeInput): WallNode {
  return WallNodeSchema.parse({
    ...input,
    id: `wall_${globalThis.crypto.randomUUID()}`,
    type: WallNodeSchema.shape.type.value,
  })
}
