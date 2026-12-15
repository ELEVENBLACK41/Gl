/** 定义旧 Box 存档与新建长方体共用的尺寸参数 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from '@gl/core/schema'
import { z } from 'zod'

/* 参数化长方体；以底面中心为锚点，几何中心偏移由后续显示入口处理 */
export const BoxNodeSchema = BaseNodeSchema.extend({
  type: z.literal('primitive:box'),
  /* 必须提供所属楼层 ID，实际归属由节点定义的关系规则检查 */
  parentId: BaseNodeSchema.shape.parentId.unwrap(),
  /* 锚点在楼层内的 [x, y, z] 局部坐标，单位为米，Y 向上 */
  position: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  /* 绕局部 Y 轴的旋转角，单位为弧度，保持底面与楼层平行 */
  rotation: z.number().default(0),
  /* 沿自身 X、Y、Z 轴的尺寸，单位为米；尺寸直接驱动几何，不另存 scale */
  size: z
    .tuple([
      z.number().positive('X 轴尺寸必须大于 0'),
      z.number().positive('Y 轴尺寸必须大于 0'),
      z.number().positive('Z 轴尺寸必须大于 0'),
    ])
    .default([1, 1, 1]),
  /* 使用六位十六进制 sRGB 颜色，显示入口负责转换为渲染材质 */
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, '颜色必须是 #RRGGBB 格式')
    .default('#457a97'),
})

export type BoxNode = z.infer<typeof BoxNodeSchema>
