/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 在平面视口中显示摆放候选的轮廓和对齐标注 */

import type { FloorAlignmentGuide } from '@gl/core'
import { PlanNodeGeometry, type PlanNodeRenderer } from '@gl/viewer-web'
import { useStore } from 'zustand'
import type { PlacementPreviewSource } from './use-node-placement'

/* 用 guide 的楼层局部端点绘制测量，unitsPerPixel 和 heading 让标注保持屏幕尺寸和正向 */
function PlanAlignmentGuide({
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
    <g>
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

/*
 * 从 source 订阅同一份摆放候选，通过 renderers 显示构件轮廓和有效性
 * pixelsPerMeter 与 heading 用于在当前平面视口显示辅助测量
 */
export function PlanNodePlacementPreview({
  source,
  renderers,
  pixelsPerMeter,
  heading,
}: {
  source: PlacementPreviewSource
  renderers: ReadonlyMap<string, PlanNodeRenderer>
  pixelsPerMeter: number
  heading: number
}) {
  const draft = useStore(
    source,
    /* 平面预览只订阅构件草稿 */
    (state) => state.draft,
  )
  if (!draft?.placement) return null

  const { candidate, result } = draft.placement
  const renderer = renderers.get(candidate.type)

  const valid = result.status === 'clear' && !draft.error
  return (
    <g pointerEvents="none" className="[&_*]:pointer-events-none">
      {renderer && (
        <g
          data-plan-placement-preview={valid ? 'valid' : 'invalid'}
          stroke={valid ? 'var(--editor-site-selection)' : 'var(--editor-site-invalid)'}
          strokeWidth={2}
        >
          {/* 复用正式平面轮廓绘制当前候选，整层辅助图形退出拾取 */}
          <PlanNodeGeometry node={candidate} renderer={renderer} />
        </g>
      )}
      {'alignment' in result &&
        result.alignment?.guides.map(
          /* 侧视图与平面图按同一轴标识和端点显示距离 */
          (guide) => (
            /* 在平面图显示同一摆放候选的测量结果 */
            <PlanAlignmentGuide
              key={guide.axis}
              guide={guide}
              unitsPerPixel={1 / pixelsPerMeter}
              heading={heading}
            />
          ),
        )}
    </g>
  )
}
