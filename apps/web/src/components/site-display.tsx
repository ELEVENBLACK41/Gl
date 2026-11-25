/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */

'use client'

import { type PlanPoint, type PlanReference, PlanSurface } from '@gl/viewer-web'

/* 在 reference 中用 boundary 绘制场地，palette 提供颜色，showFill 控制场地填色 */
export function SiteDisplay({
  boundary,
  reference,
  palette,
  showFill = true,
}: {
  boundary: readonly PlanPoint[]
  reference: PlanReference
  palette: { fillColor: string; edgeColor: string }
  showFill?: boolean
}) {
  return (
    <>
      {/* 场地填色和轮廓共享编辑工具的参考系 */}
      <PlanSurface
        points={boundary}
        reference={reference}
        fillColor={showFill ? palette.fillColor : undefined}
        edgeColor={palette.edgeColor}
      />
    </>
  )
}
