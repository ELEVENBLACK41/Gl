/** 检查场地边界的点序与相交关系 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { type FloorPlanRing, getSimpleRingWinding } from '@gl/core'

// 本文件为初始的节点校验规则，供宿主在创建新场景或修改场地轮廓时使用

/* 检查有序闭合的 boundary，允许凹形和同向共线边，拒绝退化与不合法相交 */
export function isValidSiteBoundary(boundary: FloorPlanRing) {
  return getSimpleRingWinding(boundary) !== 0
}
