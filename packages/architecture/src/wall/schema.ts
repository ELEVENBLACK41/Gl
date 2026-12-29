/** 定义直墙与独立弧墙共用的节点字段及单墙尺寸约束 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from '@gl/core/schema'
import { z } from 'zod'
import { getWallCurveGeometry } from './wall-curve.js'

/*
 ******  墙体 Wall  ******
 * 定义楼层内的墙，start 和 end 是中心线两端的局部 [x, z] 坐标，各尺寸以米计
 * thickness厚度
 */
export const WallNodeSchema = BaseNodeSchema.extend({
  type: z.literal('architecture:wall'),
  parentId: BaseNodeSchema.shape.parentId.unwrap(),
  start: z.tuple([z.number(), z.number()]),
  end: z.tuple([z.number(), z.number()]),
  thickness: z.number().positive(),
  height: z.number().positive(),
  /** 记录分段推移时的来源及同批补墙数，仅用于识别候选，收段仍要复核真实接点 */
  cutBridge: z.object({
    sourceId: z.string().min(1),
    count: z.union([z.literal(1), z.literal(2)]),
  }).strict().optional(),
  /** 子弧独立编辑后保留原分段接点所在端，拉直重开后仍能区分子段与接入支墙 */
  arcSectionEnd: z.enum(['start', 'end']).optional(),
  /* 有向弦右侧为正，缺省或零表示直墙，单位为米 */
  curveOffset: z.number().optional(),
}).refine(
  /* 比较墙的 start 和 end，确保中心线具有方向 */
  ({ start, end }) => start[0] !== end[0] || start[1] !== end[1],
  { path: ['end'], message: '墙的起点和终点不能重合' },
).refine(
  /** wall 的弓高、弦长和厚度共同决定内弧是否有效 */
  (wall) => !wall.curveOffset || !!getWallCurveGeometry(wall, wall.curveOffset),
  { path: ['curveOffset'], message: '弓高不能超过半弦长，且内弧半径必须大于零' },
).refine(
  /** 弧墙直接把 wall.height 写入单精度网格，不能让墙顶塌到底面或溢出 */
  (wall) => !wall.curveOffset || (Math.fround(wall.height) > 0 && Number.isFinite(Math.fround(wall.height))),
  { path: ['height'], message: '弧墙高度超出可显示范围' },
)

/* 从字段约束推导墙节点类型 */
export type WallNode = z.infer<typeof WallNodeSchema>;
