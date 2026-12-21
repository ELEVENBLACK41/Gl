/** 读写正式场景 JSON，复用节点迁移和 Store 的完整文档校验 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { createSceneStore, type NodeRegistry, type SceneSnapshot } from '@gl/core'
import { SceneDocumentSchema } from '@gl/core/schema'
import { migrateBoxNodes } from '@gl/nodes'

/** snapshot 仅包含已确认的文档，不携带历史、工具草稿和视口状态 */
export function serializeSceneFile(snapshot: SceneSnapshot) {
  return JSON.stringify(snapshot)
}

/** text 是原始文件内容，registry 提供宿主当前支持的构件与建筑约束 */
export function openSceneFile(text: string, registry: NodeRegistry) {
  const document = JSON.parse(text)
  if (!SceneDocumentSchema.shape.schemaVersion.safeParse(document?.schemaVersion).success)
    throw new Error('缺少场景版本或版本不受支持')
  return createSceneStore(migrateBoxNodes(document), registry)
}

/** error 来自文件读取、JSON 解析或文档校验，只显示首个问题及其字段位置 */
export function sceneFileError(error: unknown) {
  if (error instanceof SyntaxError) return 'JSON 格式错误，请检查文件内容'
  if (error instanceof DOMException) return '无法读取文件，请重新选择'
  if (error instanceof Error && 'issues' in error && Array.isArray(error.issues)) {
    const issue = error.issues[0]
    if (issue) return [issue.path.join('.'), issue.message].filter(Boolean).join(' · ')
  }
  return error instanceof Error ? error.message : '无法加载场景'
}
