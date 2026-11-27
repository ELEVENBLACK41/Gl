/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */
/** 这个是天气组件面板，调整光照 时间 云 天气得 */
'use client'

import { CloudIcon, CloudSunIcon, CloudyIcon, SunIcon, XIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@gl/ui-web/components/collapsible'
import { type KeyboardEvent, useRef, useState } from 'react'

const cloudLevels = [0, 45, 70, 90] as const
export type CloudCover = (typeof cloudLevels)[number]
const cloudPresets = {
  0: { label: '晴朗', icon: SunIcon },
  45: { label: '少云', icon: CloudSunIcon },
  70: { label: '多云', icon: CloudyIcon },
  90: { label: '阴天', icon: CloudIcon },
}

/* cloudCover 与 onCloudCoverChange 管理云量，daylight 提供示例场址、时刻与切换回调 */
export function EnvironmentPanel({
  cloudCover,
  onCloudCoverChange,
  daylight,
}: {
  cloudCover: CloudCover
  onCloudCoverChange: (cover: CloudCover) => void
  daylight?: {
    label: string
    times: readonly string[]
    time: string
    onChange: (time: string) => void
  }
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const { label, icon: CurrentIcon } = cloudPresets[cloudCover]

  /* 收起天空面板并将键盘焦点交还给状态条 */
  function closePanel() {
    setOpen(false)
    trigger.current?.focus()
  }

  /* event 来自面板内的按键，防止 Esc 或修饰键同时触发画布工具 */
  function handleKeyDown(event: KeyboardEvent) {
    if (!open) return
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      closePanel()
    }
  }

  return (
    /* 状态条相对所属三维视口定位，展开内容沿左下角向上排列 */
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      onKeyDown={handleKeyDown}
      className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex flex-col items-start gap-2 sm:inset-x-3 sm:bottom-3"
    >
      {/* 复用天空状态条作为面板的键盘入口 */}
      <CollapsibleTrigger asChild>
        {/* 收起后仍显示当前云况 */}
        <Button
          ref={trigger}
          type="button"
          variant="outline"
          aria-label={`天空，${daylight ? daylight.time + '，' : ''}${label}，云量 ${cloudCover}%`}
          className="pointer-events-auto order-last h-10 gap-2 rounded-xl px-3 shadow-sm"
        >
          {/* 当前档位的天气图标 */}
          <CurrentIcon className="text-[var(--editor-sky-accent)]" aria-hidden="true" />
          {daylight && <span className="tabular-nums">{daylight.time}</span>}
          <span>{label}</span>
          <span className="border-s border-border ps-2 text-xs tabular-nums text-muted-foreground">
            {cloudCover}%
          </span>
        </Button>
      </CollapsibleTrigger>
      {/* 云量选择卡片，宽度受三维视口约束 */}
      <CollapsibleContent className="pointer-events-auto w-80 max-w-full rounded-2xl border border-border bg-popover p-3 text-popover-foreground shadow-lg">
        <header className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">天空</h2>
          {/* 关闭后保留当前云量 */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="关闭天空面板"
            onClick={closePanel}
          >
            {/* 收起图标 */}
            <XIcon aria-hidden="true" />
          </Button>
        </header>
        {daylight && (
          <fieldset className="mb-3">
            <legend className="mb-2 text-xs text-muted-foreground">{daylight.label}</legend>
            <div className="grid grid-cols-3 gap-1">
              {daylight.times.map(
                /* 每个 time 都按面板标注的场地时区解释 */
                (time) => (
                  /* 切换预览时刻，保留当前云量 */
                  <Button
                    key={time}
                    type="button"
                    size="sm"
                    aria-pressed={time === daylight.time}
                    variant={time === daylight.time ? 'secondary' : 'outline'}
                    onClick={
                      /* 将当前按钮的时刻交回编辑会话 */
                      () => daylight.onChange(time)
                    }
                  >
                    {time}
                  </Button>
                ),
              )}
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend className="mb-2 text-xs text-muted-foreground">云量</legend>
          <div className="grid grid-cols-4 gap-1">
            {cloudLevels.map(
              /* cover 对应一个可独立选择的云量档位 */
              (cover) => {
                const { label: name, icon: Icon } = cloudPresets[cover]
                return (
                  /* 选中项同步呈现图标、云况与覆盖百分比 */
                  <Button
                    key={cover}
                    type="button"
                    variant="outline"
                    aria-pressed={cover === cloudCover}
                    className="h-auto min-w-0 flex-col gap-1 rounded-xl px-0 py-2 text-xs aria-pressed:border-[var(--editor-sky-accent)] aria-pressed:bg-[var(--editor-sky-selected)] aria-pressed:text-[var(--editor-sky-accent)]"
                    onClick={
                      /* 将所选覆盖率交给三维视口预览 */
                      () => onCloudCoverChange(cover)
                    }
                  >
                    {/* 云量档位图标 */}
                    <Icon aria-hidden="true" />
                    <span>{name}</span>
                    <span className="text-[10px] tabular-nums">{cover}%</span>
                  </Button>
                )
              },
            )}
          </div>
        </fieldset>
      </CollapsibleContent>
    </Collapsible>
  )
}
