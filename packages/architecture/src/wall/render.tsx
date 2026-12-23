/** 使用楼层平面几何绘制直墙和独立弧墙，按中心线方向绑定两侧与封边材质 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import { type BufferGeometry, Mesh, MeshStandardMaterial, Shape, Vector2 } from 'three'
import { buildWallCurveMesh, createWallCurveRaycast } from './curve-mesh.js'
import { getWallGeometry } from './geometry.js'
import type { WallFootprint } from './joins.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCurveFootprint, type WallCurveFootprint } from './wall-curve.js'

const slots = { cap: 0, a: 1, b: 2 } as const
const WallMaterials = createContext<MeshStandardMaterial[] | undefined>(undefined)

/* palette 由宿主读取根样式，children 中的正式墙共享当前视口的哑光材质 */
export function WallMaterialProvider({
  palette,
  children,
}: {
  palette?: { wallFaceColor: string; wallCapColor: string }
  children: ReactNode
}) {
  const materials = useMemo(
    /* 两个独立侧面槽默认引用同一份暖白材质，封边单独受光 */
    () => {
      if (!palette) return undefined
      const cap = new MeshStandardMaterial({ color: palette.wallCapColor, roughness: 0.9 })
      const face = new MeshStandardMaterial({ color: palette.wallFaceColor, roughness: 0.9 })
      return [cap, face, face]
    },
    [palette],
  )
  useEffect(
    /* 仅在调色板更换或视口卸载时释放，移除单墙不影响其他墙 */
    () => () => {
      for (const material of new Set(materials)) material.dispose()
    },
    [materials],
  )
  return (
    /* 将墙面材质传入三维画布内的墙渲染器 */
    <WallMaterials.Provider value={materials}>{children}</WallMaterials.Provider>
  )
}

/* 用拉伸局部平面两端 (ax, ay)、(bx, by) 标识同一条无向边 */
function edgeKey(ax: number, ay: number, bx: number, by: number) {
  return ax < bx || (ax === bx && ay < by) ? `${ax},${ay}:${bx},${by}` : `${bx},${by}:${ax},${ay}`
}

/* 按 buffer 分组，wall 提供墙心和楼层 A 面法向，footprint 标记纵向边 */
export function groupWallFaces(
  buffer: BufferGeometry,
  wall?: { center: FloorPlanPoint; normal: FloorPlanPoint },
  footprint?: WallFootprint,
) {
  const normals = buffer.getAttribute('normal')
  const positions = buffer.getAttribute('position')
  const index = buffer.getIndex()
  const count = index?.count ?? normals.count
  const normal = wall?.normal
  const sides = new Set<string>()
  if (wall && footprint?.sideEdges) {
    const [x, z] = wall.center
    for (const i of footprint.sideEdges) {
      const a = footprint.outer[i]!
      const b = footprint.outer[i + 1]!
      /* 与 Three 的 Float32 顶点精度一致，不依赖合并重复点后的三角形顺序 */
      sides.add(
        edgeKey(
          Math.fround(a[0] - x),
          Math.fround(z - a[1]),
          Math.fround(b[0] - x),
          Math.fround(z - b[1]),
        ),
      )
    }
  }
  /* start 是三角形首个索引，侧壁的三个顶点投影到平面后只有两个不同端点 */
  function isSide(start: number) {
    const a = index ? index.getX(start) : start
    const x = positions.getX(a)
    const y = positions.getY(a)
    let b = index ? index.getX(start + 1) : start + 1
    if (positions.getX(b) === x && positions.getY(b) === y)
      b = index ? index.getX(start + 2) : start + 2
    return sides.has(edgeKey(x, y, positions.getX(b), positions.getY(b)))
  }
  buffer.clearGroups()
  for (let start = 0; start < count; start += 3) {
    const vertex = index ? index.getX(start) : start
    /* 拉伸平面使用 X、负 Z 坐标，平端盒体以局部 +Z 为 A 面 */
    const facing = normal
      ? normals.getX(vertex) * normal[0] - normals.getY(vertex) * normal[1]
      : normals.getZ(vertex)
    const side = footprint?.sideEdges
      ? normals.getZ(vertex) === 0 && isSide(start)
      : Math.abs(facing) >= 1 - 1e-6
    const slot = !side ? slots.cap : facing > 0 ? slots.a : slots.b
    const previous = buffer.groups.at(-1)
    if (previous?.materialIndex === slot) previous.count += 3
    else buffer.addGroup(start, 3, slot)
  }
}

