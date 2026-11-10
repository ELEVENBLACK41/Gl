/* 最后修改时间：2026-11-10；Edit By 性感蟑螂-Sliye */

'use client'

import { type PlanPoint, type PlanReference, PlanSurface } from '@gl/viewer-web'

/* 在 reference 中用 boundary 绘制场地，palette 提供填色和轮廓色 */
export function SiteDisplay({
  boundary,
  reference,
  palette,
}: {
  boundary: readonly PlanPoint[]
  reference: PlanReference
  palette: { fillColor: string; edgeColor: string }
}) {
  return (
    <>
      {/* 场地填色和轮廓共享编辑工具的参考系 */}
      <PlanSurface
        points={boundary}
        reference={reference}
        fillColor={palette.fillColor}
        edgeColor={palette.edgeColor}
      />
    </>
  )
}
