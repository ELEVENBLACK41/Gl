/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */
// 本文件为初始的节点校验规则，供宿主在创建新场景或修改场地轮廓时使用

type SitePoint = readonly [x: number, z: number];
type SiteBoundary = readonly [SitePoint, SitePoint, SitePoint, SitePoint];

/* 计算由 a、b、c 三个相邻角点组成的转向，正负表示两种方向，零表示共线 */
function cornerTurn(a: SitePoint, b: SitePoint, c: SitePoint) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/* 检查按边界顺序排列的四个角点，允许凹形并拒绝退化和对边相交 */
export function isValidSiteBoundary([a, b, c, d]: SiteBoundary) {
  const turns = [
    cornerTurn(a, b, c),
    cornerTurn(b, c, d),
    cornerTurn(c, d, a),
    cornerTurn(d, a, b),
  ] as const;
  for (const turn of turns) {
    if (!Number.isFinite(turn) || turn === 0) return false;
  }

  const [abc, bcd, cda, dab] = turns.map(Math.sign);
  const crossesAB = abc !== dab && cda !== bcd;
  const crossesBC = bcd !== abc && dab !== cda;
  return !crossesAB && !crossesBC;
}
