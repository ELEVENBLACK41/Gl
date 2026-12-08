/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */
/** 在三维视口中显示场地边界、编辑手柄和边长，拖动交给共享场地会话 */

import {
  PlanDragHandle,
  PlanEdgeOverlay,
  PlanOverlay,
  type PlanReference,
  PlanSurface,
} from '@gl/viewer-web'
import { SITE_MIDPOINT_DRAG_PIXELS, type SiteBoundaryDrag } from './use-site-boundary-drag'

/*
 * 用 reference 和 drag 绘制三维边界交互
 * selectionColor 与 invalidColor 分别提供选中和非法状态的主题颜色
 */
export function SiteBoundaryEditor3D({
  reference,
  selectionColor,
  invalidColor,
  drag: {
    draft,
    edges,
    getViewState,
    selectEdge,
    setEdgeHover,
    startCorner,
    startMidpoint,
    updateCorner,
    finishDrag,
  },
}: {
  reference: PlanReference
  selectionColor: string
  invalidColor: string
  drag: SiteBoundaryDrag
}) {
  const { highlightedEdges, handles } = getViewState('3d')
  const color = draft && !draft.valid ? invalidColor : selectionColor

  return (
    <>
      {/* 非法草稿仅显示红色轮廓，由宿主继续绘制正式场地 */}
      {draft && !draft.valid && (
        <PlanSurface points={draft.points} reference={reference} edgeColor={invalidColor} />
      )}
      {/* 三维边的 Mesh 拾取区域和悬停、选中描边 */}
      {edges.map(
        /* 以 index 标识首尾闭合边，拖动期间由当前角点独占输入 */
        ({ start, end, index }) => (
          <PlanEdgeOverlay
            key={index}
            start={start}
            end={end}
            reference={reference}
            label={`场地边 ${index + 1}`}
            highlightColor={highlightedEdges.includes(index) ? color : undefined}
            onSelect={draft ? undefined : /* 将当前边同步给两个视口 */ () => selectEdge(index)}
            onHoverChange={
              draft
                ? undefined
                : /* 将 hovered 对应的边命中限制在三维视口 */
                  (hovered) => setEdgeHover('3d', index, hovered)
            }
          />
        ),
      )}
      {/* 边的端点和较小的三维中点手柄 */}
      {handles.map(
        /* 以手柄 kind 和 index 保持插点前后的三维捕获对象 */
        ({ kind, index, edgeIndex, point }) => (
          <PlanDragHandle
            key={`${kind}-${index}`}
            point={point}
            reference={reference}
            label={
              kind === 'midpoint'
                ? `拖动场地边 ${edgeIndex + 1} 的中点添加角点`
                : `拖动场地角点 ${index + 1}`
            }
            color={color}
            disabled={draft !== null && draft.view !== '3d'}
            markerRadiusPixels={kind === 'midpoint' && !draft ? 4 : 6}
            minMovePixels={kind === 'midpoint' ? SITE_MIDPOINT_DRAG_PIXELS : undefined}
            onHoverChange={
              draft
                ? undefined
                : /* 保持指针移到手柄时所属 edgeIndex 的高亮 */
                  (hovered) => setEdgeHover('3d', edgeIndex, hovered)
            }
            onStart={
              /* 在三维开始手柄拖动，cancel 释放该视口的指针捕获 */
              (cancel) =>
                kind === 'midpoint'
                  ? startMidpoint('3d', index, cancel)
                  : startCorner('3d', index, cancel)
            }
            onMove={updateCorner}
            onEnd={finishDrag}
          />
        ),
      )}
      {/* 边长标注只负责显示，位于选中边或拖动草稿的中点 */}
      {edges.map(
        /* 在 center 显示对应边的长度 */
        ({ center, length, index }) =>
          (draft || highlightedEdges.includes(index)) && (
            <PlanOverlay key={`edge-${index}`} point={center} reference={reference}>
              <span className="block -translate-y-5 rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none">
                {length.toFixed(2)} m
              </span>
            </PlanOverlay>
          ),
      )}
    </>
  )
}
