/** 在独立副本中把旧 Box 尺寸迁为 Block 拓扑，不写入场景 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { z } from 'zod'
import { type BoxNode, BoxNodeSchema } from './schema.js'
import { type BlockTopology, createBoxTopology } from './topology.js'
import { validateBlockPrism } from './validate-block-prism.js'

/* 构件版本独立于文档版本，旧 Box 没有版本字段 */
const blockVersion = 1
const placementFields = BoxNodeSchema.omit({ size: true })
const legacyDimensions = BoxNodeSchema.pick({ size: true })

type MigratedBlock = Omit<BoxNode, 'size'> & {
  blockVersion: typeof blockVersion
  topology: BlockTopology
} & Record<string, unknown>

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
  const fields = placementFields.safeParse(input)
  if (!fields.success) return fields

  const { size, ...stored } = input
  let topology: BlockTopology
  if (Object.hasOwn(input, 'blockVersion')) {
    if (input.blockVersion !== blockVersion)
      return rejectMigration('blockVersion', '不支持的 Block 数据版本')
    if (Object.hasOwn(input, 'size')) return rejectMigration('size', '拓扑版本不能同时保存尺寸')

    const checked = validateBlockPrism(input.topology)
    if (!checked.success) {
      const issues = checked.error.issues.map(
        /* issue 的路径相对拓扑根，返回时补齐节点内的字段名 */
        (issue) => ({ ...issue, path: ['topology', ...issue.path] }),
      )
      return { success: false, error: new z.ZodError(issues) }
    }
    /* 已校验的原数据还可能带有面或顶点的扩展字段，保留它们供后续文档校验 */
    topology = input.topology as BlockTopology
  } else {
    if (Object.hasOwn(input, 'topology'))
      return rejectMigration('blockVersion', '拓扑数据缺少 Block 版本')
    const dimensions = legacyDimensions.safeParse({ size })
    if (!dimensions.success) return dimensions
    try {
      topology = createBoxTopology(dimensions.data.size)
    } catch (error) {
      if (error instanceof RangeError) return rejectMigration('size', error.message)
      throw error
    }
  }

  return {
    success: true,
    data: structuredClone({ ...stored, ...fields.data, blockVersion, topology }),
  }
}
