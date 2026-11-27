/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { useMemo } from 'react'
import { BackSide, Color, Vector3 } from 'three'

import { skyVertexShader } from './sky-vertex-shader'

const fragmentShader = `
  uniform float cover, twilightStrength;
  uniform vec3 twilightColor;
  uniform vec3 sun;
  varying vec3 skyRay;

  /* 对格点 p 生成可复现的密度 */
  float hash(vec2 p) {
    vec3 q = fract(p.xyx * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  /* 平滑连接 p 周围四个格点 */
  float noiseAt(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1)), f.x), f.y);
  }

  /* 在云面坐标 p 叠加五层噪声，兼顾云团轮廓和边缘细节 */
  float densityAt(vec2 p) {
    float density = 0.0, weight = 0.52;
    for (int i = 0; i < 5; i++) {
      density += weight * noiseAt(p);
      p = mat2(1.76, 0.96, -0.96, 1.76) * p + vec2(9.3, 3.7);
      weight *= 0.5;
    }
    return density;
  }

  /* 朝太阳偏移采样云密度，模拟云体对直射光的遮蔽 */
  void main() {
    vec3 ray = normalize(skyRay);
    if (ray.y <= 0.0) discard;
    vec2 p = ray.xz * 2.4 / (ray.y + 0.19) + vec2(2.3, 5.7);
    float edge = mix(0.83, 0.19, cover);
    float density = densityAt(p);
    float alpha = smoothstep(edge - 0.075, edge + 0.085, density);
    alpha *= smoothstep(0.0, 0.14, ray.y);
    if (alpha <= 0.0) discard;
    vec2 stepToSun = sun.xz / max(length(sun.xz), 0.001) * 0.30;
    float blocker = densityAt(p + stepToSun);
    float shade = smoothstep(edge - 0.06, edge + 0.28, blocker);
    float daylight = smoothstep(-0.08, 0.35, sun.y);
    float brightness = mix(0.025, mix(1.65, 0.62, shade), daylight);
    /* 朝阳的薄云边缘更暖，厚云背光面保留明暗层次 */
    float facing = max(dot(ray, sun), 0.0);
    float glow = twilightStrength * (0.25 + 0.75 * facing) * (1.0 - 0.55 * shade);
    vec3 cloudColor = mix(vec3(brightness), twilightColor * (1.35 - 0.7 * shade), glow);
    gl_FragColor = vec4(cloudColor, alpha * 0.95);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/* 背景云层不接收画布拾取 */
function skipRaycast() {}

/* cover 控制云量，sunDirection 提供与天空和地面光源一致的受光方向 */
export function CloudLayer({
  cover,
  sunDirection,
  twilightColor,
  twilightStrength,
}: {
  cover: number
  twilightColor?: string
  twilightStrength: number
  sunDirection: readonly [number, number, number]
}) {
  const uniforms = useMemo(
    /* 将场地方向转为单位向量，作为云层受光计算的输入 */
    () => ({
      cover: { value: cover }, sun: { value: new Vector3(...sunDirection).normalize() },
      twilightColor: { value: new Color(twilightColor) },
      twilightStrength: { value: twilightColor ? twilightStrength : 0 },
    }),
    [cover, sunDirection, twilightColor, twilightStrength],
  )
  return (
    /* 先混合背景云，再绘制普通透明构件，场景深度继续遮挡云层 */
    <mesh frustumCulled={false} renderOrder={-1000} raycast={skipRaycast}>
      {/* 从内部观察天空包围盒 */}
      <boxGeometry />
      {/* 按云量透明叠加在官方大气背景上 */}
      <shaderMaterial
        transparent
        depthWrite={false}
        side={BackSide}
        uniforms={uniforms}
        vertexShader={skyVertexShader}
        fragmentShader={fragmentShader}
      />
    </mesh>
  )
}
