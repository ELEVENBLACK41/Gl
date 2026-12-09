/** 组装 Web 宿主的绘制工具、卡片外观和预览组件 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import { buildRectangleWallSegments, createWallNode } from '@gl/architecture'
import { WallPreview } from '@gl/architecture/render'
import type { PlanPoint } from '@gl/viewer-web'

interface WallPreviewProps {
  first: PlanPoint
  opposite: PlanPoint
  height: number
  view: '2d' | '3d'
  color: string
}

/* first 与 opposite 来自取点会话，其余显示参数交给共享墙段预览 */
function RectangleWallPreview({ first, opposite, ...display }: WallPreviewProps) {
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

/* first 和 opposite 分别为单墙起点与实时吸附终点，display 沿用楼层高度和视口配色 */
function SingleWallPreview({ first, opposite, ...display }: WallPreviewProps) {
  return (
    /* 单段与矩形共用墙体预览 */
    <WallPreview segments={[{ start: first, end: opposite }]} {...display} />
  )
}

export const wallTool = {
  id: 'wall.line',
  shape: 'line',
  label: 'Wall',
  gridStep: 0.25,
  Preview: SingleWallPreview,
  /* 在 levelId 对应楼层按层高 height 创建单墙，start 和 end 保留用户取点方向 */
  createNodes(levelId: string, height: number, start: PlanPoint, end: PlanPoint) {
    return [createWallNode({ parentId: levelId, height, start, end })]
  },
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m2 10 16-8 4 2-16 8Z" />
      <path d="m2 11 3.5 1.75V22L2 20.25Z" opacity=".6" />
      <path d="M6.5 12.75 22 5v9.25L6.5 22Z" opacity=".8" />
    </svg>
  ),
} as const

export const drawingTools = [rectangleTool, wallTool] as const
export type DrawTool = (typeof drawingTools)[number]
