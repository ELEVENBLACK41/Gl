/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 保存独立线段的起点与定格结果，终点候选由共享光标提供 */

import type { PlanPoint } from '@gl/viewer-web'

interface SegmentDraft {
  readonly start: PlanPoint | null
  readonly invalid: boolean
  readonly completed: readonly {
    readonly levelId: string
    readonly start: PlanPoint
    readonly end: PlanPoint
  }[]
}

export const emptySegmentDraft: SegmentDraft = { start: null, invalid: false, completed: [] }

/* 用吸附点 point 开始或完成 draft 中的单段，定格后在 levelId 所属楼层等待新起点 */
export function takeSegmentPoint(
  draft: SegmentDraft,
  levelId: string,
  point: PlanPoint,
): SegmentDraft {
  const { start, completed } = draft
  if (!start) return { start: point, invalid: false, completed }
  if (start[0] === point[0] && start[1] === point[1]) {
    return { start, invalid: true, completed }
  }

  return {
    start: null,
    invalid: false,
    completed: [...completed, { levelId, start, end: point }],
  }
}

/* 放弃 draft 尚未完成的线段，保留此前定格的各段 */
export function cancelSegment(draft: SegmentDraft): SegmentDraft {
  return draft.start ? { ...emptySegmentDraft, completed: draft.completed } : draft
}
