/** 基于 shadcn 与 Radix 的通用悬停及键盘焦点提示 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

'use client'

import { cn } from '@gl/ui-web/lib/utils'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import type * as React from 'react'

/* delayDuration 控制首次悬停等待时间，props 传递同组提示的交互设置 */
function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    /* 同组按钮共享悬停延迟 */
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

/* props 控制单个提示的打开状态和内容 */
function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return /* 管理单个提示状态 */ <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

/* props 通过 asChild 将触发行为交给现有按钮 */
function TooltipTrigger({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    /* 复用触发器焦点与指针事件 */ <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      {...props}
    />
  )
}

/* sideOffset 指定与触发器的间隔，className 扩展主题样式，children 为提示内容，props 控制定位 */
function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    /* 将提示挂载到视口裁剪区之外 */
    <TooltipPrimitive.Portal>
      {/* 根据可用空间定位气泡 */}
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          'z-50 w-fit origin-(--radix-tooltip-content-transform-origin) animate-in rounded-md bg-foreground px-3 py-1.5 text-xs text-balance text-background fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          className,
        )}
        {...props}
      >
        {children}
        {/* 指向触发按钮的小箭头 */}
        <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
