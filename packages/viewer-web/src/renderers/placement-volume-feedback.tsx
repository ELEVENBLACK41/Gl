/** 按实际楼层占用体绘制摆放反馈，保留异形构件的凹角和孔洞 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { FloorPlacementVolume, FloorPlanRing } from '@gl/core'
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

/* volume 为已吸附的楼层轮廓，color 为有效性反馈色，底面和棱线共用同一组点 */
function PolygonVolumeFeedback({
  volume,
  color,
}: {
  volume: Extract<FloorPlacementVolume, { minY: number }>
  color: string
}) {
  const { shape, edges, origin } = useMemo(
    /* 以外环首点为局部原点，避免远离楼层原点时顶点精度损失 */
    () => {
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
      return { shape, edges: new Float32Array(lines), origin: [x, volume.minY, z] as const }
    },
    [volume],
  )
  return (
    <group position={origin} rotation={[-Math.PI / 2, 0, 0]}>
      {/* 多边形底面只覆盖真实占用区域 */}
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
