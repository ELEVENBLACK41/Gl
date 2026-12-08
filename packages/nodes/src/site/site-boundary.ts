/** 检查场地边界的点序与相交关系 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

// 本文件为初始的节点校验规则，供宿主在创建新场景或修改场地轮廓时使用

type SitePoint = readonly [x: number, z: number];
type SiteBoundary = readonly SitePoint[];

/* 计算点 c 相对有向线段 a 到 b 的转向，正负表示两侧，零表示共线 */
function cornerTurn(a: SitePoint, b: SitePoint, c: SitePoint) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/* 判断已知共线的 point 是否落在端点 a 和 b 之间，包含端点 */
function containsCollinearPoint(a: SitePoint, b: SitePoint, point: SitePoint) {
  return (
    point[0] >= Math.min(a[0], b[0]) &&
    point[0] <= Math.max(a[0], b[0]) &&
    point[1] >= Math.min(a[1], b[1]) &&
    point[1] <= Math.max(a[1], b[1])
  );
}

/* 判断线段 a 到 b 与 c 到 d 是否相交、接触或共线重叠 */
function segmentsIntersect(a: SitePoint, b: SitePoint, c: SitePoint, d: SitePoint) {
  const abc = Math.sign(cornerTurn(a, b, c));
  const abd = Math.sign(cornerTurn(a, b, d));
  const cda = Math.sign(cornerTurn(c, d, a));
  const cdb = Math.sign(cornerTurn(c, d, b));
  return (
    (abc * abd < 0 && cda * cdb < 0) ||
    (abc === 0 && containsCollinearPoint(a, b, c)) ||
    (abd === 0 && containsCollinearPoint(a, b, d)) ||
    (cda === 0 && containsCollinearPoint(c, d, a)) ||
    (cdb === 0 && containsCollinearPoint(c, d, b))
  );
}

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
    if (turn === 0) {
      const direction =
        (end[0] - start[0]) * (next[0] - end[0]) + (end[1] - start[1]) * (next[1] - end[1]);
      if (direction < 0) return false;
    }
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
