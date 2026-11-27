/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { wallDefinition } from '@gl/architecture/definitions'
import { buildWallPlanGeometry } from '@gl/architecture/wall/plan'
import { boxDefinition } from '@gl/nodes/box'
import { buildBoxPlanGeometry } from '@gl/nodes/box/plan'
import { BoxRenderer } from '@gl/nodes/box/render'
import type { PlanNodeRenderer, SceneNodeRenderer } from '@gl/viewer-web'

/* Web 宿主将构件类型与显示组件配对，供各个三维视口使用 */
export const sceneRenderers: ReadonlyMap<string, SceneNodeRenderer> = new Map([
  [boxDefinition.type, BoxRenderer],
])

/* Web 宿主为支持平面图的类型配对几何生成能力与显示样式 */
export const planRenderers: ReadonlyMap<string, PlanNodeRenderer> = new Map<
  string,
  PlanNodeRenderer
>([
  [wallDefinition.type, { buildGeometry: buildWallPlanGeometry }],
  [
    boxDefinition.type,
    {
      buildGeometry: buildBoxPlanGeometry,
      /* 在平面图沿用 node 已存的构件颜色，缺省时交由公共主题 */
      getFill(node) {
        return typeof node.color === 'string' ? node.color : undefined
      },
    },
  ],
])