/* 让预览墙体退出射线拾取 */
function skipRaycast() {}

/** node 提供身份与尺寸，footprint 提供接角轮廓或显式弧带，preview 表示工具预览 */
export function WallRenderer({
  node,
  footprint,
  preview = false,
}: {
  node: Readonly<BaseNode>
  footprint?: WallFootprint | WallCurveFootprint
  preview?: boolean
}) {
  const wall = WallNodeSchema.parse(node)
  const materials = useContext(WallMaterials)
  const plan = useMemo(
    /** 正式墙优先复用楼层轮廓，单独渲染候选时从节点派生弧带 */
    () => footprint ?? getWallCurveFootprint(node as WallNode),
    [node, footprint],
  )
  const geometry = plan && 'curve' in plan ? plan.curve.chord : getWallGeometry(wall)
  const centerX = geometry?.center[0]
  const centerZ = geometry?.center[1]
  const extrusion = useMemo(
    /* 以墙中心为局部原点保留远坐标精度，将 XZ 映射到形状的 X、负 Y */
    () => {
      if (!plan || centerX === undefined || centerZ === undefined) return null
      if ('curve' in plan) {
        if (!plan.curve.arc) return null
        return {
          mesh: buildWallCurveMesh(plan, wall.height, slots),
          raycast: createWallCurveRaycast(plan, wall.height),
        }
      }
      const shape = new Shape(
        plan.outer.map(
          /* x、z 是平面图也使用的接角顶点 */
          ([x, z]) => new Vector2(x - centerX, centerZ - z),
        ),
      )
      return { shape, options: { depth: wall.height, bevelEnabled: false } }
    },
    [plan, wall.height, centerX, centerZ],
  )
  const curveMesh = extrusion?.mesh
  useEffect(
    /** 手动创建的弧墙几何随轮廓替换或卸载释放，材质仍由视口共享 */
    () => () => curveMesh?.dispose(),
    [curveMesh],
  )
  if (!geometry || plan === null) return null

  const { id, height, thickness } = wall
  const { center, length, rotation } = geometry

  return (
    /* 长轴沿局部 X，绕 Y 负向旋转使其对齐 XZ 中心线 */
    <mesh
      name={id}
      material={preview ? undefined : materials}
      position={[center[0], extrusion ? 0 : height / 2, center[1]]}
      rotation={curveMesh ? [0, 0, 0] : extrusion ? [-Math.PI / 2, 0, 0] : [0, rotation, 0]}
      castShadow={!preview}
      receiveShadow={!preview}
      raycast={preview ? skipRaycast : (extrusion?.raycast ?? Mesh.prototype.raycast)}
    >
      {/* 弧墙沿楼层 XZ 成网，接角墙拉伸共享轮廓，平端墙沿用局部长方体 */}
      {extrusion?.mesh ? (
        <primitive object={extrusion.mesh} attach="geometry" />
      ) : extrusion ? (
        <extrudeGeometry
          key={rotation}
          args={[extrusion.shape, extrusion.options]}
          onUpdate={
            /* buffer 随接角重建，方向沿用当前墙的存储端点 */ (buffer) =>
              groupWallFaces(buffer, geometry, footprint)
          }
        />
      ) : (
        <boxGeometry args={[length, height, thickness]} onUpdate={groupWallFaces} />
      )}
      {/* 独立预览和未提供主题的查看器使用各自的材质 */}
      {(preview || !materials) && (
        <meshStandardMaterial
          transparent={preview}
          opacity={preview ? 0.45 : 1}
          depthWrite={!preview}
        />
      )}
    </mesh>
  )
}
