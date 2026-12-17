/** 按实际楼层占用体绘制摆放反馈，保留异形构件的凹角和孔洞 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import { type FloorPlacementVolume, type FloorPlanRing, getAxisAlignedBounds } from '@gl/core'
import { useMemo } from 'react'
import { BoxGeometry, Color, Path, Shape, Vector2 } from 'three'

/* 单位立方体只用来生成描边顶点，绘制时按占用体尺寸缩放 */
const unitBoxGeometry = new BoxGeometry()

const footprintVertexShader = /* glsl */ `
  varying vec2 footprintUv;

  void main() {
    footprintUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const footprintFragmentShader = /* glsl */ `
  uniform vec3 feedbackColor;
  varying vec2 footprintUv;

  void main() {
    float radius = distance(footprintUv, vec2(0.5));
    float opacity = 0.65 * smoothstep(0.03, 0.58, radius);
    gl_FragColor = vec4(feedbackColor, opacity);
    #include <colorspace_fragment>
  }
`

/* 反馈轮廓和底面不参与指针射线拾取 */
function skipPlacementRaycast() {}

/* volume 使用楼层局部原始面环，剖分接缝不参与反馈，沿面环生成一次真实棱线，供摆放反馈复用 */
export function buildConvexFeedback(
  volume: Extract<FloorPlacementVolume, { convex: unknown } | { boundary: unknown }>,
) {
  const { vertices, faces } = 'boundary' in volume ? volume.boundary : volume.convex
  const bounds = getAxisAlignedBounds(volume)
  /* range 是楼层内的轴向区间，先折半避免同号大坐标求和溢出 */
  function middle(range: readonly [number, number]) {
    return range[0] / 2 + range[1] / 2
  }
  const origin = [middle(bounds.x), middle(bounds.y), middle(bounds.z)] as const
  /* 大坐标中点可能舍入到一端，取三轴两侧最远距离，超出单精度时由组缩放还原尺寸 */
  const extent = Math.max(
    origin[0] - bounds.x[0],
    bounds.x[1] - origin[0],
    origin[1] - bounds.y[0],
    bounds.y[1] - origin[1],
    origin[2] - bounds.z[0],
    bounds.z[1] - origin[2],
  )
  const scale = Number.isFinite(Math.fround(extent)) ? 1 : extent / 2 ** 127
  const lines: number[] = []
  /* 以包围盒中心为原点，转入下方组的局部坐标，共边只取下标递增的一次 */
  for (const face of faces) {
    for (const [i, a] of face.entries()) {
      const b = face[(i + 1) % face.length]!
      if (a >= b) continue
      for (const index of [a, b]) {
        const [x, y, z] = vertices[index]!
        lines.push((x - origin[0]) / scale, (origin[2] - z) / scale, (y - origin[1]) / scale)
      }
    }
  }
  return { shape: null, edges: new Float32Array(lines), origin, scale }
}

/* volume 为已吸附的楼层轮廓，color 为有效性反馈色，底面和棱线共用同一组点 */
function PolygonVolumeFeedback({
  volume,
  color,
}: {
  volume: Extract<FloorPlacementVolume, { footprint: unknown }>
  color: string
}) {
  const { shape, edges, origin, scale } = useMemo(
    /* 凸体按包围盒居中，竖直拉伸体沿用外环首点 */
    () => {
      if ('convex' in volume || 'boundary' in volume) return buildConvexFeedback(volume)
      const { outer, holes = [] } = volume.footprint
      const [x, z] = outer[0]!
      const height = volume.maxY - volume.minY
      const lines: number[] = []
      /* 将 ring 映射到形状的 XY 平面，同时记录底边、顶边与竖边 */
      function buildRing(ring: FloorPlanRing) {
        return ring.map(
          /* px、pz 为当前点，index 用于查找闭合环的下一点 */
          ([px, pz], index) => {
            const [nx, nz] = ring[(index + 1) % ring.length]!
            const u = px - x
            const v = z - pz
            lines.push(u, v, 0, nx - x, z - nz, 0)
            lines.push(u, v, height, nx - x, z - nz, height)
            lines.push(u, v, 0, u, v, height)
            return new Vector2(u, v)
          },
        )
      }
      const shape = new Shape(buildRing(outer))
      for (const hole of holes) shape.holes.push(new Path(buildRing(hole)))
      return {
        shape,
        edges: new Float32Array(lines),
        origin: [x, volume.minY, z] as const,
        scale: 1,
      }
    },
    [volume],
  )
  return (
    <group position={origin} scale={scale} rotation={[-Math.PI / 2, 0, 0]}>
      {/* 只有竖直拉伸体能直接用俯视轮廓绘制底面 */}
      {shape && (
        <mesh renderOrder={1} raycast={skipPlacementRaycast}>
          <shapeGeometry args={[shape]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.25}
            depthTest={false}
            depthWrite={false}
          />
        </mesh>
      )}
      {/* 外环与孔洞棱线，省略三角剖分产生的内部边 */}
      <lineSegments renderOrder={2} raycast={skipPlacementRaycast}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[edges, 3]} />
        </bufferGeometry>
        <lineBasicMaterial
          color={color}
          transparent
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>
    </group>
  )
}

/* 在楼层局部坐标绘制 volume 的棱线和渐变底面，color 由调用方提供 */
export function PlacementVolumeFeedback({
  volume,
  color,
}: {
  volume: FloorPlacementVolume
  color: string
}) {
  const uniforms = useMemo(
    /* 将主题 color 转为底面着色器使用的线性色彩 */
    () => ({ feedbackColor: { value: new Color(color) } }),
    [color],
  )
  if ('footprint' in volume) {
    /* 异形构件直接显示最终占用轮廓 */
    return <PolygonVolumeFeedback volume={volume} color={color} />
  }
  const {
    position,
    rotation,
    size: [width, height, depth],
  } = volume

  return (
    <group position={position} rotation={[0, rotation, 0]}>
      {/* 从中心向外渐浓的半透明底面，叠在构件预览之后 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} raycast={skipPlacementRaycast}>
        <planeGeometry args={[width, depth]} />
        <shaderMaterial
          uniforms={uniforms}
          vertexShader={footprintVertexShader}
          fragmentShader={footprintFragmentShader}
          transparent
          depthTest={false}
          depthWrite={false}
        />
      </mesh>
      {/* 完整占用体棱线，落点被其他构件遮挡时仍能看清边界 */}
      <lineSegments
        position={[0, height / 2, 0]}
        scale={[width, height, depth]}
        renderOrder={2}
        raycast={skipPlacementRaycast}
      >
        <edgesGeometry args={[unitBoxGeometry]} />
        <lineBasicMaterial
          color={color}
          transparent
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>
    </group>
  )
}
