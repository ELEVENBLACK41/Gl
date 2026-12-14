/** 提供编辑器首页入口 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import Link from 'next/link'

/* 渲染进入编辑器的首页入口 */
export default function Home() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-(--editor-shell-bg)">
      {/* 进入当前编辑会话 */}
      <Link
        className="rounded-md bg-(--editor-shell-fg) px-5 py-3 font-medium text-(--editor-entry-fg)"
        href="/editor"
      >
        进入编辑器
      </Link>
    </main>
  )
}
