/** 订阅同一份墙体候选，在平面和三维视口显示可聚焦的房间标签 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { type RoomLabel, roomDisplay } from '@gl/architecture/render'
import type { SceneSnapshot } from '@gl/core'
import { projectDrawingPoint } from '@gl/editor-web'
import { Button } from '@gl/ui-web/components/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@gl/ui-web/components/tooltip'
import { type PlanProjection, type PlanReference, ScenePlanOverlay } from '@gl/viewer-web'
import { useSyncExternalStore } from 'react'
import type { InspectNode } from '../lib/node-inspection'
import { placeRoomLabels } from '../lib/room-label-layout'

type Props = {
  labels: readonly RoomLabel[]
  nodes: SceneSnapshot['nodes']
  preview?: NonNullable<ReturnType<InspectNode>>['roomPreview']
  selected: string | null
  onSelect?: (id: string) => void
}

/** 无墙体手势时只使用正式标签 */
function idle() {
  return undefined
}

/** 空闲状态没有需要移除的订阅 */
function subscribeIdle() {
  return idle
}

/** labels 只含活动层，preview 由推墙或调厚会话提供，view 与 reference 分别对应二维和三维 */
export function RoomLabels(
  props: Props &
    (
      | {
          view: Parameters<typeof projectDrawingPoint>[1]
          reference?: never
        }
      | { reference: PlanReference; view?: never }
    ),
) {
  const { labels, nodes, preview, selected, onSelect, view, reference } = props
  const draft = useSyncExternalStore(
    preview?.subscribe ?? subscribeIdle,
    preview?.getSnapshot ?? idle,
    idle,
  )
  const current = draft
    ? labels.map(
        /** label 的身份来自正式快照，只替换本次联动的读数 */ (label) => {
          const value = draft.get(label.id)
          return value ? roomDisplay.label(nodes[label.id]!, value) : label
        },
      )
    : labels

  /** projection 仅用于本视口，禁用交互时把点击交还绘墙、摆放和手柄 */
  function render(projection: PlanProjection) {
    const slots = placeRoomLabels(current, projection)
    const buttons = slots.map(
      /** tier 只决定是否显示整行文字，色点复用同一个选择入口 */
      ({ label, tier, x, y, width, height }) => {
        const button = (
          <Button
            key={label.id}
            type="button"
            variant="ghost"
            data-room-label={label.id}
            data-tier={tier}
            aria-label={label.description}
            aria-pressed={selected === label.id}
            disabled={!onSelect}
            className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer gap-1.5 rounded-full border px-2.5 py-0 text-xs leading-4 whitespace-nowrap shadow-sm select-none disabled:opacity-100 data-[tier=dot]:p-0"
            style={{ left: x, top: y, width, height, pointerEvents: onSelect ? 'auto' : 'none' }}
            onPointerDown={/** event 不触发画布下方的手势 */ (event) => event.stopPropagation()}
            onClick={
              /** 按稳定 ID 选择房间 */ (event) => {
                event.stopPropagation()
                onSelect?.(label.id)
              }
            }
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: label.color }}
            />
            {tier === 'full' && (
              <>
                <span className="shrink-0 font-semibold">
                  {label.title ?? `Room ${label.number}`}
                </span>
                <span className="shrink-0 font-mono font-semibold tabular-nums opacity-60">
                  {label.areaText}
                </span>
              </>
            )}
          </Button>
        )
        if (tier === 'full' || !onSelect) return button
        return (
          /** 收起时鼠标与键盘都能读取完整信息，提示不拦截墙体操作 */
          <Tooltip key={label.id}>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent
              data-room-tooltip=""
              sideOffset={6}
              collisionPadding={8}
              className="pointer-events-none max-w-[min(24rem,90vw)] break-words"
            >
              {label.description}
            </TooltipContent>
          </Tooltip>
        )
      },
    )
    return (
      /** 三维浮层有独立的 DOM 根，两个视口分别提供提示上下文 */
      <TooltipProvider delayDuration={150} disableHoverableContent>
        {buttons}
      </TooltipProvider>
    )
  }

  if (view) {
    const { center, heading, pixelsPerMeter, width, height } = view
    return (
      /** 在楼层 SVG 内抵消相机旋转与缩放，沿用屏幕像素排版 */
      <foreignObject
        pointerEvents="none"
        width={width}
        height={height}
        transform={`translate(${center}) rotate(${(-heading * 180) / Math.PI}) scale(${1 / pixelsPerMeter}) translate(${-width / 2} ${-height / 2})`}
      >
        {render({
          ...view,
          kind: '2d',
          /** point 使用与平面手柄相同的米制坐标 */ project: (point) =>
            projectDrawingPoint(point, view),
        })}
      </foreignObject>
    )
  }
  return (
    /** 三维相机仅投影活动层的原始锚点 */
    <ScenePlanOverlay reference={reference} render={render} />
  )
}
