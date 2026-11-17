/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */

import { useEffect, useState } from 'react'

/* 维护当前编辑会话的悬停和单选，enabled 表示构件能接收选择输入 */
export function useNodeSelection(enabled: boolean) {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)

  useEffect(
    /* 活动工具接管输入后清空旧的悬停命中 */
    () => {
      if (!enabled) setHoveredNodeId(null)
    },
    [enabled],
  )

  return {
    hoveredNodeId: enabled ? hoveredNodeId : null,
    selectedNodeId,
    setHoveredNodeId,
    setSelectedNodeId,
  }
}
