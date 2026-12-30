/** 沿一次墙体手势的实际路径检查候选，保留首个受阻位置之前的整组几何 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import {
  CONTACT_TOLERANCE,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getFloorPlacementObstacles,
  type NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { getWallGeometry } from './geometry.js'
import type { WallNode } from './schema.js'
import { getWallCurveFootprint, getWallCurveFrame } from './wall-curve.js'

type Input = number | FloorPlanPoint
export type WallDragBlock =
  | { status: 'invalid'; reason: string }
  | { status: 'conflict'; nodeId: string; wallId?: string; reason?: string; approximate?: boolean }
type Check = WallDragBlock | { status: 'clear' } | { status: 'unchanged' }
type Hit = { fraction: number; blocked: WallDragBlock }

/**
 * wall 是沿直线路径移动的墙，snapshot 和 registry 提供同层障碍。fixed 为直墙拖端时的固定点，平移时省略
 * 在区间中点的局部坐标系包住两端轴线和旋转端盖，只对可能接触的区间从近到远细分
 */
export function createStraightSweep(
  wall: WallNode,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  fixed?: FloorPlanPoint,
) {
  const geometry = getWallGeometry(wall)!
  const band = getWallCurveFootprint(wall)
  const center = band?.curve.midpoint ?? geometry.center
  const initial = band ? getAxisAlignedBounds({ footprint: band, minY: 0, maxY: wall.height })
    : getAxisAlignedBounds({ position: [center[0], 0, center[1]], rotation: geometry.rotation,
        size: [geometry.length, wall.height, wall.thickness] })
  let obstacles: ReturnType<typeof getFloorPlacementObstacles> | undefined
  /** from、to 是墙心或活动端，hosts 只包含本次显式接入且通过接角校验的目标墙 */
  return function sweep(from: FloorPlanPoint, to: FloorPlanPoint, hosts?: ReadonlySet<string>) {
    obstacles ??= getFloorPlacementObstacles(snapshot, registry, wall.parentId, new Set([wall.id]))
    const dx = to[0] - from[0]
    const dz = to[1] - from[1]
    const distance = Math.hypot(dx, dz)
    if (!distance) return
    /* 允许从旧文件中的初始重叠退出，最终位置仍走完整校验。离开后再靠近同一障碍必须拦截 */
    const origin = fixed ? (fixed === wall.start ? wall.end : wall.start) : center
    const leaving = from[0] === origin[0] && from[1] === origin[1]
    const { normal, halfThickness } = geometry
    let visits = 0
    /** x、z 为当前弧中点，half 为半个时间区间。弧带向两侧加宽，两个径向端盖单独包住切向平移 */
    function arcBounds(x: number, z: number, half: number) {
      const pad = distance * half
      const thickness = wall.thickness + 2 * pad
      /** point 按同一墙心偏移量平移 */
      function shift(point: FloorPlanPoint): FloorPlanPoint {
        return [point[0] + (x - center[0]), point[1] + (z - center[1])]
      }
      const expanded = getWallCurveFootprint({ start: shift(wall.start), end: shift(wall.end),
        thickness, curveOffset: wall.curveOffset })
      if (!expanded) {
        /* 较大位移可能令扩大后的内径非正，先用原弧的包围盒缩小候选再细分 */
        const [a, b] = initial.x
        const [c, d] = initial.z
        return [getAxisAlignedBounds({
          position: [(a + b) / 2 + x - center[0], 0, (c + d) / 2 + z - center[1]],
          size: [b - a + 2 * pad, wall.height, d - c + 2 * pad], rotation: 0,
        })]
      }
      const ranges = [getAxisAlignedBounds({ footprint: expanded, minY: 0, maxY: wall.height })]
      for (const t of [0, 1]) {
        const { point, tangent } = getWallCurveFrame(expanded.curve, t)!
        ranges.push(getAxisAlignedBounds({
          position: [point[0], 0, point[1]], rotation: -Math.atan2(tangent[1], tangent[0]),
          size: [2 * pad, wall.height, thickness],
        }))
      }
      return ranges
    }
    /** low 和 high 是本次位移比例，nearby 从父区间继承，避免每轮重复扫描整层 */
    function first(
      low: number,
      high: number,
      nearby: NonNullable<typeof obstacles>,
    ): Hit | undefined {
      const mid = (low + high) / 2
      if (++visits > 256 || mid === low || mid === high)
        return {
          fraction: low,
          blocked: { status: 'invalid', reason: '接触范围过小，请缩短移动距离' },
        }
      const half = (high - low) / 2
      const x = from[0] + dx * mid
      const z = from[1] + dz * mid
      const length = fixed ? Math.hypot(x - fixed[0], z - fixed[1]) : geometry.length
      if (fixed && length <= distance * half) {
        /* 活动端可能越过固定点，不能把零长墙的另一侧当成同一条合法路径 */
        if (distance * half <= CONTACT_TOLERANCE)
          return { fraction: low, blocked: { status: 'invalid', reason: '活动端不能穿过固定端' } }
        return first(low, mid, nearby) ?? first(mid, high, nearby)
      }
      const tx = fixed ? (x - fixed[0]) / length : normal[1]
      const tz = fixed ? (z - fixed[1]) / length : -normal[0]
      const along = Math.abs(dx * tx + dz * tz) * half
      const across = Math.abs(dz * tx - dx * tz) * half
      /* 端盖沿局部轴的最大投影为半厚乘偏转角正弦，最短轴向投影给出保守上界 */
      const cap = fixed ? halfThickness * Math.min(1, across / (length - along)) : 0
      const extent = fixed ? length + along : length
      const bounds = getAxisAlignedBounds({
        position: [
          fixed ? fixed[0] + (tx * extent) / 2 : x,
          0,
          fixed ? fixed[1] + (tz * extent) / 2 : z,
        ],
        size: [extent + 2 * (fixed ? cap : along), wall.height, wall.thickness + 2 * across],
        rotation: -Math.atan2(tz, tx),
      })
      let ranges: ReturnType<typeof arcBounds> | undefined
      const hits = nearby.filter(/** item 为上一层筛出的障碍 */ (item) => {
        if (!band) return overlapsFloorVolumes(bounds, item.bounds)
        if (item.bounds.volume) {
          /* 长方体相对原弧反向运动，按自身两轴包围路径，切向擦边时不扩大径向宽度 */
          const { volume, cos, sin } = item.bounds
          const [u, y, v] = volume.position
          const [width, height, depth] = volume.size
          return overlapsFloorVolumes(initial, getAxisAlignedBounds({
            position: [u + (center[0] - x), y, v + (center[1] - z)],
            size: [width + 2 * half * Math.abs(dx * cos - dz * sin), height,
              depth + 2 * half * Math.abs(dx * sin + dz * cos)],
            rotation: volume.rotation,
          }))
        }
        ranges ??= arcBounds(x, z, half)
        return ranges.some(/** range 包含区间内的实际墙带 */ (range) => overlapsFloorVolumes(range, item.bounds))
      })
      if (!hits.length) return
      if (distance * half <= CONTACT_TOLERANCE) {
        const { nodeId, approximate } = hits[0]!
        return { fraction: low, blocked: { status: 'conflict', nodeId, approximate } }
      }
      return first(low, mid, hits) ?? first(mid, high, hits)
    }
    const active = hosts || leaving ? obstacles.filter(/** 原始重叠与主动接入的目标墙不能遮挡其他障碍 */ (item) =>
      !hosts?.has(item.nodeId) && !(leaving && overlapsFloorVolumes(initial, item.bounds))) : obstacles
    return first(0, 1, active)
  }
}

