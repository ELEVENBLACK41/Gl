/** 提供房间标题改名、常用名称和当前净区的只读量测 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { getRoomMeasurements, type RoomNode, roomDefinition } from '@gl/architecture'
import { roomDisplay } from '@gl/architecture/render'
import { measurePlanSegment } from '@gl/core'
import { CheckIcon, ChevronDownIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import { Input } from '@gl/ui-web/components/input'
import { useId, useRef, useState } from 'react'
import type { InspectNode } from './node-inspection'

const groups = [
  {
    title: 'Living',
    names: [
      'Living room',
      'Family room',
      'Dining room',
      'Kitchen',
      'Kitchenette',
      'Pantry',
      'Lounge',
    ],
  },
  { title: 'Sleeping', names: ['Bedroom', 'Primary bedroom', 'Guest room', 'Nursery'] },
  { title: 'Work', names: ['Office', 'Study', 'Library', 'Meeting room'] },
  { title: 'Service', names: ['Bathroom', 'Laundry', 'Storage', 'Garage', 'Hallway'] },
]

/** base 为预设名，current 是当前房间名称，used 只含本层其他房间的名称 */
function presetName(base: string, current: string, used: Set<string>) {
  if (current.trim().replace(/ \d+$/, '') === base) return current
  let name = base
  for (let n = 2; used.has(name); n++) name = `${base} ${n}`
  return name
}

interface RoomNameProps {
  room: RoomNode
  level: string
  color: string
  used: Set<string>
  commit: (text: string) => boolean
}

/** room 提供正式名称和编号，level 与 color 对应楼层和色点，used 用于预设重名，commit 只在结束输入时调用 */
function RoomName({ room, level, color, used, commit }: RoomNameProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const original = room.name ?? ''
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const [failed, setFailed] = useState(false)
  const options = groups.flatMap(
    /** group 保留匹配项原有的分组和顺序 */
    (group) =>
      group.names
        .filter(
          /** name 在实际输入后才参与筛选 */ (name) => name.toLowerCase().includes(query ?? ''),
        )
        .map(/** name 是不含重复序号的预设名 */ (name) => ({ group: group.title, name })),
  )
  const open = query !== null && options.length > 0

  /** name 可来自预设或取消时的原值，所有提交收敛到输入框失焦 */
  function finish(name: string) {
    const field = input.current!
    field.value = name
    field.blur()
  }

  return (
    <div data-room-name="" className="min-w-0 flex-1">
      <div className="truncate text-[10px] leading-4 text-[var(--editor-room-panel-muted)]">
        Room · {level}
      </div>
      <div className="flex items-center gap-1">
        <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <div className="relative min-w-0 flex-1">
          <Input
            ref={input}
            role="combobox"
            aria-label="房间名称"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
            autoComplete="off"
            defaultValue={original}
            placeholder={`Room ${room.number}`}
            className="h-[30px] truncate rounded-lg border-transparent px-1.5 pr-6 text-[13px] font-semibold shadow-none placeholder:text-inherit hover:bg-[var(--editor-room-panel-control)] focus:border-[var(--editor-room-panel-focus)] focus:bg-transparent focus-visible:ring-0 md:text-[13px]"
            onFocus={
              /** 取得焦点时展示完整目录 */ () => {
                setQuery('')
                setActive(-1)
                setFailed(false)
              }
            }
            onChange={
              /** event 中的文本保留原始输入，仅筛选时忽略大小写 */ (event) => {
                setQuery(event.target.value.trim().toLowerCase())
                setActive(-1)
              }
            }
            onBlur={
              /** event 提供最终文本，选择与回车不重复发布 */ (event) => {
                setQuery(null)
                /* 未编辑或 Esc 还原时保留旧档原文，不产生清理空格的历史 */
                if (event.currentTarget.value === original) return
                const name = event.currentTarget.value.trim()
                event.currentTarget.value = name
                if (name !== original && !commit(name)) {
                  event.currentTarget.value = original
                  setFailed(true)
                }
              }
            }
            onKeyDown={
              /** event 来自名称输入，中文输入法组词期间不接管回车 */ (event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape' || event.key === 'Enter') {
                  event.preventDefault()
                  const choice = options[active]
                  finish(
                    event.key === 'Escape'
                      ? original
                      : choice
                        ? presetName(choice.name, original, used)
                        : event.currentTarget.value,
                  )
                } else if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                  event.preventDefault()
                  const next =
                    event.key === 'ArrowDown'
                      ? (active + 1) % options.length
                      : (active <= 0 ? options.length : active) - 1
                  setActive(next)
                  document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' })
                }
              }
            }
          />
          <Button
            type="button"
            tabIndex={-1}
            variant="ghost"
            aria-label="选择常用房间名称"
            className="absolute inset-y-0 right-0 h-full w-6 px-0 text-[var(--editor-room-panel-muted)] hover:bg-transparent [&_svg]:size-3"
            onMouseDown={/** event 保持输入框焦点 */ (event) => event.preventDefault()}
            onClick={
              /** 再次点击箭头可收起目录 */ () => {
                if (open) input.current?.blur()
                else {
                  input.current?.focus()
                  setQuery('')
                  setActive(-1)
                }
              }
            }
          >
            {/* 名称选择器的开合方向 */}
            <ChevronDownIcon aria-hidden="true" className={open ? 'rotate-180' : undefined} />
          </Button>
          {open && (
            <div
              id={id}
              role="listbox"
              aria-label="常用房间名称"
              className="absolute top-full left-0 z-10 mt-1 max-h-[min(17rem,calc(100dvh-11rem))] w-60 max-w-[calc(100%+3.5rem)] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
            >
              {options.map(
                /** option 对应可选名称，index 绑定键盘高亮和分组标题 */ (option, index) => {
                  const checked = original.trim().replace(/ \d+$/, '') === option.name
                  return (
                    <div key={option.name} role="presentation">
                      {options[index - 1]?.group !== option.group && (
                        <div className="px-2 pt-2.5 pb-1 text-[11px] text-[var(--editor-room-panel-muted)]">
                          {option.group}
                        </div>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        role="option"
                        tabIndex={-1}
                        id={`${id}-${index}`}
                        aria-selected={checked}
                        className="h-[31px] w-full justify-between rounded-lg px-2 text-[13px] font-normal aria-selected:bg-secondary data-[active=true]:bg-accent [&_svg]:size-3.5"
                        data-active={active === index}
                        onMouseDown={
                          /** event 避免点击选项时提前提交输入内容 */ (event) =>
                            event.preventDefault()
                        }
                        onClick={
                          /** 选择后直接提交一次，保留独立的房间编号 */ () =>
                            finish(presetName(option.name, original, used))
                        }
                      >
                        {option.name}
                        {/* 当前名称对应的选中标记 */}
                        {checked && <CheckIcon aria-hidden="true" />}
                      </Button>
                    </div>
                  )
                },
              )}
            </div>
          )}
        </div>
      </div>
      {failed && <span role="alert">房间已变化，请重新选择</span>}
    </div>
  )
}

