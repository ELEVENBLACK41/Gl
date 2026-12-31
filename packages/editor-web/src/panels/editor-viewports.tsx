/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */
/** 双视口编辑器，支持 2D 平面和 3D 场景的组合布局 */

'use client'

import { Button } from '@gl/ui-web/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@gl/ui-web/components/collapsible'
import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react'
import { type NodeActionPolicy, resolveActionView } from '../selection/node-actions'
import type { PlacementSnappingMode } from '../tools/placement/use-node-placement'
import type { HistoryCommands } from '../tools/use-tool-session'
import { NodeActionMenu, type NodeMenu } from './node-action-menu'

const viewModes = ['3d', '2d'] as const
type ViewMode = (typeof viewModes)[number]
const snappingLabels: Record<PlacementSnappingMode, string> = {
  grid: '网格吸附',
  lines: '对齐线',
  off: '关闭吸附',
}

interface FloorSelection {
  groups: readonly {
    id: string
    label: string
    levels: readonly { id: string; label: string }[]
  }[]
  activeLevelId: string | null
  onSelect: (levelId: string) => void
}

/* 展示 groups 中的楼层，activeLevelId 标出当前项，onSelect 将楼层 ID 交回编辑会话 */
function FloorPicker({ groups, activeLevelId, onSelect }: FloorSelection) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const activeGroup = groups.find(
    /* 按会话的楼层 ID 定位其所属分组 */
    ({ levels }) => levels.some(({ id }) => id === activeLevelId),
  )
  const active = activeGroup?.levels.find(
    /* 用当前楼层的显示标签作为触发器文字 */
    ({ id }) => id === activeLevelId,
  )

  /* 关闭列表，把焦点交回楼层按钮 */
  function closePicker() {
    setOpen(false)
    trigger.current?.focus()
  }

  /* event 为列表内的 Esc 时收起选择器，阻止它同时操作画布工具 */
  function handlePickerKeyDown(event: KeyboardEvent) {
    if (!open) return
    /** 列表只接管普通字符和 Esc，历史组合键交给共享的工具会话 */
    if ((event.key.length === 1 && !event.ctrlKey && !event.metaKey) || event.key === 'Escape')
      event.stopPropagation()
    if (event.key !== 'Escape') return
    event.preventDefault()
    closePicker()
  }

  return (
    <>
      {/* 楼层选择器使用共用的 Radix 折叠底座 */}
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        onKeyDown={handlePickerKeyDown}
        className="absolute top-2 left-2 z-20"
      >
        {/* 将展开状态和键盘入口交给楼层按钮 */}
        <CollapsibleTrigger asChild>
          {/* 显示活动楼层，没有楼层时禁用 */}
          <Button ref={trigger} type="button" size="sm" variant="outline" disabled={!active}>
            {active
              ? `${groups.length > 1 ? activeGroup?.label : '楼层'} · ${active.label}`
              : '暂无楼层'}
          </Button>
        </CollapsibleTrigger>
        {/* 楼层列表按楼栋分组，单栋时省略组标题 */}
        <CollapsibleContent className="absolute top-full left-0 mt-1 max-h-[min(18rem,50dvh)] min-w-36 overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md">
          {groups.map(
            /* 保留楼栋稳定 ID，列表位置可以随场景变化 */
            ({ id, label, levels }) => (
              <div key={id} role="group" aria-label={label}>
                {groups.length > 1 && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">{label}</p>
                )}
                {levels.map(
                  /* 按楼层 ID 选中真实节点并收起列表 */
                  (level) => (
                    /* 楼层行使用当前状态的共用按钮 */
                    <Button
                      key={level.id}
                      type="button"
                      variant={level.id === activeLevelId ? 'secondary' : 'ghost'}
                      size="sm"
                      aria-current={level.id === activeLevelId ? 'true' : undefined}
                      className="w-full justify-start"
                      onClick={
                        /* 切换到 level 对应的编辑范围 */
                        () => {
                          onSelect(level.id)
                          closePicker()
                        }
                      }
                    >
                      {level.label}
                    </Button>
                  ),
                )}
              </div>
            ),
          )}
        </CollapsibleContent>
      </Collapsible>
    </>
  )
}

