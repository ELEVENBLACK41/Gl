/** 在独立副本中把旧 Box 尺寸迁为 Block 拓扑，不写入场景 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { SceneDocument } from '@gl/core/schema'
import { z } from 'zod'
import { BoxNodeSchema } from './box-schema.js'
import { type BlockNode, BlockNodeSchema } from './schema.js'
import { createBoxTopology } from './topology.js'

type MigratedBlock = BlockNode & Record<string, unknown>

/* field 指向当前节点内的冲突字段，message 说明无法迁移的原因 */
function rejectMigration(field: string, message: string) {
  return {
    success: false as const,
    error: new z.ZodError([{ code: 'custom', path: [field], message }]),
  }
}

/* input 是从场景 JSON 读取的单个节点，保留扩展字段，文档关系由宿主组装后统一校验 */
export function migrateBoxNode(
  input: Readonly<Record<string, unknown>>,
): { success: true; data: MigratedBlock } | { success: false; error: z.ZodError } {
  if (Object.hasOwn(input, 'blockVersion')) {
    const checked = BlockNodeSchema.safeParse(input)
    if (!checked.success) return checked
    return { success: true, data: structuredClone({ ...input, ...checked.data }) }
  }
  if (Object.hasOwn(input, 'topology'))
    return rejectMigration('blockVersion', '拓扑数据缺少 Block 版本')

  const legacy = BoxNodeSchema.safeParse(input)
  if (!legacy.success) return legacy
  const { size, ...fields } = { ...input, ...legacy.data }
  try {
    const topology = createBoxTopology(size)
    const blockVersion = BlockNodeSchema.shape.blockVersion.value
    return { success: true, data: structuredClone({ ...fields, blockVersion, topology }) }
  } catch (error) {
    if (error instanceof RangeError) return rejectMigration('size', error.message)
    throw error
  }
}

/* document 是宿主待加载的场景，只替换无版本的旧节点，新版交由 Store 统一校验 */
export function migrateBoxNodes(document: SceneDocument): SceneDocument {
  /* 缺失或损坏的索引交给 core 报告文档结构错误 */
  if (!document?.nodes || typeof document.nodes !== 'object' || Array.isArray(document.nodes))
    return document
  let nodes: SceneDocument['nodes'] | undefined
  for (const [id, node] of Object.entries(document.nodes)) {
    if (node?.type !== BlockNodeSchema.shape.type.value || Object.hasOwn(node, 'blockVersion'))
      continue
    const result = migrateBoxNode(node)
    if (!result.success) {
      throw new z.ZodError(
        result.error.issues.map(
          /* issue 从节点内路径补齐为原文档路径 */
          (issue) => ({ ...issue, path: ['nodes', id, ...issue.path] }),
        ),
      )
    }
    nodes ??= { ...document.nodes }
    nodes[id] = result.data
  }
  return nodes ? { ...document, nodes } : document
}
