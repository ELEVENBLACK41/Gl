/** 将真实拓扑组件与三维可见表面匹配，输出当前模式的命中索引 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import {
  type BufferGeometry,
  type Group,
  type Intersection,
  Mesh,
  Raycaster,
  type Scene,
  Vector3,
  Vector4,
} from 'three'
import { measureScreenSegment } from '../canvas/screen-segment'

type Point = readonly [number, number, number]
type Axis = 'x' | 'y' | 'z'

export interface MeshMoveDelta {
  local: Point
  distance: number
}

/* 局部旋转弧返回带圈数的累计弧度，不混入米制位移 */
export interface MeshRotationDelta {
  axis: Axis
  angle: number
}

type Measurement = MeshMoveDelta | MeshRotationDelta

export interface MeshMoveDrag {
  /* 缩放柄按下时的局部轴杆长度，供会话将累计距离换算为倍率 */
  scaleLength?: number
  /* 单轴按下时的世界参数，null 表示投影退化 */
  initialParameter?: number | null
  constraint: Axis | 'xy' | 'xz' | 'yz' | `rotate-${Axis}` | `scale-${Axis}`
  pointerId: number
  cancel: () => void
}

export interface MeshExtrusion {
  anchor: Point
  update: (distance: number | null) => void
  finish: (distance: number | null) => void
}

export interface MeshSelection {
  extrusion?: MeshExtrusion
  gizmo?: {
    anchor: Point
    /* 宿主指定仅允许平移时，轴杆和对应平面共同使用这组方向 */
    translationOnly?: Readonly<Record<Axis, boolean>>
    /* 已由领域证明不可操作的轴不创建显示几何或热区 */
    constraints?: {
      move: Readonly<Record<Axis, boolean>>
      planes: Readonly<Record<'xy' | 'xz' | 'yz', boolean>>
      rotate?: Readonly<Record<Axis, boolean>>
      scale?: Readonly<Record<Axis, boolean>>
    }
    active?: MeshMoveDrag['constraint']
    start: (drag: MeshMoveDrag, initial: Measurement | null | undefined, altKey: boolean) => boolean
    update: (drag: MeshMoveDrag, delta: Measurement | null, altKey: boolean) => void
    end: (drag: MeshMoveDrag, final: Measurement | null, altKey: boolean) => void
    colors: { x: string; y: string; z: string; hover: string; active: string }
  }
  mode: 'vertex' | 'edge' | 'face'
  topology: {
    vertices: readonly { id: string; position: Point }[]
    edges: readonly { id: string; vertexIds: readonly [string, string] }[]
    faces: readonly { id: string }[]
  }
  selected: string | null
  hovered: string | null
  colors: { base: string; hover: string; selected: string }
  hover: (id: string | null) => void
  select: (id: string | null) => void
}

export interface MeshProps {
  geometry: BufferGeometry
  origin: Vector3
  faceAt: (geometry: BufferGeometry, index: number | null | undefined) => string | undefined
  selection: MeshSelection
}

/* topology 是正式组件表，origin 是本体几何的局部显示补偿 */
export function buildMeshMarkers(topology: MeshSelection['topology'], origin: Vector3) {
  const vertices = topology.vertices.map(
    /* vertex 为节点局部点 */ (vertex) => new Vector3(...vertex.position).sub(origin),
  )
  const byId = new Map(
    topology.vertices.map(/* i 与顶点表一致 */ (vertex, i) => [vertex.id, vertices[i]!]),
  )
  const edges = topology.edges.map(
    /* 两个 ID 引用同一份局部位置 */ ({ vertexIds: [a, b] }) =>
      [byId.get(a)!, byId.get(b)!] as const,
  )
  const points = new Float32Array(
    vertices.flatMap(/* point 转为显示坐标 */ (point) => point.toArray()),
  )
  return { vertices, edges, points, segments: edges.flat() }
}