/*
 * 排列 plan 和 scene 两个视口并管理显示模式
 * isEditing 表示场地手势进行中，此时保留当前视口布局
 * feedback 展示当前工具的提示，onLayoutChange 通知工具清除旧布局上的落点
 * snapping 提供活动摆放工具的吸附状态和切换操作
 * selectionActions 根据插件策略在可见视口间分配唯一菜单
 * floorSelection 将单个共享楼层控件放在主视口左上
 * history 供所有视口共用同一组历史按钮
 */
export function EditorViewports({
  plan,
  scene,
  sharedPanel,
  isEditing,
  feedback,
  feedbackInInspector,
  snapping,
  selectionActions,
  floorSelection,
  history,
  onLayoutChange,
}: {
  plan: (menu: ReactNode) => ReactNode
  /** 跨视口共享的属性面板只挂载一次 */
  sharedPanel?: ReactNode
  scene: (menu: ReactNode) => ReactNode
  isEditing: boolean
  feedback?: ReactNode
  /** 属性栏承接当前工具提示，单平面时改在右上角保留只读反馈 */
  feedbackInInspector?: boolean
  selectionActions?: NodeMenu & {
    splitView: NodeActionPolicy['splitView']
    views: readonly ViewMode[]
  }
  snapping?: {
    label?: string
    percentage?: boolean
    mode: PlacementSnappingMode
    step: number
    cycleSnappingMode: () => void
    cycleGridStep: () => void
  } | null
  floorSelection?: FloorSelection
  history?: HistoryCommands
  onLayoutChange?: (next: ViewMode | 'split') => void
}) {
  const [singleView, setSingleView] = useState<ViewMode>('3d')
  const [firstView, setFirstView] = useState<ViewMode>('2d')
  const [split, setSplit] = useState(false)
  const [active, setActive] = useState<ViewMode>()
  const views = { '2d': plan, '3d': scene }
  /* 每次布局更新只解析一次，隐藏视口不创建第二份菜单 */
  const owner =
    selectionActions && resolveActionView(selectionActions, active, split ? undefined : singleView)
  /* view 只接收归属于自己的动作 */
  function menuFor(view: ViewMode) {
    if (!selectionActions || owner?.view !== view) return
    return (
      /* 菜单由对应画布定位，动作只在这一侧挂载 */
      <NodeActionMenu
        menu={{ ...selectionActions, actions: owner.actions }}
        view={view}
        openView={
          /* next 为目标工作视口，分屏无需交换两侧位置 */
          (next) => {
            if (!split) selectView(view, next)
          }
        }
      />
    )
  }
  const primaryView = split ? firstView : singleView

  /* 切换分屏，单视图保留上次选择的模式 */
  function toggleSplit() {
    onLayoutChange?.(split ? singleView : 'split')
    if (!split) setActive(undefined)
    setSplit(
      /* open 是当前分屏状态 */
      (open) => !open,
    )
  }

  /* 将 mode 视口切到 next，分屏时交换两个视口的位置 */
  function selectView(mode: ViewMode, next: ViewMode) {
    if (mode === next) return
    onLayoutChange?.(split ? 'split' : next)
    setActive(next)
    if (split) {
      setFirstView(firstView === mode ? next : mode)
    } else {
      setSingleView(next)
    }
  }

  return (
    <div
      className={`@container/views relative grid min-h-0 min-w-0 grid-cols-1 gap-px bg-border ${
        split ? 'grid-rows-2 md:grid-cols-2 md:grid-rows-1' : 'grid-rows-1'
      }`}
    >
      <div className="absolute top-2 right-2 z-20 flex items-center gap-2 @max-[18rem]/views:flex-col-reverse @max-[18rem]/views:items-end">
        {history && (
          <div
            role="group"
            aria-label="编辑历史"
            className="flex rounded-md border border-border bg-background shadow-sm @max-[14rem]/views:[&>button]:px-0.5"
          >
            {/* 撤销最近一次确认 */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-keyshortcuts="Control+Z Meta+Z"
              title="撤销 (Ctrl / ⌘ Z)"
              disabled={!history.canUndo}
              onClick={/** 与键盘共用手势取消和跳转入口 */ () => history.run('undo')}
            >
              撤销
            </Button>
            {/* 重做上次撤销的确认 */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
              title="重做 (Ctrl / ⌘ Shift Z 或 Ctrl Y)"
              disabled={!history.canRedo}
              onClick={/** 重新应用已撤销的文档快照 */ () => history.run('redo')}
            >
              重做
            </Button>
          </div>
        )}
        {/* 分屏与单视图共用的分屏切换按钮 */}
        <Button
          type="button"
          variant={split ? 'secondary' : 'outline'}
          size="sm"
          aria-pressed={split}
          disabled={isEditing}
          onClick={toggleSplit}
        >
          Split
        </Button>
      </div>
      {/* 两个视口共用一个活动楼层选择器 */}
      {floorSelection && <FloorPicker {...floorSelection} />}
      {/* 状态提示位于日照面板上方，保证吸附模式和冲突原因可见 */}
      <p
        role="status"
        className={`pointer-events-none absolute z-20 w-max max-w-[90%] wrap-anywhere rounded-md border border-border bg-background px-3 py-1.5 text-center text-xs text-foreground shadow-sm empty:sr-only ${
          feedbackInInspector ? 'right-2 top-24' : 'bottom-16 left-1/2 -translate-x-1/2'
        }`}
      >
        {feedbackInInspector && (split || singleView === '3d') ? null : feedback}
      </p>
      {viewModes.map(
        /* 固定挂载 mode 的视口，通过网格顺序调整位置 */
        (mode) => (
          <section
            key={mode}
            data-editor-viewport={mode}
            onPointerEnter={
              /** 只在跨入视口时切换菜单，触控由按下事件接管 */
              (event) => {
                if (split && event.pointerType === 'mouse') setActive(mode)
              }
            }
            onPointerDownCapture={/** 触控和画笔按下时也能选择操作侧 */ () => setActive(mode)}
            onFocusCapture={/* 键盘进入视口时同步菜单归属 */ () => setActive(mode)}
            aria-label={`${mode.toUpperCase()} 视图`}
            hidden={!split && mode !== singleView}
            className={`relative min-h-0 min-w-0 overflow-hidden [container-type:size] ${
              mode === firstView ? 'order-1' : 'order-2'
            } ${
              floorSelection && mode === primaryView
                ? '[--view-tools:5.5rem]'
                : '[--view-tools:3rem]'
            } ${mode === (split ? '3d' : singleView) && snapping ? '[--snap-tools:2.5rem]' : ''}`}
          >
            <div
              role="group"
              aria-label="视图类型"
              className={`absolute left-2 z-10 flex rounded-md border border-border bg-background p-0.5 shadow-sm ${
                floorSelection && mode === primaryView ? 'top-12' : 'top-2'
              }`}
            >
              {viewModes.map(
                /* next 对应按钮选择的视图模式 */
                (next) => (
                  /* 共用按钮切换当前视口类型 */
                  <Button
                    key={next}
                    type="button"
                    size="sm"
                    variant={next === mode ? 'secondary' : 'ghost'}
                    aria-pressed={next === mode}
                    disabled={isEditing}
                    onClick={
                      /* 将当前视口切到按钮的模式 */
                      () => selectView(mode, next)
                    }
                  >
                    {next.toUpperCase()}
                  </Button>
                ),
              )}
            </div>
            {mode === (split ? '3d' : singleView) && snapping && (
              <div
                role="group"
                aria-label={snapping.label ?? '摆放吸附'}
                className={`absolute left-2 z-10 flex items-center gap-1 ${
                  floorSelection && mode === primaryView ? 'top-[5.5rem]' : 'top-12'
                }`}
              >
                {/* 切换当前摆放工具的吸附模式 */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title="切换吸附模式（Shift）"
                  onClick={snapping.cycleSnappingMode}
                >
                  {snapping.percentage && snapping.mode === 'grid'
                    ? '倍率吸附'
                    : snappingLabels[snapping.mode]}
                </Button>
                {snapping.mode === 'grid' && (
                  /* 按操作显示米制间距或缩放倍率步长 */
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={
                      snapping.percentage
                        ? `倍率步长 ${snapping.step * 100}%`
                        : `网格步长 ${snapping.step} 米`
                    }
                    title={snapping.percentage ? '切换倍率步长（Ctrl）' : '切换网格步长（Ctrl）'}
                    onClick={snapping.cycleGridStep}
                  >
                    {snapping.percentage ? `${snapping.step * 100}%` : `${snapping.step} m`}
                  </Button>
                )}
              </div>
            )}
            {views[mode](menuFor(mode))}
          </section>
        ),
      )}
      {sharedPanel}
    </div>
  )
}
