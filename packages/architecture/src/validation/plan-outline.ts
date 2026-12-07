/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 复用场地和墙体轮廓的平面几何判定，逐边检查多边形草稿 */

type OutlinePoint = readonly [x: number, z: number];

/* 计算点 c 相对有向线段 a 到 b 的转向，正负表示两侧，零表示共线 */
export function cornerTurn(a: OutlinePoint, b: OutlinePoint, c: OutlinePoint) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/* 判断已知共线的 point 是否落在端点 a 和 b 之间，包含端点 */
function containsCollinearPoint(a: OutlinePoint, b: OutlinePoint, point: OutlinePoint) {
  return (
    point[0] >= Math.min(a[0], b[0]) &&
    point[0] <= Math.max(a[0], b[0]) &&
    point[1] >= Math.min(a[1], b[1]) &&
    point[1] <= Math.max(a[1], b[1])
  );
}

/* 判断线段 a 到 b 与 c 到 d 是否相交、接触或重叠，turn 采用调用方的转向精度 */
export function segmentsIntersect(
  a: OutlinePoint,
  b: OutlinePoint,
  c: OutlinePoint,
  d: OutlinePoint,
  turn = cornerTurn,
) {
  const abc = Math.sign(turn(a, b, c));
  const abd = Math.sign(turn(a, b, d));
  const cda = Math.sign(turn(c, d, a));
  const cdb = Math.sign(turn(c, d, b));
  return (
    (abc * abd < 0 && cda * cdb < 0) ||
    (abc === 0 && containsCollinearPoint(a, b, c)) ||
    (abd === 0 && containsCollinearPoint(a, b, d)) ||
    (cda === 0 && containsCollinearPoint(c, d, a)) ||
    (cdb === 0 && containsCollinearPoint(c, d, b))
  );
}

/* 用已计算的转向 turn 判断相邻边 a 到 b、b 到 c 是否沿原路折返 */
export function edgesBacktrack(a: OutlinePoint, b: OutlinePoint, c: OutlinePoint, turn: number) {
  return (
    turn === 0 &&
    (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0
  );
}

/* 对吸附点 a、b、c 的叉积按坐标量级和边长估计舍入误差，避免小数格点共线却被判为转角 */
function polygonTurn(a: OutlinePoint, b: OutlinePoint, c: OutlinePoint) {
  const turn = cornerTurn(a, b, c);
  const scale = Math.max(
    Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1]), Math.abs(c[0]), Math.abs(c[1]),
  );
  const span = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) +
    Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1]);
  return Math.abs(turn) <= 4 * Number.EPSILON * scale * span ? 0 : turn;
}

/* 判断当前吸附点列中经过 a、b、c 的相邻边是否重叠 */
function polygonBacktracks(a: OutlinePoint, b: OutlinePoint, c: OutlinePoint) {
  return edgesBacktrack(a, b, c, polygonTurn(a, b, c));
}

/* points 是已逐边通过校验的开放点列，point 是当前吸附点。仅回到首点时检查闭合边 */
export function checkPolygonPoint(
  points: readonly OutlinePoint[],
  point: OutlinePoint,
): "append" | "close" | "too-few-points" | "duplicate" | "overlap" | "intersection" {
  const count = points.length;
  if (count === 0) return "append";

  const index = points.findIndex(
    /* 比较同一楼层的吸附坐标 vertex，闭合时不重复存储首点 */
    (vertex) => vertex[0] === point[0] && vertex[1] === point[1],
  );
  const closing = index === 0;
  if (closing && count < 3) return "too-few-points";
  if (index > 0) return "duplicate";

  const last = points[count - 1]!;
  if (count > 1 && polygonBacktracks(points[count - 2]!, last, point)) return "overlap";
  if (closing && polygonBacktracks(last, point, points[1]!)) return "overlap";

  /* 末边与新边共享起点，闭合时首边也相邻，其余边不能穿越或触碰 */
  for (let i = closing ? 1 : 0; i < count - 2; i++) {
    if (segmentsIntersect(points[i]!, points[i + 1]!, last, point, polygonTurn)) return "intersection";
  }

  /* 三个以上不同顶点构成的简单闭环必有面积，共线闭合已被折返检查拒绝 */
  return closing ? "close" : "append";
}