/** node 是选中的房间，levels 提供同层名称与净区，operations 负责改名提交 */
export const inspectRoom: InspectNode = (node, levels, operations) => {
  const room = node as RoomNode
  const measurement = getRoomMeasurements(levels.levelNodes).get(room.id)
  if (!measurement) return
  const used = new Set<string>()
  for (const other of levels.levelNodes) {
    if (
      other.type === roomDefinition.type &&
      other.id !== room.id &&
      typeof other.name === 'string'
    )
      used.add(other.name.trim())
  }
  const level = levels.levelGroups
    .find(/** group 是当前楼栋 */ (group) => group.id === levels.building?.id)
    ?.levels.find(/** item 是房间所在楼层 */ (item) => item.id === room.parentId)
  const { outer, holes = [] } = measurement.footprint
  /** 周长统计本房间实际接触的墙面，直接孔的外墙皮也计入一次 */
  let perimeter = 0
  for (const ring of [outer, ...holes])
    for (const [i, point] of ring.entries())
      perimeter += measurePlanSegment(ring.at(i - 1)!, point)!.length
  return {
    title: (
      /** 标题直接编辑正式名称，撤销和重做时同步重置输入 */
      <RoomName
        key={room.name}
        room={room}
        used={used}
        level={level?.elevation === 0 ? 'Ground floor' : (level?.label ?? '')}
        color={roomDisplay.label(node, measurement).color}
        commit={/** text 为输入原文 */ (text) => operations.commitRoomName(node, text)}
      />
    ),
    showInPlan: true,
    content: (
      <section className="border-t border-[var(--editor-room-panel-line)] p-3.5 text-[var(--editor-room-panel-muted)]">
        <div className="mb-2.5">Room {room.number}</div>
        <dl className="grid grid-cols-2 divide-x divide-[var(--editor-room-panel-line)] rounded-xl border border-[var(--editor-room-panel-line)] text-[11px]">
          <div className="px-2.5 py-2">
            <dt>净面积</dt>
            <dd className="mt-1 text-[13px] font-medium text-popover-foreground">
              {Number(measurement.area.toPrecision(12))} m²
            </dd>
          </div>
          <div className="px-2.5 py-2">
            <dt>周长</dt>
            <dd className="mt-1 text-[13px] font-medium text-popover-foreground">
              {Number(perimeter.toPrecision(12))} m
            </dd>
          </div>
        </dl>
      </section>
    ),
  }
}
