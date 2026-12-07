/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 本文件为初始的节点校验规则，供宿主在创建新场景或修改场地轮廓时使用 */

import { cornerTurn, edgesBacktrack, segmentsIntersect } from "./plan-outline.js";

type SitePoint = readonly [x: number, z: number];
type SiteBoundary = readonly SitePoint[];

/* 检查有序闭合的 boundary，允许凹形和同向共线边，拒绝退化与不合法相交 */
export function isValidSiteBoundary(boundary: SiteBoundary) {
  const length = boundary.length;
  if (length < 3) return false;
  const first = boundary[0]!;

  let twiceArea = 0;
  for (const [index, start] of boundary.entries()) {
    const end = boundary[(index + 1) % length]!;
    const next = boundary[(index + 2) % length]!;
    if (start[0] === end[0] && start[1] === end[1]) return false;

    const turn = cornerTurn(start, end, next);
    if (!Number.isFinite(turn)) return false;
    if (edgesBacktrack(start, end, next, turn)) return false;
    twiceArea += cornerTurn(first, start, end);

    /* 相邻边已检查反向重叠，成对相交检查只比较没有公共端点的边 */
    const limit = index === 0 ? length - 1 : length;
    for (let other = index + 2; other < limit; other++) {
      if (segmentsIntersect(start, end, boundary[other]!, boundary[(other + 1) % length]!)) {
        return false;
      }
    }
  }

  return Number.isFinite(twiceArea) && twiceArea !== 0;
}
