/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */
/** 这个是天气组件面板，调整光照 时间 云 天气得 */
'use client'

import { CloudIcon, CloudSunIcon, CloudyIcon, SunIcon, SunriseIcon, SunsetIcon, XIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@gl/ui-web/components/collapsible'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { formatTime, SunTimeArc } from './sun-time-arc'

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
  rain,
}: {
  cloudCover: CloudCover
  onCloudCoverChange: (cover: CloudCover) => void
  rain?: { amount: number; onChange: (amount: number) => void }
  daylight?: {
    label: string
    times: readonly string[]
    arc?: { sunrise: number; sunset: number }
    time: string
    onChange: (time: string) => void
  }
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const animation = useRef(0)
  const { label, icon: CurrentIcon } = cloudPresets[cloudCover]

  useEffect(
    /* 卸载面板时结束仍在运行的快捷时刻动画 */
    () => () => cancelAnimationFrame(animation.current),
    [],
  )

  /* time 来自轨迹或键盘，立即交回编辑会话并接管上一次过渡 */
  function scrubTime(time: string) {
    cancelAnimationFrame(animation.current)
    daylight?.onChange(time)
  }

  /* target 为当天的目标时刻，始终从当前显示时间平滑过渡 */
  function selectTime(target: string) {
    if (!daylight) return
    cancelAnimationFrame(animation.current)
    const { time, onChange } = daylight
    if (time === target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onChange(target)
      return
    }
    /* 将 clock 的 HH:mm 换算成当天的分钟数 */
    function minutes(clock: string) {
      return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))
    }
    const start = minutes(time)
    const delta = minutes(target) - start
    const duration = Math.min(1200, 300 + Math.abs(delta) * 1.2)
    const began = performance.now()
    /* now 为动画帧时间，缓入缓出并在最后一帧落到目标分钟 */
    function advance(now: number) {
      const t = Math.max(0, Math.min(1, (now - began) / duration))
      onChange(formatTime(start + delta * t * t * (3 - 2 * t)))
      if (t < 1) animation.current = requestAnimationFrame(advance)
    }
    animation.current = requestAnimationFrame(advance)
  }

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
      className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex max-h-[calc(100%-var(--view-tools,3rem)-var(--snap-tools,0rem)-0.75rem)] flex-col items-start gap-2 sm:inset-x-3 sm:bottom-3"
    >
      {/* 复用天空状态条作为面板的键盘入口 */}
      <CollapsibleTrigger asChild>
        {/* 收起后仍显示当前云况 */}
        <Button
          ref={trigger}
          type="button"
          variant="outline"
          aria-label={`天空，${daylight ? daylight.time + '，' : ''}${label}，云量 ${cloudCover}%`}
          className="pointer-events-auto order-last h-10 shrink-0 gap-2 rounded-xl px-3 shadow-sm [@media(max-height:32rem)]:h-7"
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
      <CollapsibleContent className="pointer-events-auto min-h-0 w-80 max-w-full overflow-y-auto rounded-2xl border border-border bg-popover p-3 text-popover-foreground shadow-lg">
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
            {/* 太阳轨迹和三个快捷时刻读写同一份会话时间 */}
            {daylight.arc && (
              <SunTimeArc {...daylight.arc} time={daylight.time} onChange={scrubTime} />
            )}
            <div className={daylight.arc ? 'grid grid-cols-5 gap-1' : 'grid grid-cols-3 gap-1'}>
              {[
                ...(daylight.arc ? [{ time: formatTime(daylight.arc.sunrise), name: '日出', Icon: SunriseIcon }] : []),
                ...daylight.times.map(
                  /* 根据宿主提供的当地时刻标注时段 */
                  (time) => ({
                    time,
                    name: time === '12:00' ? '正午' : time < '12:00' ? '上午' : '下午',
                    Icon: SunIcon,
                  }),
                ),
                ...(daylight.arc ? [{ time: formatTime(daylight.arc.sunset), name: '日落', Icon: SunsetIcon }] : []),
              ].map(
                /* 每个按钮展示对应的图标、时段名称和当地时间 */
                ({ time, name, Icon }, index) => (
                  /* 切换预览时刻，保留当前云量 */
                  <Button
                    key={`${index}-${time}`}
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-pressed={time === daylight.time}
                    className="h-auto min-w-0 flex-col gap-1 rounded-xl px-0 py-2 text-[10px] aria-pressed:border-[var(--editor-sky-accent)] aria-pressed:bg-[var(--editor-sky-selected)]"
                    onClick={
                      /* 将当前按钮的时刻交回编辑会话 */
                      () => selectTime(time)
                    }
                  >
                    {/* 时段图标，名称由下方文字提供 */}
                    <Icon aria-hidden="true" className="text-[var(--editor-sky-accent)]" />
                    <span>{name}</span>
                    <span className="tabular-nums text-muted-foreground">{time}</span>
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
        {rain && (
          <fieldset className="mt-3">
            <legend className="mb-2 text-xs text-muted-foreground">降水</legend>
            <div className="grid grid-cols-2 gap-1">
              {(['无降水', '雨'] as const).map(
                /* 根据选项启停雨层，从无降水切到雨时使用中等雨量 */
                (name) => (
                  /* 降水选择按钮 */
                  <Button key={name} type="button" variant="outline" size="sm"
                    aria-pressed={(name === '雨') === (rain.amount > 0)}
                    className="aria-pressed:bg-[var(--editor-sky-selected)]"
                    onClick={
                      /* 保留当前雨量，关闭时归零 */
                      () => rain.onChange(name === '雨' ? rain.amount || 50 : 0)
                    }>
                    {name}
                  </Button>
                ),
              )}
            </div>
            {rain.amount > 0 && (
              <label className="mt-2 flex items-center gap-2 text-xs">
                雨量
                <input type="range" min="1" max="100" value={rain.amount}
                  aria-label="雨量" className="min-w-0 flex-1 accent-[var(--editor-sky-accent)]"
                  onChange={
                    /* 使用滑块的百分比控制可见雨丝数量 */
                    (event) => rain.onChange(event.currentTarget.valueAsNumber)
                  } />
                <span className="w-8 text-end tabular-nums">{rain.amount}%</span>
              </label>
            )}
          </fieldset>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
