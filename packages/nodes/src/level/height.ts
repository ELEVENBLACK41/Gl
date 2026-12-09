/** 提供新建楼层的默认层高，并兼容仅保存标高的旧场景 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import type { LevelNode } from './schema.js'

export const defaultLevelHeight = 4

/* 优先使用 level 自身的层高，缺省时从 levels 中寻找同栋最近的更高楼层 */
export function getLevelHeight(level: LevelNode, levels: readonly LevelNode[]) {
  if (level.height !== undefined) return level.height
  let nearest = Infinity
  for (const candidate of levels) {
    if (candidate.parentId !== level.parentId) continue
    const difference = candidate.elevation - level.elevation
    if (difference > 0 && difference < nearest) nearest = difference
  }
  return Number.isFinite(nearest) ? nearest : defaultLevelHeight
}
