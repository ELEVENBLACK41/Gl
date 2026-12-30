/** 定义楼层房间的身份、围合状态、有向边界和表面意图，不保存派生轮廓或面积 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from '@gl/core/schema'
import { z } from 'zod'

/** 区间两端从正式墙起点量米，反向区间保留原序 */
const spanSchema = z
  .strictObject({
    wallId: BaseNodeSchema.shape.id,
    from: z.number().nonnegative(),
    to: z.number().nonnegative(),
  })
  .refine(/** span 必须有方向 */ (span) => span.from !== span.to, {
    path: ['to'],
    message: '房间边界区间不能为零长',
  })

const edgeSchema = z.strictObject({
  edgeId: z.string().min(1),
  spans: z.array(spanSchema).min(1),
})

export const RoomNodeSchema = BaseNodeSchema.extend({
  type: z.literal('architecture:room'),
  parentId: BaseNodeSchema.shape.parentId.unwrap(),
  number: z.int().positive(),
  name: z.string().optional(),
  enclosureStatus: z.enum(['enclosed', 'open']),
  edges: z.array(edgeSchema),
  /** 局部标高只计一次。首版完成面位于本层工作面，顶面保存创建时的高度 */
  floor: z.strictObject({ elevation: z.literal(0), finish: z.string().min(1).optional() }),
  ceiling: z.strictObject({ height: z.number().positive(), finish: z.string().min(1).optional() }),
}).refine(
  /** room 失围后仅保留身份和表面意图，闭合直墙房间至少有三条逻辑边 */
  (room) => (room.enclosureStatus === 'open' ? room.edges.length === 0 : room.edges.length >= 3),
  { path: ['edges'], message: '失围房间须清空边界，闭合房间至少需要三条边' },
)

export type RoomNode = z.infer<typeof RoomNodeSchema>
