/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

import { useFrame, useThree } from "@react-three/fiber";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { Plane, Raycaster, Vector2, Vector3 } from "three";
import type { PlanPoint } from "../renderers/plan-surface";

const plan = new Plane(new Vector3(0, 1, 0), 0);

interface PlanOverlayProps {
  point: PlanPoint;
  interactive?: boolean;
  children: ReactNode;
}

/* 将 children 锚定到 XZ 平面的 point，interactive 指定浮层是否接收输入 */
export function PlanOverlay({
  point: [x, z],
  interactive = false,
  children,
}: PlanOverlayProps) {
  const canvas = useThree(
    /* 只订阅浮层所属的画布 */
    (state) => state.gl.domElement,
  );
  const invalidate = useThree(
    /* 读取按需刷新视口的入口 */
    (state) => state.invalidate,
  );
  const overlay = useRef<{ element: HTMLDivElement; root: Root } | null>(null);
  const projected = useMemo(
    /* 复用保存屏幕投影结果的向量 */
    () => new Vector3(),
    [],
  );

  useLayoutEffect(
    /* 将浮层挂在当前画布容器内，避免受其他视口的尺寸和状态影响 */
    () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const element = document.createElement("div");
      element.style.cssText = "position:absolute;top:0;left:0;display:none";
      const root = createRoot(element);
      parent.appendChild(element);
      overlay.current = { element, root };

      /* 先移除元素，等待 R3F 的当前提交结束后再卸载 DOM 根 */
      return () => {
        overlay.current = null;
        element.remove();
        queueMicrotask(
          /* 避免在另一个 React 渲染器提交期间同步卸载 */
          () => root.unmount(),
        );
      };
    },
    [canvas],
  );

  useLayoutEffect(
    /* 更新浮层内容，并在按需渲染模式下刷新锚点位置 */
    () => {
      const current = overlay.current;
      if (!current) return;
      current.element.style.pointerEvents = interactive ? "auto" : "none";
      current.element.style.zIndex = interactive ? "2" : "1";
      current.root.render(children);
      invalidate();
    },
    [canvas, children, interactive, invalidate, x, z],
  );

  useFrame(
    /* 根据当前 camera 和画布 size 将 XZ 锚点投影到浮层位置 */
    ({ camera, size }) => {
      const element = overlay.current?.element;
      if (!element) return;
      camera.updateMatrixWorld();
      projected.set(x, 0.025, z).project(camera);
      const visible = projected.z >= -1 && projected.z <= 1;
      const screenX = ((projected.x + 1) * size.width) / 2;
      const screenY = ((1 - projected.y) * size.height) / 2;
      element.style.display = visible ? "" : "none";
      element.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) translate(-50%, -50%)`;
    },
  );

  return null;
}

interface PlanDragHandleProps {
  point: PlanPoint;
  label: string;
  disabled: boolean;
  onStart: () => void;
  onMove: (point: PlanPoint) => void;
  onEnd: (point: PlanPoint | null) => void;
}

/*
 * 在 point 处显示以 label 命名的拖动手柄，disabled 用于让出输入
 * onStart 和 onMove 提供预览事件，onEnd 提供释放坐标，取消时传 null
 */
export function PlanDragHandle({
  point,
  label,
  disabled,
  onStart,
  onMove,
  onEnd,
}: PlanDragHandleProps) {
  const get = useThree(
    /* 在手势事件中读取画布状态，避免为相机变化重新渲染手柄 */
    (state) => state.get,
  );
  const raycaster = useMemo(
    /* 为当前手柄复用从相机投向地面的射线 */
    () => new Raycaster(),
    [],
  );
  const releaseDrag = useRef<(() => void) | null>(null);

  useEffect(
    /* 卸载时清理当前手势的监听并归还相机控制权 */
    () => () => releaseDrag.current?.(),
    [],
  );

  /* 以 event 的屏幕坐标投射到场地基准面，得到米制坐标 */
  function projectPointer(event: Pick<PointerEvent, "clientX" | "clientY">) {
    const { gl, camera } = get();
    const rect = gl.domElement.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = 1 - ((event.clientY - rect.top) / rect.height) * 2;
    raycaster.setFromCamera(new Vector2(x, y), camera);
    return raycaster.ray.intersectPlane(plan, new Vector3());
  }

  /* 捕获 event 对应的主指针，拖动期间由手柄独占输入 */
  function startDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || releaseDrag.current) return;
    const start = projectPointer(event);
    if (!start) return;
    const { x: startX, z: startZ } = start;

    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    handle.setPointerCapture(pointerId);

    const { controls } = get();
    const cameraControls = controls && "enabled" in controls ? controls : null;
    const controlsWereEnabled = cameraControls?.enabled;
    if (cameraControls) cameraControls.enabled = false;

    const listeners = new AbortController();
    const { signal } = listeners;

    /* 清理本次手势的监听和捕获，恢复相机的原始状态 */
    function release() {
      listeners.abort();
      releaseDrag.current = null;
      if (handle.hasPointerCapture(pointerId)) {
        handle.releasePointerCapture(pointerId);
      }
      if (cameraControls) cameraControls.enabled = controlsWereEnabled;
    }

    /* 根据当前 event 和按下点之间的位移计算手柄位置，保留抓取偏移 */
    function candidateAt(event: PointerEvent): PlanPoint | null {
      const hit = projectPointer(event);
      return hit && [point[0] + (hit.x - startX), point[1] + (hit.z - startZ)];
    }

    /* 只将当前指针 event 对应的有效平面坐标送给预览 */
    function move(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      event.stopPropagation();
      const candidate = candidateAt(event);
      if (candidate) onMove(candidate);
    }

    /* 用释放 event 的位置结束手势，避免采用尚未渲染的上一帧坐标 */
    function finish(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      event.stopPropagation();
      const candidate = candidateAt(event);
      release();
      onEnd(candidate);
    }

    /* 取消手势，通知编辑层清除草稿 */
    function cancel() {
      release();
      onEnd(null);
    }

    /* 仅在本手势的指针 event 被系统取消或丢失捕获时清理 */
    function cancelPointer(event: PointerEvent) {
      if (event.pointerId === pointerId) cancel();
    }

    /* 在拖动期间消费 event 中的 Esc，允许用户撤回本次操作 */
    function cancelOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      cancel();
    }

    releaseDrag.current = release;
    handle.addEventListener("pointermove", move, { signal });
    handle.addEventListener("pointerup", finish, { signal });
    handle.addEventListener("pointercancel", cancelPointer, { signal });
    handle.addEventListener("lostpointercapture", cancelPointer, { signal });
    window.addEventListener("keydown", cancelOnEscape, { signal });
    window.addEventListener("blur", cancel, { signal });
    onStart();
  }

  return (
    <PlanOverlay point={point} interactive>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        className="grid size-8 touch-none cursor-grab place-items-center rounded-full outline-[#315c4c] active:cursor-grabbing disabled:cursor-default"
        onPointerDown={startDrag}
      >
        <span className="size-3.5 rounded-full border-2 border-white bg-[#315c4c] shadow-sm" />
      </button>
    </PlanOverlay>
  );
}
