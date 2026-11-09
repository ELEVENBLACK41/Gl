/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

"use client";

import { type PlanPoint, PlanSurface } from "@gl/viewer-web";

/* 使用 boundary 的米制坐标绘制场地填色和轮廓，供查看和编辑会话共用 */
export function SiteDisplay({ boundary }: { boundary: readonly PlanPoint[] }) {
  return (
    <PlanSurface points={boundary} fillColor="#afc1b3" edgeColor="#587064" />
  );
}