/** value 是沿法向的米制距离或楼层坐标，统一取二维分量以便沿当前指针路径插值 */
function coordinates(value: Input): FloorPlanPoint {
  return typeof value === 'number' ? [value, 0] : value
}

/**
 * origin 为按下时的位置，thickness 限制相邻探测间距，validate 只校验候选，不生成正式 ID
 * alignment 仅供可补删短墙的推移使用。sweep 为可直接求出整段运动包围范围的动作提供首个接触位置
 */
export function createWallDragLimit<T extends Input, R extends Check>(
  origin: NoInfer<T>,
  thickness: number,
  validate: (value: T) => R,
  alignment?: number,
  sweep?: ReturnType<typeof createStraightSweep>,
) {
  let safe = origin
  let preview: R | undefined
  let stop: { dx: number; dz: number; blocked: WallDragBlock } | undefined
  const [x0, z0] = coordinates(origin)
  const step = thickness / 2

  /** target 已完成吸附，final 复用最终对齐或接墙判定，hosts 只用于主动接墙，途中不再吸附 */
  return function constrain(
    target: T,
    final?: R,
    hosts?: ReadonlySet<string>,
  ): { value: T; result: R; blocked?: WallDragBlock } {
    const [x, z] = coordinates(target)
    const [sx, sz] = coordinates(safe)
    const dx = x - sx
    const dz = z - sz
    const length = Math.hypot(dx, dz)
    if (x === x0 && z === z0 && (typeof target === 'number' || !length)) {
      safe = origin
      stop = undefined
      preview = final ?? validate(origin)
      return { value: safe, result: preview }
    }
    if (!Number.isFinite(length))
      return {
        value: safe,
        result: preview ?? validate(safe),
        blocked: { status: 'invalid', reason: '墙体落点无效' },
      }
    /* 同向越界或在同一位置松手时直接复用，反向和转向仍能离开接触面 */
    if (
      stop &&
      alignment === undefined &&
      !final &&
      stop.dx * dx + stop.dz * dz > 0 &&
      Math.abs(stop.dx * dz - stop.dz * dx) <= 1e-12 * length
    )
      return { value: safe, result: preview!, blocked: stop.blocked }
    stop = undefined
    if (length === 0 && preview && !final) return { value: safe, result: preview }
    /** t 从上一可行点走向目标，终点复用输入，避免端点身份因浮点插值改变 */
    function at(t: number) {
      if (t === 1) return target
      return (typeof origin === 'number' ? sx + dx * t : [sx + dx * t, sz + dz * t]) as T
    }
    const hit = sweep?.([sx, sz], [x, z], hosts)
    /* 接墙仅在确认后产生新拓扑，离开吸附点时从最后一个未接墙位置继续探测 */
    if (hosts && final?.status === 'clear' && !hit) return { value: target, result: final }
    const steps = sweep ? 1 : Math.max(1, Math.ceil(length / step))
    let low = 0
    /* 极端坐标或微小墙厚不能产生无限工作量，也不能放大步长直接放行 */
    if (steps > 2048)
      return {
        value: safe,
        result: preview ?? validate(safe),
        blocked: { status: 'invalid', reason: '单次移动过远，请缩短移动距离' },
      }
    for (let i = 1; i <= steps; i++) {
      let high = hit?.fraction ?? i / steps
      const value = at(high)
      const trial = high === 1 && final ? final : validate(value)
      if (trial.status === 'clear' || trial.status === 'unchanged') {
        low = high
        safe = value
        preview = trial
        continue
      }
      /* 齐平时补墙长度为零，刚离开时尚不足以接角。只跳过过渡区的几何退化，碰撞和最终落点必须复核 */
      if (
        alignment !== undefined &&
        trial.status === 'invalid' &&
        i < steps &&
        'transition' in trial &&
        trial.transition
      )
        continue
      for (let j = 0; j < 32 && (high - low) * length > CONTACT_TOLERANCE; j++) {
        const mid = (low + high) / 2
        const candidate = at(mid)
        const tested = validate(candidate)
        if (tested.status === 'clear' || tested.status === 'unchanged') {
          low = mid
          safe = candidate
          preview = tested
        } else high = mid
      }
      preview ??= validate(safe)
      const blocked = hit?.blocked ?? trial
      if (length) stop = { dx: dx / length, dz: dz / length, blocked }
      return { value: safe, result: preview, blocked }
    }
    if (hit) stop = { dx: dx / length, dz: dz / length, blocked: hit.blocked }
    return { value: safe, result: preview!, blocked: hit?.blocked }
  }
}
