/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */
/** 将楼层对齐结果绘制成二维虚线、端点和米制距离标注 */

import type { FloorAlignmentGuide } from '@gl/core'

/* 用 guide 的楼层局部端点绘制测量，unitsPerPixel 和 heading 让标注保持屏幕尺寸和正向 */
function AlignmentGuide2D({
  guide,
  unitsPerPixel,
  heading,
}: {
  guide: FloorAlignmentGuide
  unitsPerPixel: number
  heading: number
}) {
  const {
    from: [fromX, fromZ],
    to: [toX, toZ],
    distance,
  } = guide
  const x = (fromX + toX) / 2
  const z = (fromZ + toZ) / 2

  return (
    <g pointerEvents="none">
      <line
        x1={fromX}
        y1={fromZ}
        x2={toX}
        y2={toZ}
        stroke="var(--editor-alignment-line)"
        strokeWidth={2}
        strokeDasharray="5 3"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={fromX} cy={fromZ} r={3 * unitsPerPixel} fill="var(--editor-site-selection)" />
      <circle cx={toX} cy={toZ} r={3 * unitsPerPixel} fill="var(--editor-site-selection)" />
      <text
        x={x}
        y={z - 5 * unitsPerPixel}
        transform={`rotate(${(-heading * 180) / Math.PI} ${x} ${z})`}
        fontSize={12 * unitsPerPixel}
        fontWeight={600}
        textAnchor="middle"
        strokeWidth={4 * unitsPerPixel}
        paintOrder="stroke"
        stroke="var(--editor-alignment-label-bg)"
        fill="var(--editor-alignment-label-fg)"
      >
        {distance.toFixed(2)} m
      </text>
    </g>
  )
}

/* guides 提供各轴的楼层测量线，pixelsPerMeter 和 heading 分别控制像素比例和文字朝向 */
export function AlignmentGuides2D({
  guides,
  pixelsPerMeter,
  heading,
}: {
  guides: readonly FloorAlignmentGuide[]
  pixelsPerMeter: number
  heading: number
}) {
  const unitsPerPixel = 1 / pixelsPerMeter
  return guides.map(
    /* guide 按对齐轴保持独立的 SVG 实例 */
    (guide) => (
      /* 绘制当前轴的对齐线和距离 */
      <AlignmentGuide2D
        key={guide.axis}
        guide={guide}
        unitsPerPixel={unitsPerPixel}
        heading={heading}
      />
    ),
  )
}
