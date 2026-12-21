/** 管理双视口共用的单选、悬停和空闲清选 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { useEffect, useState } from 'react'

type SelectionView = '2d' | '3d'

/** 维护当前编辑会话的悬停和单选，enabled 表示构件能接收选择输入 */
export function useNodeSelection(enabled: boolean) {
  const [hover, setHover] = useState<{ nodeId: string; view: SelectionView } | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)

  useEffect(
    /** 绘制与网格会话接管键盘时不处理对象清选 */
    () => {
      if (!enabled || !selectedNodeId) return
      const controller = new AbortController()
      /** event 先交给输入控件、浮层和当前平移手势 */
      function clearOnEscape(event: KeyboardEvent) {
        if (event.key !== 'Escape' || event.repeat || event.defaultPrevented) return
        if (
          event.target instanceof Element &&
          event.target.closest(
            'input, textarea, select, [contenteditable], [role="dialog"], [role="menu"]',
          )
        )
          return
        window.setTimeout(
          /** 平移监听可能后注册，等同一按键分发结束后再决定是否清选 */
          () => {
            if (!controller.signal.aborted && !event.defaultPrevented)
              setSelectedNodeId(
                /** current 为最新选中 ID */ (current) =>
                  current === selectedNodeId ? null : current,
              )
          },
          0,
        )
      }
      window.addEventListener('keydown', clearOnEscape, { signal: controller.signal })
      /** 选中对象或工具变化时让待处理的按键失效 */
      return () => controller.abort()
    },
    [enabled, selectedNodeId],
  )

  useEffect(
    /* 活动工具接管输入后清空旧的悬停命中 */
    () => {
      if (!enabled) setHover(null)
    },
    [enabled],
  )

  /* 记录 view 命中的 nodeId，离开时只清理该视口的悬停反馈 */
  function setHoveredNodeId(view: SelectionView, nodeId: string | null) {
    setHover(
      /* current 确保旧视口的离开事件不会覆盖新视口的命中 */
      (current) => {
        if (!nodeId) return current?.view === view ? null : current
        return current?.view === view && current.nodeId === nodeId ? current : { nodeId, view }
      },
    )
  }

  /* 切换布局或楼层时清空当前悬停 */
  function clearHoveredNodeId() {
    setHover(null)
  }

  return {
    hoveredNodeId: enabled ? (hover?.nodeId ?? null) : null,
    selectedNodeId,
    setHoveredNodeId,
    clearHoveredNodeId,
    setSelectedNodeId,
  }
}
