/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */

import { boxDefinition } from '@gl/nodes/box'
import { BoxPlanRenderer } from '@gl/nodes/box/plan'
import { BoxRenderer } from '@gl/nodes/box/render'
import type { PlanNodeRenderer, SceneNodeRenderer } from '@gl/viewer-web'

/* Web 宿主将构件类型与显示组件配对，供各个三维视口使用 */
export const sceneRenderers: ReadonlyMap<string, SceneNodeRenderer> = new Map([
  [boxDefinition.type, BoxRenderer],
])

/* Web 宿主为支持平面图的类型配对二维显示组件 */
export const planRenderers: ReadonlyMap<string, PlanNodeRenderer> = new Map([
  [boxDefinition.type, BoxPlanRenderer],
])
