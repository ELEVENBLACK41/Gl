/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */

import { useMemo } from 'react'
import { Color, DoubleSide } from 'three'

const placementGridSpan = 4

const vertexShader = `
  varying vec2 gridOffset;

  /* 传递平面局部米制坐标，以候选中心作为渐隐原点 */
  void main() {
    gridOffset = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = `
  uniform vec3 gridColor;
  uniform float gridStep;
  uniform float radius;
  varying vec2 gridOffset;

  /* 按屏幕像素宽度绘制格线，并沿半径平滑降低透明度 */
  void main() {
    vec2 cell = gridOffset / gridStep;
    vec2 pixel = max(fwidth(cell), vec2(0.0001));
    vec2 distanceToLine = abs(fract(cell + 0.5) - 0.5) / pixel;
    vec2 lines = (1.0 - smoothstep(vec2(0.0), vec2(1.0), distanceToLine))
      * (1.0 - smoothstep(vec2(0.35), vec2(1.0), pixel));
    float fade = 1.0 - smoothstep(0.15, 1.0, length(gridOffset) / radius);
    gl_FragColor = vec4(gridColor, max(lines.x, lines.y) * fade);
    #include <colorspace_fragment>
  }
`

/* 在候选 position 所在参考面绘制网格，step 为吸附步长，color 为根样式提供的格线颜色 */
export function PlacementGrid({
  position: [x, y, z],
  step,
  color,
}: {
  position: readonly [number, number, number]
  step: number
  color: string
}) {
  const span = Math.max(placementGridSpan, step * 24)
  const uniforms = useMemo(
    /* 仅在格距、范围或主题改变时更新材质参数 */
    () => ({
      gridColor: { value: new Color(color) },
      gridStep: { value: step },
      radius: { value: span / 2 },
    }),
    [color, step, span],
  )

  return (
    /* 候选中心已吸附到楼层格点，平面略高于填充以避免深度冲突 */
    <mesh position={[x, y + 0.006, z]} rotation={[-Math.PI / 2, 0, 0]} raycast={ignoreGridHit}>
      {/* 有限平面覆盖渐隐半径 */}
      <planeGeometry args={[span, span]} />
      {/* 半透明格线保留场景遮挡，退出深度写入 */}
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        side={DoubleSide}
        transparent
        depthWrite={false}
      />
    </mesh>
  )
}

/* 辅助网格退出射线拾取 */
function ignoreGridHit() {}
