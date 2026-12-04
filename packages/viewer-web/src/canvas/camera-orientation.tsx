/** 随三维视口更新北京本地坐标与相机朝向
 * 最后修改时间：2026-12-02；Edit By 性感蟑螂-Sliye
 */
'use client'

import { useFrame } from '@react-three/fiber'
import { type RefObject, useRef } from 'react'
import { Vector3 } from 'three'

type OrientationProps = { output: RefObject<HTMLOutputElement | null> }
const directions = ['北', '东北', '东', '东南', '南', '西南', '西', '西北']

/* output 接收按需绘制帧中的相机世界位置与水平视线方向 */
export function CameraOrientation({ output }: OrientationProps) {
  const vector = useRef(new Vector3())
  useFrame(
    /* camera 使用本地北、上、东坐标，正北为 0°，角度向东递增 */
    ({ camera }) => {
      if (!output.current) return
      const direction = camera.getWorldDirection(vector.current)
      const degrees =
        (Math.round((Math.atan2(direction.z, direction.x) * 180) / Math.PI) + 360) % 360
      const heading =
        Math.hypot(direction.x, direction.z) < 0.001
          ? direction.y > 0
            ? '正上方'
            : '正下方'
          : directions[Math.round(degrees / 45) % 8] + ' ' + degrees + '°'
      const { x, y, z } = camera.getWorldPosition(vector.current)
      const text = `朝向 ${heading}\nX ${x.toFixed(1)}　Y ${y.toFixed(1)}　Z ${z.toFixed(1)} m`
      if (output.current.value !== text) output.current.value = text
    },
  )
  return null
}

/* output 连接同一视口的相机读数，图例说明北京局部坐标轴 */
export function CameraOrientationReadout({ output }: OrientationProps) {
  return (
    <aside
      aria-label="相机坐标与方位"
      className="pointer-events-none absolute right-2 bottom-2 rounded-md border border-border bg-background/90 px-2 py-1.5 text-xs text-foreground shadow-sm"
    >
      <output
        ref={output}
        aria-live="off"
        className="block whitespace-pre-line font-mono tabular-nums"
      />
      <div className="mt-1 text-muted-foreground">+X 北 / −X 南　+Y 上 / −Y 下　+Z 东 / −Z 西</div>
    </aside>
  )
}
