/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */
/** 在平面视口中显示摆放候选的轮廓和对齐标注 */

import { AlignmentGuides2D, PlanNodeGeometry, type PlanNodeRenderer } from '@gl/viewer-web'
import { useStore } from 'zustand'
import type { PlacementPreviewSource } from './use-node-placement'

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
  if (draft.shape?.division) return draft.shape.division.plan(candidate, valid, pixelsPerMeter, heading)
  return (
    <g pointerEvents="none" className="[&_*]:pointer-events-none">
      {renderer && (
        <g
          data-plan-placement-preview={valid ? 'valid' : 'invalid'}
          stroke={valid ? 'var(--editor-site-selection)' : 'var(--editor-site-invalid)'}
          strokeWidth={2}
        >
          {/* 复用正式平面轮廓绘制当前候选，整层辅助图形退出拾取 */}
          <PlanNodeGeometry
            node={candidate}
            renderer={renderer}
            footprint={
              'volume' in result && 'footprint' in result.volume
                ? result.volume.footprint
                : undefined
            }
          />
        </g>
      )}
      {'alignment' in result && result.alignment && (
        /* 将同一份楼层对齐结果交给二维渲染器 */
        <AlignmentGuides2D
          guides={result.alignment.guides}
          pixelsPerMeter={pixelsPerMeter}
          heading={heading}
        />
      )}
    </g>
  )
}
