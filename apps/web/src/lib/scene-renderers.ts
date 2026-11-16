/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */

import { boxDefinition } from '@gl/nodes/box'
import { BoxRenderer } from '@gl/nodes/box/render'
import type { SceneNodeRenderer } from '@gl/viewer-web'

/* Web 宿主将构件类型与显示组件配对，供各个三维视口使用 */
export const sceneRenderers: ReadonlyMap<string, SceneNodeRenderer> = new Map([
  [boxDefinition.type, BoxRenderer],
])
