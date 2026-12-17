/** 回归透视下的像素距离、表面遮挡及大偏移几何精度 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import {
  BoxGeometry,
  Group,
  type Intersection,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from 'three'
import { expect, test } from 'vitest'
import { gizmoLength, meshMoveConstraints, updateGizmoTransform } from '../src/renderers/mesh-gizmo'
import { buildMeshMarkers, type MeshProps, pickComponent } from '../src/renderers/mesh-picking'
import { buildConvexFeedback } from '../src/renderers/placement-volume-feedback'

/* 棱台全宽超过单精度范围，但居中后每条真实棱线都可表示 */
test('凸体反馈保留十二条有限棱线，不从首角累计整个宽度', () => {
  const r = 2e38
  const outer = [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
  ] as const
  /* 大标高会让双精度中点舍入到一端，线框仍须检查另一端的 Y 偏移 */
  for (const floor of [0, 2 ** 181]) {
    const { edges } = buildConvexFeedback({
      levelId: 'level',
      footprint: { outer },
      convex: {
        vertices: [
          ...outer.map(/* 底面四角 */ ([x, z]) => [x, floor, z] as const),
          ...outer.map(/* 顶面缩小一半 */ ([x, z]) => [x / 2, floor + 4e38, z / 2] as const),
        ],
        faces: [
          [0, 1, 2, 3],
          [4, 7, 6, 5],
          [0, 4, 5, 1],
          [1, 5, 6, 2],
          [2, 6, 7, 3],
          [3, 7, 4, 0],
        ],
      },
    })
    expect(edges).toHaveLength(12 * 2 * 3)
    expect(edges.every(Number.isFinite)).toBe(true)
  }
})

/* 边和面仍能尝试变换，最终由实体与碰撞校验判定 */
test('边和面保留完整的十二种手柄标识', () => {
  const ids = (['x', 'y', 'z'] as const).flatMap(
    /* axis 与对应法向平面共用颜色 */ (axis) => Object.values(meshMoveConstraints(axis)),
  )
  expect(ids).toEqual([
    'x',
    'yz',
    'rotate-x',
    'scale-x',
    'y',
    'xz',
    'rotate-y',
    'scale-y',
    'z',
    'xy',
    'rotate-z',
    'scale-z',
  ])
})

/* 单点只允许平移，平面柄要求两个切向分量均可用，与法向是否可用无关 */
test('单点按共面方向生成轴和平面，不生成旋转弧或缩放球', () => {
  /* axes 由宿主从当前选择的领域结果传入 */
  function available(axes: { x: boolean; y: boolean; z: boolean }) {
    return (['x', 'y', 'z'] as const).flatMap(
      /* 每个颜色组分别提供轴与垂直于该轴的平面 */
      (axis) => Object.values(meshMoveConstraints(axis, axes)).filter(Boolean),
    )
  }
  expect(available({ x: false, y: false, z: false })).toEqual([])
  expect(available({ x: false, y: true, z: false })).toEqual(['y'])
  expect(available({ x: true, y: false, z: true })).toEqual(['x', 'xz', 'z'])
  expect(available({ x: true, y: true, z: true })).toEqual(['x', 'yz', 'y', 'xz', 'z', 'xy'])
})

/* 楼层与节点只叠加一次，手柄与构件共享世界尺度 */
test('顶面手柄继承标高和旋转，近远及分屏缩放保持手柄与构件比例', () => {
  const level = new Group()
  level.position.y = 4
  const node = new Group()
  node.position.y = 0.5
  node.rotation.y = Math.PI / 2
  level.add(node)
  const pivot = new Group()
  pivot.position.y = 2
  node.add(pivot)
  const gizmo = new Group()
  const camera = new PerspectiveCamera()
  for (const [distance, height, zoom] of [
    [10, 720, 1],
    [100, 450, 2],
  ] as const) {
    camera.position.set(0, 6.5, distance)
    camera.zoom = zoom
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    updateGizmoTransform(pivot, gizmo)
    expect(gizmo.visible).toBe(true)
    expect(gizmo.position.toArray()).toEqual([0, 6.5, 0])
    expect(new Vector3(1, 0, 0).applyQuaternion(gizmo.quaternion).z).toBeCloseTo(-1)
    const tip = gizmo.localToWorld(new Vector3(0, gizmoLength, 0)).project(camera)
    const meter = new Vector3(0, 7.5, 0).project(camera)
    expect((tip.y * height) / 2).toBeCloseTo((meter.y * height * 0.35) / 2)
  }
})

