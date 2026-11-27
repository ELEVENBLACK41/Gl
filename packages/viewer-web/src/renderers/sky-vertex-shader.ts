/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

/* 星月与云层共用相机朝向，在远裁面绘制，忽略相机平移 */
export const skyVertexShader = `
  varying vec3 skyRay;
  void main() {
    skyRay = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = clip.xyww;
  }
`
