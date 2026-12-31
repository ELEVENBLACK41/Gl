/** 读取主题对应的场地、构件与辅助显示颜色 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

'use client'

import { useEffect, useState } from 'react'

interface SitePalette {
  resize: { dot: string; ring: string }
  gizmo: { x: string; y: string; z: string; hover: string; active: string }
  gridColor: string
  groundColor: string
  wallFaceColor: string
  wallCapColor: string
  roomFloorColor: string
  roomCeilingColor: string
  roomNightLightColor: string
  fillColor: string
  edgeColor: string
  selectionColor: string
  invalidColor: string
  hiddenHoverColor: string
  hiddenSelectionColor: string
  nodeHoverColor: string
  nodeSelectionColor: string
  alignmentLineColor: string
  endpointColor: string
}

/* 从根样式读取场地和构件描边的 WebGL 颜色，在主题变化时同步更新 */
export function useSitePalette() {
  const [palette, setPalette] = useState<SitePalette>()

  useEffect(
    /* 订阅根节点的主题类 */
    () => {
      const root = document.documentElement

      /* 读取根样式中已生效的场地与构件颜色 token */
      function updatePalette() {
        const styles = getComputedStyle(root)
        setPalette({
          resize: {
            dot: styles.getPropertyValue('--editor-resize-dot').trim(),
            ring: styles.getPropertyValue('--editor-resize-ring').trim(),
          },
          gizmo: {
            x: styles.getPropertyValue('--editor-gizmo-x').trim(),
            y: styles.getPropertyValue('--editor-gizmo-y').trim(),
            z: styles.getPropertyValue('--editor-gizmo-z').trim(),
            hover: styles.getPropertyValue('--editor-gizmo-hover').trim(),
            active: styles.getPropertyValue('--editor-gizmo-active').trim(),
          },
          gridColor: styles.getPropertyValue('--editor-placement-grid').trim(),
          groundColor: styles.getPropertyValue('--editor-ground').trim(),
          wallFaceColor: styles.getPropertyValue('--editor-wall-face').trim(),
          wallCapColor: styles.getPropertyValue('--editor-wall-cap').trim(),
          roomFloorColor: styles.getPropertyValue('--editor-room-floor').trim(),
          roomCeilingColor: styles.getPropertyValue('--editor-room-ceiling').trim(),
          roomNightLightColor: styles.getPropertyValue('--editor-room-night-light').trim(),
          fillColor: styles.getPropertyValue('--editor-site-fill').trim(),
          edgeColor: styles.getPropertyValue('--editor-site-edge').trim(),
          selectionColor: styles.getPropertyValue('--editor-site-selection').trim(),
          invalidColor: styles.getPropertyValue('--editor-site-invalid').trim(),
          hiddenHoverColor: styles.getPropertyValue('--editor-node-hover-hidden').trim(),
          /* 旧主题缺少遮挡色时，沿用主题里的场地选中色以区分前后轮廓 */
          hiddenSelectionColor:
            styles.getPropertyValue('--editor-node-selection-hidden').trim() ||
            styles.getPropertyValue('--editor-site-selection').trim(),
          nodeHoverColor: styles.getPropertyValue('--editor-node-hover').trim(),
          nodeSelectionColor: styles.getPropertyValue('--editor-node-selection').trim(),
          /* 旧主题尚无吸附色时，沿用已有的绿色交互标记 */
          endpointColor: styles.getPropertyValue('--editor-snap-endpoint').trim() || styles.getPropertyValue('--editor-site-selection').trim(),
          alignmentLineColor: styles.getPropertyValue('--editor-alignment-line').trim(),
        })
      }

      updatePalette()
      const observer = new MutationObserver(updatePalette)
      observer.observe(root, { attributes: true, attributeFilter: ['class'] })

      /* 卸载时移除主题观察器 */
      return () => observer.disconnect()
    },
    [],
  )

  return palette
}
