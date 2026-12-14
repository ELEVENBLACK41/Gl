/** 生成默认场景并挂载编辑器 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { createDefaultScene } from '@gl/nodes'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EditorSession } from '@/components/editor-session'
import { createEditorSceneRegistry } from '@/lib/scene-registry'

/* 在请求时生成并校验默认场景，将文档交给客户端编辑会话 */
async function DefaultSceneViewer() {
  await connection()

  const scene = createDefaultScene(createEditorSceneRegistry())
  // console.log("DefaultSceneViewer scene:", scene);
  if (!scene.success) {
    throw new Error('无法创建默认场景', { cause: scene.error })
  }
  // 将初始场景数据传递给客户端编辑会话
  return <EditorSession initialDocument={scene.data} />
}

/* 挂载全屏编辑页，等待初始场景就绪后显示画布 */
export default function EditorPage() {
  return (
    <main className="flex h-dvh min-h-[420px] flex-col bg-(--editor-shell-bg) text-(--editor-shell-fg)">
      {/* 等待默认场景初始化 */}
      <Suspense fallback={<p className="p-4">正在创建场景…</p>}>
        {/* 挂载默认场景 */}
        <DefaultSceneViewer />
      </Suspense>
    </main>
  )
}
