/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */
/** 调整时间的pannel */
import { type KeyboardEvent, type PointerEvent, useId } from 'react'

const dayMinutes = 1440
const horizon = 84
const center = 150
const radius = 126
const dayHeight = 64
const nightHeight = 28

/* 将跨午夜的 minutes 归入同一天，输出面板和宿主使用的 HH:mm */
export function formatTime(minutes: number) {
  const value = (Math.round(minutes) + dayMinutes) % dayMinutes
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}

/* sunrise、sunset 为场地当地日出日落分钟数，time 和 onChange 读取与更新会话时刻 */
export function SunTimeArc({
  sunrise,
  sunset,
  time,
  onChange,
}: {
  sunrise: number
  sunset: number
  time: string
  onChange: (time: string) => void
}) {
  const gradient = useId()
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const daylight = sunset - sunrise
  const night = dayMinutes - daylight
  const isDay = minutes >= sunrise && minutes <= sunset
  /* 图示在日出日落前后混合昼夜底色，连续拖动时不跳变 */
  const daylightPercent = Math.min(
    100,
    Math.max(0, 50 + Math.min(minutes - sunrise, sunset - minutes) * 1.5),
  )
  const nightElapsed = (minutes - sunset + dayMinutes) % dayMinutes
  const angle = isDay
    ? (Math.PI * (sunset - minutes)) / daylight
    : (-Math.PI * nightElapsed) / night
  const x = center + radius * Math.cos(angle)
  const y = horizon - (isDay ? dayHeight : nightHeight) * Math.sin(angle)

  /* 将 event 的位置逆投影到昼弧或夜弧，沿弧连续调整到最近一分钟 */
  function setPointerTime(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const dx = (((event.clientX - rect.left) / rect.width) * 300 - center) / radius
    const height = horizon - ((event.clientY - rect.top) / rect.height) * 128
    /* 忽略弧心附近无明确方向的落点，只允许一次拖动在左右端点附近跨越昼夜 */
    if (Math.hypot(dx, height / (height >= 0 ? dayHeight : nightHeight)) < 0.5) return
    if (event.type === 'pointermove' && height >= 0 !== isDay && Math.abs(dx) < 0.8) return
    const phase = Math.atan2(height / (height >= 0 ? dayHeight : nightHeight), dx) / Math.PI
    onChange(formatTime(sunset - phase * (phase >= 0 ? daylight : night)))
  }

  /* 捕获主指针 event，让拖出轨迹的手势继续属于时间控件 */
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    setPointerTime(event)
  }

  /* event 的方向键逐分钟调整，Page 键跨一小时，Home 和 End 定位当天两端 */
  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const offsets: Record<string, number> = {
      ArrowRight: 1,
      ArrowUp: 1,
      ArrowLeft: -1,
      ArrowDown: -1,
      PageUp: 60,
      PageDown: -60,
      Home: -minutes,
      End: dayMinutes - 1 - minutes,
    }
    const offset = offsets[event.key]
    if (offset === undefined) return
    event.preventDefault()
    onChange(formatTime(Math.max(0, Math.min(dayMinutes - 1, minutes + offset))))
  }

  return (
    <div className="mb-2">
      <div className="mb-1 flex justify-between text-xs">
        <span>当地时间</span>
        <span className="font-medium tabular-nums">{time}</span>
      </div>
      <div
        role="slider"
        aria-label="太阳轨迹"
        aria-valuemin={0}
        aria-valuemax={1439}
        aria-valuenow={minutes}
        aria-valuetext={time}
        tabIndex={0}
        className="cursor-grab touch-none select-none overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
        onKeyDown={handleKey}
        onPointerDown={startDrag}
        onPointerMove={
          /* 仅处理本控件捕获的 event，悬停不调整时刻 */
          (event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) setPointerTime(event)
          }
        }
      >
        <svg
          viewBox="0 0 300 128"
          preserveAspectRatio="none"
          className="block w-full max-h-[clamp(2rem,calc(100cqh-var(--view-tools,3rem)-var(--snap-tools,0rem)-5rem),8rem)]"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradient} x2="0" y2="1" gradientUnits="objectBoundingBox">
              <stop
                stopColor={`color-mix(in srgb, var(--editor-arc-day) ${daylightPercent}%, var(--editor-arc-night))`}
              />
              <stop offset="1" stopColor="var(--editor-arc-horizon)" />
            </linearGradient>
          </defs>
          <rect width="300" height={horizon} fill={`url(#${gradient})`} />
          <rect y={horizon} width="300" height={128 - horizon} fill="var(--editor-arc-ground)" />
          <g fill="none" stroke="var(--editor-arc-line)" strokeWidth="1.4">
            <path d={`M24 ${horizon} a${radius} ${dayHeight} 0 0 1 252 0`} />
            <path
              d={`M276 ${horizon} a${radius} ${nightHeight} 0 0 1 -252 0`}
              strokeDasharray="3 4"
            />
          </g>
          <circle cx={x} cy={y} r="10" fill="var(--editor-arc-horizon)" opacity=".6" />
          <circle
            cx={x}
            cy={y}
            r="6.5"
            fill="var(--editor-arc-sun)"
            stroke="var(--editor-arc-horizon)"
            strokeWidth="2"
          />
        </svg>
      </div>
      <div
        title="日出日落按太阳上缘经过地平线计算，场景直射光按太阳中心高度计算"
        className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground"
      >
        <span>日出 {formatTime(sunrise)}</span>
        <span>日落 {formatTime(sunset)}</span>
      </div>
    </div>
  )
}
