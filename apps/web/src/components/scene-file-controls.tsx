/** 在 Build 面板手动下载场景，文件通过校验并确认后才交给宿主 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import type { NodeRegistry } from '@gl/core'
import { Button } from '@gl/ui-web/components/button'
import { type ChangeEvent, useRef, useState } from 'react'
import { openSceneFile, sceneFileError, serializeSceneFile } from '@/lib/scene-file'

type SceneStore = ReturnType<typeof openSceneFile>

/** store 提供点击时的正式快照，registry 校验导入数据，onOpen 接收独立的新文档 */
export function SceneFileControls({
  store,
  registry,
  onOpen,
}: {
  store: SceneStore
  registry: NodeRegistry
  onOpen: (next: SceneStore) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')

  /** 只在点击时序列化，浏览器接管下载后释放临时地址 */
  function download() {
    setError('')
    try {
      const blob = new Blob([serializeSceneFile(store.getState())], { type: 'application/json' })
      const link = document.createElement('a')
      link.download = 'gl-scene.json'
      link.href = URL.createObjectURL(blob)
      link.click()
      setTimeout(/** 延迟到下载启动后释放 */ () => URL.revokeObjectURL(link.href), 1000)
    } catch {
      setError('导出失败，请重试')
    }
  }

  /** event 提供用户选择的文件，面板关闭后丢弃未完成的读取 */
  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setReading(true)
    setError('')
    try {
      const text = await file.text()
      if (!input.current) return
      const next = openSceneFile(text, registry)
      if (
        window.confirm(
          `导入「${file.name}」将替换当前场景并清空撤销和重做历史。未导出的修改将丢失，继续导入吗？`,
        )
      )
        onOpen(next)
    } catch (cause) {
      setError(`导入失败 · ${sceneFileError(cause)}`)
    } finally {
      setReading(false)
    }
  }

  return (
    <section aria-label="场景文件" className="mt-4 border-t border-border pt-3">
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">场景文件</h3>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="flex-1 px-2"
          disabled={reading}
          onClick={/** 由用户点击打开本地文件选择器 */ () => input.current?.click()}
        >
          {reading ? '读取中…' : '导入 JSON'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="flex-1 px-2"
          onClick={download}
        >
          导出 JSON
        </Button>
        <input hidden ref={input} type="file" accept=".json,application/json" onChange={readFile} />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs break-all text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}
