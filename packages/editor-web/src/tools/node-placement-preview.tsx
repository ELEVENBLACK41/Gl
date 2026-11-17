/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */

import { useStore } from 'zustand'
import type { PlacementPreviewSource } from './use-node-placement'

/* 从 source 读取候选落点，仅移动预览组，复用启动时提供的构件内容 */
export function NodePlacementPreview({ source }: { source: PlacementPreviewSource }) {
  const draft = useStore(source)
  if (!draft?.point) return null
  const [x, z] = draft.point
  const [startX, , startZ] = draft.node.position

  return <group position={[x - startX, 0, z - startZ]}>{draft.preview}</group>
}
