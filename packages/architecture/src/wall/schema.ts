/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from '@gl/core/schema'
import { z } from 'zod'

/*
 ******  直墙Wall  ******
 * 定义楼层内的直墙，start 和 end 是中心线两端的局部 [x, z] 坐标，各尺寸以米计
 * thickness厚度
 */
export const WallNodeSchema = BaseNodeSchema.extend({
  type: z.literal('architecture:wall'),
  parentId: BaseNodeSchema.shape.parentId.unwrap(),
  start: z.tuple([z.number(), z.number()]),
  end: z.tuple([z.number(), z.number()]),
  thickness: z.number().positive(),
  height: z.number().positive(),
}).refine(
  /* 比较墙的 start 和 end，确保中心线具有方向 */
  ({ start, end }) => start[0] !== end[0] || start[1] !== end[1],
  { path: ['end'], message: '直墙的起点和终点不能重合' },
)

/* 从字段约束推导直墙节点类型 */
export type WallNode = z.infer<typeof WallNodeSchema>;
