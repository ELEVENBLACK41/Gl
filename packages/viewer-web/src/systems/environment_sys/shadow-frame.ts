/** 在计算阴影覆盖范围的同一次遍历中判断是否需要重绘日月阴影 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  type Camera,
  type DirectionalLight,
  Line,
  type Material,
  Mesh,
  MeshStandardMaterial,
  Points,
  type Scene,
  Sphere,
  Vector3,
} from 'three'

/** material 是投影面使用的材质，动态裁切或不透明度测试仍交给 Three 逐帧绘制 */
function staticSurface(material: Material) {
  return (
    material instanceof MeshStandardMaterial &&
    material.visible &&
    !material.alphaTest &&
    !material.clipShadows &&
    !material.wireframe &&
    !material.displacementMap
  )
}

/** 每个三维视口只保留上一帧的可见投影物，不持有已经卸载的楼层 */
export function createShadowFrame() {
  const bounds = new Sphere()
  const previousDirection = new Vector3()
  let previousLight: DirectionalLight | undefined
  let previousExtent = 0
  const casters: {
    mesh: Mesh
    geometry: Mesh['geometry']
    material: Mesh['material']
    matrix: Mesh['matrixWorld']
    position: Mesh['geometry']['attributes'][string]
    index: Mesh['geometry']['index']
    positionVersion: number
    indexVersion?: number
    radius: number
  }[] = []

  /** scene 按父级到子级遍历，camera 仅决定可见图层，radius 覆盖场地，light 和 direction 对应本帧投影的日或月 */
  return function update(
    scene: Scene,
    camera: Camera,
    radius: number,
    light: DirectionalLight | undefined,
    direction: Vector3,
  ) {
    let changed = light !== previousLight || !previousDirection.equals(direction)
    let dynamic = false
    let extent = Math.max(16, radius + 8)
    let count = 0
    scene.traverseVisible(
      /** object 的祖先已经更新，避免每个投影物重复回溯整条父链 */
      (object) => {
        object.updateWorldMatrix(false, false)
        if (!object.castShadow || !object.layers.test(camera.layers)) return
        if (!(object instanceof Mesh)) {
          if (object instanceof Line || object instanceof Points) dynamic = true
          return
        }
        const { geometry, material, matrixWorld } = object
        const position = geometry.getAttribute('position')
        if (!position) return
        const positionVersion = 'data' in position ? position.data.version : position.version
        const indexVersion = geometry.index?.version
        const last = casters[count]
        const reusable =
          object.type === 'Mesh' &&
          !object.morphTargetInfluences &&
          !object.customDepthMaterial &&
          (Array.isArray(material) ? material.every(staticSurface) : staticSurface(material))
        if (!reusable) dynamic = true
        if (
          !reusable ||
          last?.mesh !== object ||
          last.geometry !== geometry ||
          last.position !== position ||
          last.index !== geometry.index ||
          last.material !== material ||
          last.positionVersion !== positionVersion ||
          last.indexVersion !== indexVersion ||
          !last.matrix.equals(matrixWorld)
        ) {
          changed = true
          if (
            !geometry.boundingSphere ||
            (last &&
              last.geometry === geometry &&
              (last.position !== position || last.positionVersion !== positionVersion))
          )
            geometry.computeBoundingSphere()
          bounds.copy(geometry.boundingSphere!).applyMatrix4(matrixWorld)
          casters[count] = {
            mesh: object,
            geometry,
            material,
            position,
            index: geometry.index,
            positionVersion,
            indexVersion,
            matrix: last ? last.matrix.copy(matrixWorld) : matrixWorld.clone(),
            radius: bounds.center.length() + bounds.radius + 1,
          }
        }
        extent = Math.max(extent, casters[count++]!.radius)
      },
    )
    if (light) {
      light.shadow.autoUpdate = false
      if (
        changed ||
        dynamic ||
        count !== casters.length ||
        extent !== previousExtent ||
        !light.shadow.map
      )
        light.shadow.needsUpdate = true
    }
    casters.length = count
    previousLight = dynamic ? undefined : light
    previousDirection.copy(direction)
    previousExtent = extent
    return extent
  }
}
