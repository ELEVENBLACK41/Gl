/** 在主场景深度上合成悬停和选中轮廓
 * 最后修改时间：2026-12-02；Edit By 性感蟑螂-Sliye */

import { useThree } from '@react-three/fiber'
import { type RefObject, useLayoutEffect, useMemo } from 'react'
import {
  DepthTexture,
  GreaterDepth,
  type Group,
  LessEqualDepth,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  Scene,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
} from 'three'

interface OutlineTarget {
  root: RefObject<Group | null>
  visibleColor: string
  hiddenColor: string
}

/* 在目标模型自身的片元上查找外轮廓，深度测试沿用 Mesh 的逐采样光栅化结果 */
const outlineFragment = `
  vec2 uv = gl_FragCoord.xy / bufferSize;
  vec2 dx = vec2(radius / bufferSize.x, 0.0);
  vec2 dy = vec2(0.0, radius / bufferSize.y);
  float neighbor = max(
    max(texture2D(targetDepth, uv + dx).r, texture2D(targetDepth, uv - dx).r),
    max(texture2D(targetDepth, uv + dy).r, texture2D(targetDepth, uv - dy).r)
  );
  if (neighbor < 1.0) discard;
  #include <opaque_fragment>
`

/* 创建同一视口内由悬停与选中共用的目标深度缓冲和合成材质 */
function createOutlineResources() {
  const target = new WebGLRenderTarget(1, 1, {
    depthTexture: new DepthTexture(1, 1, UnsignedIntType),
  })
  const maskScene = new Scene()
  maskScene.matrixWorldAutoUpdate = false
  const depth = new MeshDepthMaterial()
  maskScene.overrideMaterial = depth
  const uniforms = {
    targetDepth: { value: target.depthTexture },
    bufferSize: { value: new Vector2() },
    radius: { value: 1 },
  }
  const material = new MeshBasicMaterial({ depthWrite: false, toneMapped: false })
  /* shader 保留 Three 对蒙皮、实例和形变的顶点处理，只筛选目标轮廓的片元 */
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = `
      uniform sampler2D targetDepth;
      uniform vec2 bufferSize;
      uniform float radius;
      ${shader.fragmentShader.replace('#include <opaque_fragment>', outlineFragment)}
    `
  }
  return { uniforms, target, maskScene, depth, material }
}

/* 暂停目标子树中不输出颜色的材质组，保留同一 Mesh 的其他材质和可见子节点 */
function hideInvisibleMaterials(root: Group, hidden: Material[]) {
  root.traverseVisible(
    /* object 可能是分组，只有 Mesh 的材质组参与轮廓 */
    (object) => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const source of materials) {
        if (
          source?.visible &&
          (!source.colorWrite || (source.transparent && source.opacity === 0))
        ) {
          source.visible = false
          hidden.push(source)
        }
      }
    },
  )
}

/* hovered 与 selected 持有模型根及主题颜色，按悬停、选中的顺序合成节点轮廓 */
export function SceneOutlines({
  hovered,
  selected,
}: {
  hovered?: OutlineTarget
  selected?: OutlineTarget
}) {
  const scene = useThree((state) => state.scene)
  const resources = useMemo(createOutlineResources, [])
  const invalidate = useThree(
    /* 请求当前按需视口刷新 */
    (state) => state.invalidate,
  )
  useLayoutEffect(
    /* 颜色、目标或选中优先级变化后重新合成 */
    () => {
      invalidate()
    },
    [hovered, selected, invalidate],
  )
  useLayoutEffect(
    /* 卸载时释放离屏资源，并请求清除最终画面上的旧轮廓 */
    () => () => {
      resources.target.dispose()
      resources.depth.dispose()
      resources.material.dispose()
      invalidate()
    },
    [resources, invalidate],
  )

  useLayoutEffect(() => {
    const previous = scene.onAfterRender
    /* 在主场景完成颜色和深度绘制后，将目标轮廓写入相同的渲染缓冲 */
    scene.onAfterRender = function (...args) {
      previous.apply(this, args)
      const [gl, , camera] = args
      if (scene.overrideMaterial) return
      const { target, maskScene, material, depth } = resources
      const { bufferSize, radius } = resources.uniforms
      gl.getDrawingBufferSize(bufferSize.value)
      target.setSize(bufferSize.value.x, bufferSize.value.y)
      const destination = gl.getRenderTarget()
      const autoClear = gl.autoClear
      const hidden: Material[] = []
      try {
        for (const item of [hovered, selected]) {
          const root = item?.root.current
          if (!item || !root?.visible) continue
          /* 借用已更新世界矩阵的模型根，保留正式场景中的父子关系和拾取入口 */
          hideInvisibleMaterials(root, hidden)
          maskScene.children[0] = root
          maskScene.overrideMaterial = depth
          gl.setRenderTarget(target)
          gl.autoClear = true
          gl.render(maskScene, camera)
          gl.setRenderTarget(destination)
          gl.autoClear = false
          radius.value = (item === selected ? 3 : 2) * gl.getPixelRatio()
          maskScene.overrideMaterial = material
          material.depthFunc = GreaterDepth
          material.color.set(item.hiddenColor)
          gl.render(maskScene, camera)
          material.depthFunc = LessEqualDepth
          material.color.set(item.visibleColor)
          gl.render(maskScene, camera)
        }
      } finally {
        for (const source of hidden) source.visible = true
        maskScene.children.length = 0
        gl.setRenderTarget(destination)
        gl.autoClear = autoClear
      }
    }
    /* 卸载轮廓时恢复场景原有的渲染回调 */
    return () => {
      scene.onAfterRender = previous
    }
  }, [scene, resources, hovered, selected])
  return null
}
