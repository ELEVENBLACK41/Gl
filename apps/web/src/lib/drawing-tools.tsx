/** 组装 Web 宿主的绘制工具、卡片外观和预览组件 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import { buildRectangleWallSegments, createWallNode } from '@gl/architecture'
import { WallPreview } from '@gl/architecture/render'
import type { PlanPoint } from '@gl/viewer-web'

/* first 与 opposite 来自取点会话，其余显示参数交给共享墙段预览 */
function RectangleWallPreview({
  first,
  opposite,
  ...display
}: {
  first: PlanPoint
  opposite: PlanPoint
  height: number
  view: '2d' | '3d'
  color: string
}) {
  return (
    /* 矩形工具只组装对角取点与墙段预览 */
    <WallPreview segments={buildRectangleWallSegments(first, opposite)} {...display} />
  )
}

export const rectangleTool = {
  id: 'wall.rectangle',
  shape: 'rectangle',
  label: 'Rectangle',
  gridStep: 0.25,
  Preview: RectangleWallPreview,
  /* 在 levelId 所属楼层按层高 height 创建正式墙，first 与 opposite 沿用预览的对角顺序 */
  createNodes(levelId: string, height: number, first: PlanPoint, opposite: PlanPoint) {
    return buildRectangleWallSegments(first, opposite).map(
      /* 每条中心线 segment 对应一个独立墙节点 */
      (segment) => createWallNode({ ...segment, parentId: levelId, height }),
    )
  },
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="m2 8 7-5 13 3-6 6Zm4-1 10 2.5 2.4-2.3L9.6 5Z" />
      <path d="m2 9 14 4v7L2 16Z" opacity=".8" />
      <path d="m17 13 5-5v7l-5 5Z" opacity=".6" />
    </svg>
  ),
} as const

export type DrawTool = typeof rectangleTool
