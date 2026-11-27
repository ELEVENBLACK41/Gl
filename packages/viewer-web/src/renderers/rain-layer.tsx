/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import type { BufferAttribute, LineSegments } from 'three'

const count = 4800
const width = 64
const height = 48

/* 雨丝仅用于显示，拾取射线继续检测后方构件 */
function skipRaycast() {}

/* amount 是雨量百分比，color 来自宿主主题的冷色高光 */
export function RainLayer({ amount, color }: { amount: number; color: string }) {
  const lines = useRef<LineSegments>(null)
  const attribute = useRef<BufferAttribute>(null)
  const positions = useMemo(
    /* 初始化均匀分布的线段，一场雨内保持各雨丝的起始位置 */
    () => {
      const points = new Float32Array(count * 6)
      for (let i = 0; i < points.length; i += 6) {
        points[i] = points[i + 3] = (Math.random() - 0.5) * width
        points[i + 1] = Math.random() * height
        points[i + 2] = points[i + 5] = (Math.random() - 0.5) * width
        points[i + 4] = points[i + 1]! + 0.3
      }
      return points
    },
    [],
  )

  useFrame(
    /* camera 用于确定局部雨区，delta 以秒计，只有雨层挂载期间请求下一帧 */
    ({ camera, invalidate }, delta) => {
      if (!lines.current || !attribute.current) return
      const drops = Math.ceil(count * amount / 100)
      lines.current.position.set(camera.position.x, camera.position.y - height / 2, camera.position.z)
      lines.current.geometry.setDrawRange(0, drops * 2)
      for (let i = 1; i < drops * 6; i += 6) {
        positions[i] = (positions[i]! - Math.min(delta, 0.1) * 12 + height) % height
        positions[i + 3] = positions[i]! + 0.3
      }
      attribute.current.needsUpdate = true
      invalidate()
    },
  )

  return (
    /* 所有雨丝合并为一次线段绘制 */
    <lineSegments ref={lines} raycast={skipRaycast} frustumCulled={false}>
      {/* 复用位置缓冲区 */}
      <bufferGeometry>
        {/* 每个顶点保存三维场地坐标 */}
        <bufferAttribute ref={attribute} attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      {/* 透明雨丝保留构件深度遮挡 */}
      <lineBasicMaterial color={color} transparent opacity={0.5} depthWrite={false} />
    </lineSegments>
  )
}
