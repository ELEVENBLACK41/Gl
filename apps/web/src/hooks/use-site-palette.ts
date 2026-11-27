/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

'use client'

import { useEffect, useState } from 'react'

interface SitePalette {
  night: { zenith: string; horizon: string; twilight: string; moonColor: string }
  gridColor: string
  groundColor: string
  fillColor: string
  edgeColor: string
  selectionColor: string
  invalidColor: string
  hiddenHoverColor: string
  hiddenSelectionColor: string
  nodeHoverColor: string
  nodeSelectionColor: string
  alignmentLineColor: string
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
          night: {
            zenith: styles.getPropertyValue('--editor-night-zenith').trim(),
            horizon: styles.getPropertyValue('--editor-night-horizon').trim(),
            twilight: styles.getPropertyValue('--editor-twilight-horizon').trim(),
            moonColor: styles.getPropertyValue('--editor-moonlight').trim(),
          },
          gridColor: styles.getPropertyValue('--editor-placement-grid').trim(),
          groundColor: styles.getPropertyValue('--editor-ground').trim(),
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
