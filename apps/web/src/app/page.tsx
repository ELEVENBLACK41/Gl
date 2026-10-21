import { Viewer } from "@gl/viewer-web";

/* 组合网站页面与查看器；三维场景的渲染和视角控制由 viewer-web 提供。 */
export default function Home() {
  return (
    <main className="flex h-dvh min-h-[420px] flex-col bg-[#edf1f4] text-[#26394b]">
      <header className="flex items-center justify-between gap-4 border-b border-[#d6dfe6] bg-white px-5 py-4 sm:px-8">
        <div className="flex items-center gap-4">
          <span className="font-mono text-sm font-semibold tracking-[0.12em]">
            GL SPACE
          </span>
          <span aria-hidden="true" className="h-4 w-px bg-[#d6dfe6]" />
          <h1 className="text-sm font-medium">场景预览</h1>
        </div>
        <span className="text-xs text-[#607587]">透视视图</span>
      </header>

      <section aria-label="三维场景" className="relative min-h-0 flex-1">
        <Viewer />
        <div className="pointer-events-none absolute left-5 top-5 sm:left-8 sm:top-6">
          <p className="text-sm font-medium">立方体</p>
          <p className="mt-1 font-mono text-xs text-[#607587]">1 × 1 × 1 m</p>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#d6dfe6] bg-white px-5 py-3 text-xs text-[#607587] sm:px-8">
        <p>左键拖动旋转 · 滚轮缩放 · 触屏双指缩放</p>
        <p>网格间距 1 m</p>
      </footer>
    </main>
  );
}
