/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */
// 此文件为拖动场地角点的编辑工具，提供轮廓预览、边长标注和合法性校验
import {
  PlanDragHandle,
  PlanOverlay,
  type PlanPoint,
  PlanSurface,
} from "@gl/viewer-web";
import { useState } from "react";

interface BoundaryDraft {
  index: number;
  points: readonly PlanPoint[];
}

interface SiteBoundaryEditorProps {
  boundary: readonly PlanPoint[];
  isBoundaryValid: (points: readonly PlanPoint[]) => boolean;
  onCommit: (points: readonly PlanPoint[]) => void;
}

/*
 * 按 boundary 显示场地和角点手柄，拖动时用草稿绘制轮廓及边长
 * isBoundaryValid 提供领域字段校验，onCommit 由宿主提交正式边界
 */
export function SiteBoundaryEditor({
  boundary,
  isBoundaryValid,
  onCommit,
}: SiteBoundaryEditorProps) {
  const [draft, setDraft] = useState<BoundaryDraft | null>(null);
  const points = draft?.points ?? boundary;
  const valid = draft === null || isBoundaryValid(points);

  /* 从正式边界派生副本，将 index 对应的角点移动到 point */
  function moveCorner(index: number, point: PlanPoint) {
    const candidate = [...boundary];
    candidate[index] = point;
    return candidate;
  }

  /* 丢弃拖动草稿，index 对应的角点在 point 有效且发生变化时交给宿主提交 */
  function finishDrag(index: number, point: PlanPoint | null) {
    setDraft(null);
    const original = boundary[index];
    if (!point || (point[0] === original?.[0] && point[1] === original[1])) {
      return;
    }
    const candidate = moveCorner(index, point);
    if (isBoundaryValid(candidate)) onCommit(candidate);
  }

  return (
    <>
      <PlanSurface
        points={valid ? points : boundary}
        fillColor="#afc1b3"
        edgeColor="#587064"
      />
      {/* 如果相交的化 回退 */}
      {!valid && <PlanSurface points={points} edgeColor="#ad423e" />}
      {points.map(
        /* 按固定角点顺序绑定手柄，草稿位置变化时保持同一个输入元素 */
        (point, index) => (
          <PlanDragHandle
            key={`corner-${index}`}
            point={point}
            label={`拖动场地角点 ${index + 1}`}
            disabled={draft !== null && draft.index !== index}
            onStart={
              /* 用正式轮廓初始化当前角点的拖动草稿 */
              () => setDraft({ index, points: boundary })
            }
            onMove={
              /* 根据移动位置 next 更新当前角点的预览轮廓 */
              (next) => setDraft({ index, points: moveCorner(index, next) })
            }
            onEnd={
              /* 使用释放位置 next 结束当前角点的手势，在editor-web中更新store里面的坐标*/
              (next) => finishDrag(index, next)
            }
          />
        ),
      )}
      {draft?.points.map(
        /* 将边长标注放在当前角点与下一角点的中间，最后一条边闭合回起点 */
        ([x, z], index) => {
          const next = points[(index + 1) % points.length];
          if (!next) return null;
          const [nextX, nextZ] = next;
          const length = Math.hypot(nextX - x, nextZ - z);
          return (
            // 边长的标注位置在当前角点和下一角点的中点，显示两位小数的米单位
            <PlanOverlay
              key={`edge-${index}`}
              point={[(x + nextX) / 2, (z + nextZ) / 2]}
            >
              <span className="rounded bg-[#f3f6f3] px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-[#263f34] shadow-sm select-none">
                {length.toFixed(2)} m
              </span>
            </PlanOverlay>
          );
        },
      )}
    </>
  );
}
