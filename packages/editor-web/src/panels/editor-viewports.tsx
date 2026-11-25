/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */
// 双视口编辑器，支持 2D 平面和 3D 场景的组合布局

'use client'

import { Button } from '@gl/ui-web/components/button'
import { type ReactNode, useState } from 'react'
import type { PlacementSnappingMode } from '../tools/use-node-placement'

const viewModes = ['3d', '2d'] as const
type ViewMode = (typeof viewModes)[number]
const snappingLabels: Record<PlacementSnappingMode, string> = {
  grid: '网格吸附',
  lines: '对齐线',
  off: '关闭吸附',
}

/*
 * 排列 plan 和 scene 两个视口并管理显示模式
 * isEditing 表示场地手势进行中，此时保留当前视口布局
 * feedback 展示当前工具的提示，onLayoutChange 通知工具清除旧布局上的落点
 * snapping 提供活动摆放工具的吸附状态和切换操作
 */
export function EditorViewports({
  plan,
  scene,
  isEditing,
  feedback,
  snapping,
  onLayoutChange,
}: {
  plan: ReactNode
  scene: ReactNode
  isEditing: boolean
  feedback?: string | null
  snapping?: {
    mode: PlacementSnappingMode
    step: number
    cycleSnappingMode: () => void
    cycleGridStep: () => void
  } | null
  onLayoutChange?: () => void
}) {
  const [singleView, setSingleView] = useState<ViewMode>('3d')
  const [firstView, setFirstView] = useState<ViewMode>('2d')
  const [split, setSplit] = useState(false)
  const views = { '2d': plan, '3d': scene }

  /* 切换分屏，单视图保留上次选择的模式 */
  function toggleSplit() {
    onLayoutChange?.()
    setSplit(
      /* open 是当前分屏状态 */
      (open) => !open,
    )
  }

  /* 将 mode 视口切到 next，分屏时交换两个视口的位置 */
  function selectView(mode: ViewMode, next: ViewMode) {
    if (mode === next) return
    onLayoutChange?.()
    if (split) {
      setFirstView(firstView === mode ? next : mode)
    } else {
      setSingleView(next)
    }
  }

  return (
    <div
      className={`relative grid min-h-0 min-w-0 grid-cols-1 gap-px bg-border ${
        split ? 'grid-rows-2 md:grid-cols-2 md:grid-rows-1' : 'grid-rows-1'
      }`}
    >
      <Button
        type="button"
        variant={split ? 'secondary' : 'outline'}
        size="sm"
        aria-pressed={split}
        disabled={isEditing}
        className="absolute top-2 right-2 z-20"
        onClick={toggleSplit}
      >
        Split
      </Button>
      <p
        role="status"
        className="pointer-events-none absolute bottom-3 left-1/2 z-20 w-max max-w-[90%] -translate-x-1/2 wrap-anywhere rounded-md border border-border bg-background px-3 py-1.5 text-center text-xs text-foreground shadow-sm empty:sr-only"
      >
        {feedback}
      </p>
      {viewModes.map(
        /* 固定挂载 mode 的视口，通过网格顺序调整位置 */
        (mode) => (
          <section
            key={mode}
            aria-label={`${mode.toUpperCase()} 视图`}
            hidden={!split && mode !== singleView}
            className={`relative min-h-0 min-w-0 overflow-hidden ${
              mode === firstView ? 'order-1' : 'order-2'
            }`}
          >
            <div
              role="group"
              aria-label="视图类型"
              className="absolute top-2 left-2 z-10 flex rounded-md border border-border bg-background p-0.5 shadow-sm"
            >
              {viewModes.map(
                /* next 对应按钮选择的视图模式 */
                (next) => (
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
            {mode === '3d' && snapping && (
              <div
                role="group"
                aria-label="摆放吸附"
                className="absolute top-12 left-2 z-10 flex items-center gap-1"
              >
                {/* 切换当前摆放工具的吸附模式 */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title="切换吸附模式（Shift）"
                  onClick={snapping.cycleSnappingMode}
                >
                  {snappingLabels[snapping.mode]}
                </Button>
                {snapping.mode === 'grid' && (
                  /* 切换网格步长并显示当前间距 */
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`网格步长 ${snapping.step} 米`}
                    title="切换网格步长（Ctrl）"
                    onClick={snapping.cycleGridStep}
                  >
                    {snapping.step} m
                  </Button>
                )}
              </div>
            )}
            {views[mode]}
          </section>
        ),
      )}
    </div>
  )
}
