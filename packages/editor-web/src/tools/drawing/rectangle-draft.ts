/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 管理矩形的固定首角和会话内定格结果，移动中的对角始终取自共享光标 */

import type { PlanPoint } from '@gl/viewer-web'

interface RectangleDraft {
  readonly start: PlanPoint | null
  readonly invalid: boolean
  readonly completed: readonly {
    readonly levelId: string
    readonly start: PlanPoint
    readonly end: PlanPoint
  }[]
}

export const emptyRectangleDraft: RectangleDraft = { start: null, invalid: false, completed: [] }

/* 以 draft 的已取点和本次吸附点 point 确定起笔或定格，levelId 标记结果所属楼层 */
export function takeRectanglePoint(
  draft: RectangleDraft,
  levelId: string,
  point: PlanPoint,
): RectangleDraft {
  const { start, completed } = draft
  if (!start) return { start: point, invalid: false, completed }
  if (start[0] === point[0] || start[1] === point[1]) {
    return { start, invalid: true, completed }
  }

  return {
    start: null,
    invalid: false,
    completed: [...completed, { levelId, start, end: point }],
  }
}

/* 只放弃 draft 当前的首角和点击错误，保留各楼层已经定格的矩形 */
export function cancelRectangle(draft: RectangleDraft): RectangleDraft {
  return draft.start ? { ...emptyRectangleDraft, completed: draft.completed } : draft
}
