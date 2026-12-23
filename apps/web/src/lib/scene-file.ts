/** 读写正式场景 JSON，复用节点迁移和 Store 的完整文档校验 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import { wallDefinition } from '@gl/architecture'
import { createSceneStore, type NodeRegistry, type SceneSnapshot } from '@gl/core'
import { type SceneDocument, SceneDocumentSchema } from '@gl/core/schema'
import { migrateBoxNodes } from '@gl/nodes'

/** snapshot 仅包含已确认的文档，不携带历史、工具草稿和视口状态 */
export function serializeSceneFile(snapshot: SceneSnapshot) {
  return JSON.stringify(snapshot)
}

/** document 为待加载的场景，先识别版本再迁移，registry 负责在独立 Store 中完整校验 */
export function loadSceneDocument(
  document: SceneDocument | (Omit<SceneDocument, 'schemaVersion'> & { schemaVersion: 1 }),
  registry: NodeRegistry,
) {
  const schemaVersion = SceneDocumentSchema.shape.schemaVersion.value
  if (document?.schemaVersion !== 1 && document?.schemaVersion !== schemaVersion)
    throw new Error('缺少场景版本或版本不受支持')
  if (document.schemaVersion === 1) {
    /* v1 墙没有弓高语义，同名扩展即使为零也不能在升级时占用 */
    for (const [id, node] of Object.entries(document.nodes ?? {})) {
      if (node?.type === wallDefinition.type && Object.hasOwn(node, 'curveOffset'))
        throw new Error(`nodes.${id}.curveOffset · v1 墙体扩展字段与弓高冲突，请先重命名该字段`)
    }
  }
  return createSceneStore(migrateBoxNodes({ ...document, schemaVersion }), registry)
}

/** text 是原始文件内容，registry 提供宿主当前支持的构件与建筑约束 */
export function openSceneFile(text: string, registry: NodeRegistry) {
  return loadSceneDocument(JSON.parse(text), registry)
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
