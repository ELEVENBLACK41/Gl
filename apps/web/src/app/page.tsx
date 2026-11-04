/* 最后修改时间：2026-11-04；Edit By 性感蟑螂-Sliye */

import Link from "next/link";

/* 渲染进入编辑器的首页入口 */
export default function Home() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#edf1f4]">
      <Link
        className="rounded-md bg-[#26394b] px-5 py-3 font-medium text-white"
        href="/editor"
      >
        进入编辑器
      </Link>
    </main>
  );
}
