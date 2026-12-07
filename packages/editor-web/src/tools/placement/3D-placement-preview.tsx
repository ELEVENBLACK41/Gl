/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 在三维视口中显示摆放候选、局部网格、占用体和对齐标注 */

import {
  PlacementAlignmentGuides,
  PlacementGrid,
  PlacementVolumeFeedback,
  type PlanReference,
  type SceneNodeRenderer,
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
  const preview = useMemo(
    /* 按 node 的类型取已注册的模型，指针移动时沿用初始模型 */
    () => {
      if (!node) return null
      const Renderer = renderers.get(node.type)
      if (!Renderer) return null

      return (
        <>
          {/* 用注册的正式模型组件绘制不可拾取的半透明预览 */}
          <Renderer node={node} preview />
        </>
      )
    },
    [node, renderers],
  )
  if (!draft?.placement) return null

  const { candidate, result } = draft.placement
  const [x, , z] = candidate.position
  const [startX, , startZ] = draft.node.position
  const color =
    result.status === 'clear' && !draft.error ? feedbackColors?.valid : feedbackColors?.invalid

  return (
    <>
      <group position={reference.origin} rotation={[0, reference.rotation, 0]}>
        {/* 候选位置已按楼层参考原点吸附，两侧共用同一步长 */}
        {draft.snapProfile && snapping.mode === 'grid' && gridColor && (
          <PlacementGrid position={candidate.position} step={snapping.step} color={gridColor} />
        )}
        {/* 构件本体的预览模型从初始位置平移到候选位置 */}
        <group position={[x - startX, 0, z - startZ]}>{preview}</group>
        {/* 占用体已经位于候选的楼层局部位置，直接交给公共反馈组件 */}
        {'volume' in result && color && (
          <PlacementVolumeFeedback volume={result.volume} color={color} />
        )}
      </group>
      {/* 对齐线与标注使用同一楼层参考投到世界坐标 */}
      {'alignment' in result && result.alignment && alignmentColors && (
        <PlacementAlignmentGuides
          guides={result.alignment.guides}
          reference={reference}
          colors={alignmentColors}
        />
      )}
    </>
  )
}
