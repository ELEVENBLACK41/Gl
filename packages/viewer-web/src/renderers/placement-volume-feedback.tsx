/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

import type { FloorPlacementVolume } from '@gl/core'
import { useMemo } from 'react'
import { BoxGeometry, Color } from 'three'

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

/* 在楼层局部坐标绘制 volume 的棱线和渐变底面，color 由调用方提供 */
export function PlacementVolumeFeedback({
  volume,
  color,
}: {
  volume: Pick<FloorPlacementVolume, 'position' | 'rotation' | 'size'>
  color: string
}) {
  const {
    position,
    rotation,
    size: [width, height, depth],
  } = volume
  const uniforms = useMemo(
    /* 将主题 color 转为底面着色器使用的线性色彩 */
    () => ({ feedbackColor: { value: new Color(color) } }),
    [color],
  )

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
