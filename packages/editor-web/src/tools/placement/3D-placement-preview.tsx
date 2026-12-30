/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */
/** 在三维视口中显示摆放候选、局部网格、占用体和对齐标注 */

import {
  AlignmentGuides3D,
  PlacementGrid,
  PlacementVolumeFeedback,
  type PlanReference,
  type SceneNodeRenderer,
  SceneRenderer,
} from '@gl/viewer-web'
import { useMemo } from 'react'
import { useStore } from 'zustand'
import type { PlacementPreviewSource } from './use-node-placement'

/*
 * 从 source 读取候选，通过 renderers 取得构件预览，在同一楼层显示模型与占用体
 * reference 提供楼层参考，gridColor、feedbackColors 与 alignmentColors 由宿主提供
 */
export function NodePlacementPreview({
  source,
  renderers,
  reference,
  gridColor,
  feedbackColors,
  alignmentColors,
}: {
  source: PlacementPreviewSource
  renderers: ReadonlyMap<string, SceneNodeRenderer>
  reference: PlanReference
  gridColor?: string
  feedbackColors?: { valid: string; invalid: string }
  alignmentColors?: { line: string; marker: string }
}) {
  const { draft, snapping } = useStore(source)
  const node = draft?.node
  const rotating = !!draft?.rotation
  const shape = draft?.shape
  const preview = useMemo(
    /* 两种变换都复用初始模型，避免逐帧重新三角化 */
    () => {
      if (!node || shape) return null
      if (rotating) {
        /* 复用辅助标注的亮色和正式外轮廓，预览不绑定悬停与选择事件 */
        const selectionColor = getComputedStyle(document.documentElement)
          .getPropertyValue('--editor-alignment-label-fg')
          .trim()
        return (
          /* 旋转时保留实体材质和清晰的外轮廓 */
          <SceneRenderer
            nodes={[node]}
            renderers={renderers}
            selection={{ selectedNodeId: node.id, hoveredNodeId: null, selectionColor }}
          />
        )
      }
      const Renderer = renderers.get(node.type)
      if (!Renderer) return null

      return (
        <>
          {/* 新建和移动时使用半透明预览 */}
          <Renderer node={node} preview />
        </>
      )
    },
    [node, renderers, rotating, shape],
  )
  if (!draft?.placement) return null

  const { candidate, result } = draft.placement
  if (shape?.division) return shape.division.scene(candidate, result.status === 'clear' && !draft.error, reference)
  const Renderer = (shape || draft.placement.related?.length) && renderers.get(candidate.type)
  const [x, , z] = candidate.position
  const [startX, , startZ] = draft.node.position
  const turn =
    typeof candidate.rotation === 'number' && typeof draft.node.rotation === 'number'
      ? candidate.rotation - draft.node.rotation
      : 0
  const color =
    result.status === 'clear' && !draft.error ? feedbackColors?.valid : feedbackColors?.invalid

  return (
    <>
      <group position={reference.origin} rotation={[0, reference.rotation, 0]}>
        {/* 候选位置已按楼层参考原点吸附，两侧共用同一步长 */}
        {draft.snapProfile && snapping.mode === 'grid' && gridColor && (
          <PlacementGrid position={candidate.position} step={snapping.step} color={gridColor} />
        )}
        {/* 形状和联动候选使用本帧轮廓，普通平移和旋转复用原始模型 */}
        {Renderer ? (
          <Renderer
            node={candidate}
            footprint={'volume' in result && 'footprint' in result.volume ? result.volume.footprint : undefined}
            preview
          />
        ) : (
          <group position={[x, 0, z]} rotation={[0, turn, 0]}>
            <group position={[-startX, 0, -startZ]}>{preview}</group>
          </group>
        )}
        {/* 占用体已经位于候选的楼层局部位置，直接交给公共反馈组件 */}
        {(!rotating || result.status !== 'clear') && 'volume' in result && color && (
          <PlacementVolumeFeedback volume={result.volume} color={color} />
        )}
      </group>
      {/* 对齐线与标注使用同一楼层参考投到世界坐标 */}
      {'alignment' in result && result.alignment && alignmentColors && (
        <AlignmentGuides3D
          guides={result.alignment.guides}
          reference={reference}
          colors={alignmentColors}
        />
      )}
    </>
  )
}
