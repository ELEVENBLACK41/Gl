/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */
/**
 * Box 单独构建得2D俯视效果  
 * 
 */
import type { BaseNode } from '@gl/core/schema'
import { memo } from 'react'
import { BoxNodeSchema } from './schema.js'

export const BoxPlanRenderer = memo(
  /* 用 node 的局部底面中心、尺寸与朝向绘制真实俯视轮廓 */
  function BoxPlanRenderer({ node }: { node: Readonly<BaseNode> }) {
    const {
      position: [x, , z],
      size: [width, , depth],
      rotation,
      color,
    } = BoxNodeSchema.parse(node)

    return (
      <rect
        x={x - width / 2}
        y={z - depth / 2}
        width={width}
        height={depth}
        transform={`rotate(${(-rotation * 180) / Math.PI} ${x} ${z})`}
        fill={color}
        fillOpacity={0.25}
        vectorEffect="non-scaling-stroke"
      />
    )
  },
)
