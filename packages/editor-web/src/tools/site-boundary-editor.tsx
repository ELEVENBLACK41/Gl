/* 最后修改时间：2026-11-10；Edit By 性感蟑螂-Sliye */

import {
  PlanDragHandle,
  PlanEdgeOverlay,
  PlanOverlay,
  type PlanPoint,
  type PlanReference,
  PlanSurface,
} from '@gl/viewer-web'
import type { SiteBoundaryDrag } from './use-site-boundary-drag'

/*
 * 用 boundary、reference 和 drag 绘制三维边界交互
 * selectionColor 与 invalidColor 分别提供选中和非法状态的主题颜色
 */
export function SiteBoundaryEditor({
  boundary,
  reference,
  selectionColor,
  invalidColor,
  drag: {
    draft,
    edges,
    selectedEdge,
    selectedCorners,
    selectEdge,
    startCorner,
    updateCorner,
    finishDrag,
  },
}: {
  boundary: readonly PlanPoint[]
  reference: PlanReference
  selectionColor: string
  invalidColor: string
  drag: SiteBoundaryDrag
}) {
  const points = draft?.points ?? boundary
  const color = draft && !draft.valid ? invalidColor : selectionColor

  return (
    <>
      {/* 非法草稿仅显示红色轮廓，由宿主继续绘制正式场地 */}
      {draft && !draft.valid && (
        <PlanSurface points={draft.points} reference={reference} edgeColor={invalidColor} />
      )}
      {/* 三维边的 Mesh 拾取区域与选中描边 */}
      {edges.map(
        /* 以 index 标识首尾闭合边，拖动期间由当前角点独占输入 */
        ({ start, end, index }) => (
          <PlanEdgeOverlay
            key={index}
            start={start}
            end={end}
            reference={reference}
            label={`场地边 ${index + 1}`}
            highlightColor={selectedEdge === index ? color : undefined}
            onSelect={draft ? undefined : /* 将当前边同步给两个视口 */ () => selectEdge(index)}
          />
        ),
      )}
      {/* 选中边的两个三维端点手柄 */}
      {selectedCorners.map(
        /* 通过角点 index 保持拖动中的手柄实例 */
        (index) => {
          const point = points[index]
          if (!point) return null
          return (
            <PlanDragHandle
              key={index}
              point={point}
              reference={reference}
              label={`拖动场地角点 ${index + 1}`}
              color={color}
              disabled={draft !== null && (draft.view !== '3d' || draft.index !== index)}
              onStart={
                /* 由三维视口开始移动该角点 */
                () => startCorner('3d', index)
              }
              onMove={updateCorner}
              onEnd={finishDrag}
            />
          )
        },
      )}
      {/* 边长标注只负责显示，位于选中边或拖动草稿的中点 */}
      {edges.map(
        /* 在 center 显示对应边的长度 */
        ({ center, length, index }) =>
          (draft || selectedEdge === index) && (
            <PlanOverlay key={`edge-${index}`} point={center} reference={reference}>
              <span className="rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none">
                {length.toFixed(2)} m
              </span>
            </PlanOverlay>
          ),
      )}
    </>
  )
}
