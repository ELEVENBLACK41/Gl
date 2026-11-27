/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { useMemo } from 'react'
import { BackSide, Color, Vector3 } from 'three'
import { skyVertexShader } from './sky-vertex-shader'

export interface NightSkySettings {
  direction: readonly [number, number, number]
  fraction: number
  zenith: string
  horizon: string
  twilight: string
  moonColor: string
}

const fragmentShader = `
  uniform float twilight;
  varying vec3 skyRay;
  uniform vec3 sun, moon, zenithColor, horizonColor, twilightColor, moonColor;

  /* 为格点 cell 生成稳定种子，转动相机时星位固定在天空上 */
  float hash(vec2 cell) {
    vec3 p = fract(cell.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  /* 以太阳高度控制暮光，按观察方向为每个像素合成夜空、星点和受光月面 */
  void main() {
    vec3 ray = normalize(skyRay);
    float darkness = 1.0 - smoothstep(-0.32, 0.025, sun.y);
    float skyHeight = max(ray.y, 0.0);
    vec3 color = mix(horizonColor, zenithColor, smoothstep(0.0, 0.65, skyHeight));
    /* 沿用 Pascal 的太阳高度带：日轮落下后仍有漫射天光，约 -2° 时低空余晖最强 */
    float elevation = degrees(asin(clamp(sun.y, -1.0, 1.0)));
    float daylight = smoothstep(-12.0, 6.0, elevation);
    /* 天顶保留冷色天光，地平线余晖随视线和太阳的夹角逐渐转暖 */
    float horizon = exp(-3.2 * abs(ray.y));
    float solarArc = pow(max(dot(ray, sun), 0.0), 3.0);
    color += horizonColor * (daylight * daylight * 0.65 + twilight * 0.08);
    float warmBand = twilight * horizon * (0.27 + 0.73 * solarArc);
    color = mix(color, twilightColor * (0.65 + 0.65 * solarArc), warmBand);
    vec2 uv = ray.xz / (1.0 + skyHeight) * 130.0;
    vec2 cell = floor(uv);
    float seed = hash(cell);
    vec2 center = 0.2 + 0.6 * vec2(hash(cell + 11.0), hash(cell + 17.0));
    /* 稀疏分布中仅少数亮星带柔和光芯，弱星随暮光消退才逐步显现 */
    float magnitude = smoothstep(0.974, 1.0, seed);
    float stellarRadius = mix(0.035, 0.095, magnitude);
    float width = max(stellarRadius, fwidth(uv.x) * 0.45);
    float dist = length(fract(uv) - center) / width;
    float star = exp(-2.0 * dist * dist) * stellarRadius * stellarRadius / (width * width);
    color += moonColor * star * magnitude * smoothstep(0.0, 0.24, ray.y) * pow(darkness, 2.0 - magnitude);

    /* 在月亮方向附近重建可见半球，用太阳方向确定亮面和明暗交界线 */
    vec3 tangent = ray - moon * dot(ray, moon);
    vec3 disk = tangent / 0.007;
    float radius = length(disk);
    /* 在民用暮光期间保留低空余晖，日出日落两侧连续衔接大气背景 */
    float alpha = 1.0 - smoothstep(-0.0145, 0.22, sun.y);
    /* 按 Three Sky 的日轮内外缘透出圆盘，外围保留完整余晖 */
    alpha *= 1.0 - smoothstep(0.999956677, 0.999976677, dot(ray, sun))
      * smoothstep(-0.0145, 0.0, sun.y);
    if (dot(ray, moon) > 0.0 && radius < 1.1 && ray.y > 0.0) {
      float edge = 1.0 - smoothstep(0.90, 1.05, radius);
      float light = max(dot(disk - moon * sqrt(max(0.0, 1.0 - radius * radius)), sun), 0.0);
      float opacity = edge * smoothstep(-0.007, 0.018, moon.y) * mix(0.55, 1.0, darkness);
      vec3 surface = moonColor * (0.055 + 1.45 * sqrt(light));
      float combined = opacity + alpha * (1.0 - opacity);
      color = (surface * opacity + color * alpha * (1.0 - opacity)) / max(combined, 0.0001);
      alpha = combined;
    }
    if (alpha <= 0.0) discard;
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/* 天空背景不参与构件拾取 */
function skipRaycast() {}

/* night 提供月亮方位和夜色，sunDirection 决定暮光、星光和月面受光 */
export function NightSky({
  night,
  twilightStrength,
  sunDirection,
}: {
  night: NightSkySettings
  twilightStrength: number
  sunDirection: readonly [number, number, number]
}) {
  const { direction, zenith, horizon, twilight, moonColor } = night
  const uniforms = useMemo(
    /* 将宿主的主题色与天文方向转换为材质输入 */
    () => ({
      twilight: { value: twilightStrength },
      sun: { value: new Vector3(...sunDirection).normalize() },
      moon: { value: new Vector3(...direction).normalize() },
      zenithColor: { value: new Color(zenith) },
      horizonColor: { value: new Color(horizon) },
      twilightColor: { value: new Color(twilight) },
      moonColor: { value: new Color(moonColor) },
    }),
    [twilightStrength, sunDirection, direction, zenith, horizon, twilight, moonColor],
  )
  return (
    /* 夜空在官方大气之后、现有云层之前绘制，保留建筑和云对星月的遮挡 */
    <mesh frustumCulled={false} renderOrder={-1001} raycast={skipRaycast}>
      {/* 背景包围盒 */}
      <boxGeometry />
      {/* 连续混合暮光与夜色 */}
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
