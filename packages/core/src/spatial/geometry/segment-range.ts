/** 按平面线段在主轴上的投影区间筛选候选，精确相交由调用方判定 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

interface Segment {
  readonly start: readonly [number, number]
  readonly end: readonly [number, number]
}

/** segments 为本次计算中位置不变的线段，按投影总长与跨度之比选择覆盖较稀疏的轴 */
export function createSegmentRangeQuery<T extends Segment>(segments: readonly T[]) {
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  let widthX = 0
  let widthZ = 0
  for (const { start, end } of segments) {
    minX = Math.min(minX, start[0], end[0])
    maxX = Math.max(maxX, start[0], end[0])
    minZ = Math.min(minZ, start[1], end[1])
    maxZ = Math.max(maxZ, start[1], end[1])
    widthX += Math.abs(end[0] - start[0])
    widthZ += Math.abs(end[1] - start[1])
  }
  const coverageX = maxX > minX ? widthX / (maxX - minX) : Infinity
  const coverageZ = maxZ > minZ ? widthZ / (maxZ - minZ) : Infinity
  const axis = coverageX <= coverageZ ? 0 : 1
  const ranges = segments.map(/** segment 保留原对象和方向，只对区间排序 */ (segment) => ({
    segment,
    min: Math.min(segment.start[axis], segment.end[axis]),
    max: Math.max(segment.start[axis], segment.end[axis]),
    subtreeMax: -Infinity,
  }))
  ranges.sort(/** a、b 按投影起点升序排列 */ (a, b) => a.min - b.min)

  /** 在有序数组的 [low, high) 中点记录整组最远端，跨越全轴的长边只影响所在分支 */
  function build(low: number, high: number): number {
    if (low >= high) return -Infinity
    const mid = Math.floor((low + high) / 2)
    const range = ranges[mid]!
    range.subtreeMax = Math.max(range.max, build(low, mid), build(mid + 1, high))
    return range.subtreeMax
  }
  build(0, ranges.length)

  /** target 为查询段，tolerance 是同坐标系下允许的间距。结果包含自身，不保证原顺序 */
  return function query(target: Segment, tolerance = 0) {
    const min = Math.min(target.start[axis], target.end[axis])
    const max = Math.max(target.start[axis], target.end[axis])
    const candidates: T[] = []

    /** [low, high) 的起点下界和终点上界均包含边界接触 */
    function visit(low: number, high: number) {
      if (low >= high || ranges[low]!.min - tolerance > max) return
      const mid = Math.floor((low + high) / 2)
      const range = ranges[mid]!
      if (range.subtreeMax + tolerance < min) return
      visit(low, mid)
      if (range.min - tolerance > max) return
      if (range.max + tolerance >= min) candidates.push(range.segment)
      visit(mid + 1, high)
    }
    visit(0, ranges.length)
    return candidates
  }
}