/* a 和 b 指定一条真实边，scene 可附加前景或背景 */
function pick(a: [number, number, number], b: [number, number, number], scene = new Scene()) {
  const camera = new PerspectiveCamera(90, 1, 0.1, 1000)
  const ray = new Raycaster()
  ray.setFromCamera(new Vector2(), camera)
  const topology = {
    vertices: [
      { id: 'a', position: a },
      { id: 'b', position: b },
    ],
    edges: [{ id: 'ab', vertexIds: ['a', 'b'] as const }],
    faces: [],
  }
  const origin = new Vector3()
  const props: MeshProps = {
    geometry: new BoxGeometry(),
    origin,
    /* 边测试不依赖三角面 */ faceAt: () => undefined,
    selection: {
      mode: 'edge',
      topology,
      selected: null,
      hovered: null,
      colors: { base: '', hover: '', selected: '' },
      /* 纯拾取测试不更新 UI */ hover() {},
      /* 纯拾取测试不提交选择 */ select() {},
    },
  }
  const markers = buildMeshMarkers(topology, origin)
  const hits: Intersection[] = []
  pickComponent(
    ray,
    hits,
    new Group(),
    scene,
    { width: 1000, height: 1000 },
    props,
    markers.vertices,
    markers.edges,
  )
  return hits[0]
}

/* 相机焦距 500px，远端投影距指针 5px，近端距 500px */
test('按屏幕最近点命中透视边', () => {
  expect(pick([1, 0, -100], [0.2, 0, -0.2])?.point.z).toBeCloseTo(-100)
})

/* 遮挡物、背景和无法写入颜色的透明命中盒应区分处理 */
test('背景不能阻断前方边，真正的前景才遮挡', () => {
  const scene = new Scene()
  const obstacle = new Mesh(new BoxGeometry(2, 2, 0.01), new MeshBasicMaterial())
  obstacle.name = 'wall'
  scene.add(obstacle)
  /* z 指定墙面深度 */
  function at(z: number) {
    obstacle.position.z = z
    scene.updateMatrixWorld()
    return pick([-1, 0, -3], [1, 0, -3], scene)
  }
  expect(at(-6)).toBeDefined()
  expect(at(-2)).toBeUndefined()
  expect(at(-0.05)).toBeDefined()
  obstacle.material.colorWrite = false
  obstacle.material.depthWrite = false
  expect(at(-2)).toBeDefined()
})

/* 大偏移下以正式本体的显示原点居中后再写入 Float32 */
test('远离局部零点的角点仍保持一米间距', () => {
  const { points } = buildMeshMarkers(
    {
      vertices: [
        { id: 'a', position: [1e8, 0, 0] },
        { id: 'b', position: [1e8 + 1, 0, 0] },
      ],
      edges: [],
      faces: [],
    },
    new Vector3(1e8 + 0.5, 0, 0),
  )
  expect(points[3]! - points[0]!).toBe(1)
})

/* 透视投影的线段中心并非世界坐标中点，遮挡射线需要还原正确的深度 */
test('以透视校正后的三维交点复核可见性', () => {
  const hit = pick([-1, 0, -2], [1, 0, -10])
  expect(hit?.point.x).toBeCloseTo(0, 10)
  expect(hit?.point.z).toBeCloseTo(-6, 10)
  expect(pick([-1, 0, -0.05], [1, 0, -0.05])).toBeUndefined()
})

/* 两个凸片共享内侧竖面，反馈只描绘原始外壳的十二条棱线 */
test('复合占用反馈不绘制内部接缝', () => {
  /* left、right 是长方体的左右端，面环按共边反向排列 */
  function box(left: number, right: number) {
    return {
      vertices: [
        [left, 0, 0],
        [right, 0, 0],
        [right, 0, 1],
        [left, 0, 1],
        [left, 1, 0],
        [right, 1, 0],
        [right, 1, 1],
        [left, 1, 1],
      ],
      faces: [
        [0, 1, 2, 3],
        [4, 7, 6, 5],
        [0, 4, 5, 1],
        [1, 5, 6, 2],
        [2, 6, 7, 3],
        [3, 7, 4, 0],
      ],
    } as const
  }
  const { edges } = buildConvexFeedback({
    levelId: 'level',
    footprint: {
      outer: [
        [0, 0],
        [2, 0],
        [2, 1],
        [0, 1],
      ],
    },
    parts: [box(0, 1), box(1, 2)],
    boundary: box(0, 2),
  })
  expect(edges).toHaveLength(72)
})

/* 平面约束由领域给出，不能因单轴不可用同时移除合法的斜向操作 */
test('边面各操作只生成可用的手柄与命中标识', () => {
  const constraints = {
    move: { x: false, y: false, z: true },
    planes: { xy: true, xz: false, yz: false },
    rotate: { x: true, y: false, z: false },
    scale: { x: true, y: false, z: true },
  }
  expect(meshMoveConstraints('x', undefined, constraints)).toEqual({
    move: undefined,
    plane: undefined,
    rotate: 'rotate-x',
    scale: 'scale-x',
  })
  expect(meshMoveConstraints('y', undefined, constraints)).toEqual({
    move: undefined,
    plane: undefined,
    rotate: undefined,
    scale: undefined,
  })
  expect(meshMoveConstraints('z', undefined, constraints)).toEqual({
    move: 'z',
    plane: 'xy',
    rotate: undefined,
    scale: 'scale-z',
  })
})