/* ray 和 hits 属于本次 R3F 查询，group 是标记根，scene 提供遮挡体，size 是像素范围，props、vertices 和 edges 来自同一构件 */
export function pickComponent(
  ray: Raycaster,
  hits: Intersection[],
  group: Group,
  scene: Scene,
  size: { width: number; height: number },
  props: MeshProps,
  vertices: Vector3[],
  edges: readonly (readonly [Vector3, Vector3])[],
) {
  const {
    geometry,
    faceAt,
    selection: { mode, topology },
  } = props
  const components =
    mode === 'vertex' ? topology.vertices : mode === 'edge' ? topology.edges : topology.faces
  const bodies: Mesh[] = []
  scene.traverseVisible(
    /* 正式构件以节点 ID 命名，辅助线、手柄和标签不参与遮挡 */
    (object) => {
      if (!(object instanceof Mesh) || !object.name) return
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      if (
        materials.some(
          /* material 排除场地边等透明拾取盒 */ (material) =>
            material.visible && (material.colorWrite || material.depthWrite),
        )
      )
        bodies.push(object)
    },
  )
  const camera = ray.camera
  /* source 的近远裁剪与屏幕实际显示一致 */
  function firstSurface(source: Raycaster) {
    return source.intersectObjects(bodies, false).find(
      /* point 是世界交点，投影后检查深度 */
      ({ point }) => Math.abs(point.clone().project(camera).z) <= 1,
    )
  }
  const front = firstSurface(ray)
  const own = front && (front.object as Mesh).geometry === geometry
  let index = -1
  let distance = Infinity
  let point: Vector3 | undefined
  if (mode === 'face') {
    if (!front || !own) return
    const id = faceAt(geometry, front.faceIndex)
    index = components.findIndex(
      /* component 以稳定面 ID 匹配 */ (component) => component.id === id,
    )
    point = front.point
    distance = front.distance
  } else {
    const pointer = ray.ray.at(1, new Vector3()).project(camera)
    const bounds = { left: 0, top: 0, width: size.width, height: size.height }
    const event = {
      clientX: ((pointer.x + 1) * size.width) / 2,
      clientY: ((1 - pointer.y) * size.height) / 2,
    }
    const probe = new Raycaster()
    const closest = new Vector3()
    const a = new Vector3(),
      b = new Vector3()
    const start = new Vector4(),
      end = new Vector4()
    /* value 为真实世界坐标，将结果写入 target 供屏幕距离与裁剪共用 */
    function clip(value: Vector3, target: Vector4) {
      return target
        .set(value.x, value.y, value.z, 1)
        .applyMatrix4(camera.matrixWorldInverse)
        .applyMatrix4(camera.projectionMatrix)
    }
    let best = mode === 'edge' ? 6 : 8
    for (let i = 0; i < components.length; i++) {
      const edge = mode === 'edge' ? edges[i] : undefined
      a.copy(edge ? edge[0] : vertices[i]!).applyMatrix4(group.matrixWorld)
      b.copy(edge ? edge[1] : vertices[i]!).applyMatrix4(group.matrixWorld)
      const { pixels, fraction } = measureScreenSegment(clip(a, start), clip(b, end), bounds, event)
      if (pixels > best) continue
      closest.lerpVectors(a, b, fraction)
      const depth = closest.distanceTo(ray.ray.origin)
      if (pixels === best && depth >= distance) continue
      if (front && !own && front.distance < depth) continue
      /* 沿候选自身的投影复查最近表面，避免从背面或凹口后面穿选 */
      probe.set(ray.ray.origin, closest.clone().sub(ray.ray.origin).normalize())
      const blocker = firstSurface(probe)
      if (blocker && blocker.distance < depth - 1e-6) continue
      best = pixels
      index = i
      point = closest.clone()
      distance = depth
    }
  }
  if (index < 0 || !point) return
  /* 同一表面上的组件优先于整件，前方其他构件已在上面排除 */
  hits.push({
    object: group,
    index,
    point,
    distance: Math.max(0, Math.min(distance, front?.distance ?? Infinity) - 1e-6),
  })
}
