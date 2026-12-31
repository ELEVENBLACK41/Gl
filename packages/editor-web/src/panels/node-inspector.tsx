/** 选中构件共用的属性侧栏，字段和编辑内容由宿主提供 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { ChevronDownIcon, XIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@gl/ui-web/components/collapsible'
import { Fragment, type ReactNode, useState } from 'react'

/** title 是分组标题，action 为同行操作，children 是独立编辑行，fields 按原顺序显示读数或原位编辑控件 */
export function NodePropertyGroup({
  title,
  action,
  fields,
  children,
}: {
  title: string
  action?: ReactNode
  fields: Record<string, ReactNode>
  children?: ReactNode
}) {
  return (
    <section className="border-t border-border p-3">
      <h3 className="mb-3 flex justify-between font-medium">
        {title}
        {action}
        {!action && !children && Object.values(fields).every(/** 字符串为只读量测 */ (value) => typeof value === 'string') && (
          <span className="text-muted-foreground">只读</span>
        )}
      </h3>
      {children}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-3 text-muted-foreground">
        {Object.entries(fields).map(
          /** label 在组内唯一，value 允许较长的节点标识换行 */
          ([label, value]) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd className="text-right font-mono text-popover-foreground [overflow-wrap:anywhere]">
                {value}
              </dd>
            </Fragment>
          ),
        )}
      </dl>
    </section>
  )
}

/** node 是正式节点，title 和 children 提供专属信息，keepOpen 在编辑时显示反馈，onClose 交由会话清选 */
export function NodeInspector({
  node,
  title = '构件',
  keepOpen = false,
  children,
  onClose,
}: {
  node: { readonly id: string; readonly type: string }
  title?: ReactNode
  keepOpen?: boolean
  children?: ReactNode
  onClose: () => void
}) {
  const [open, setOpen] = useState(true)
  const customTitle = typeof title !== 'string'
  return (
    <aside
      aria-label="构件属性"
      data-inspector-node-id={node.id}
      className={`absolute right-2 top-[calc(var(--view-tools,3rem)+var(--snap-tools,0rem))] max-h-[calc(100%-var(--view-tools,3rem)-var(--snap-tools,0rem)-4rem)] max-w-[calc(100%-1rem)] rounded-2xl border border-border bg-popover/95 text-xs text-popover-foreground shadow-lg backdrop-blur-md ${customTitle ? 'z-10 w-80 @max-[18rem]/views:[--view-tools:5.5rem]' : 'z-1 w-64 overflow-y-auto @max-[36rem]:w-52'}`}
    >
      <Collapsible open={keepOpen || open} onOpenChange={setOpen}>
        <header className={`flex items-center gap-1 ${customTitle ? 'p-3' : 'p-2'}`}>
          {customTitle ? title : (
            <>
              <span
                aria-hidden="true"
                className="mx-1.5 h-2.5 w-3 -skew-y-12 rounded-xs bg-[var(--editor-inspector-accent)]"
              />
              <h2 className="mr-auto font-semibold">{title}</h2>
            </>
          )}
          <CollapsibleTrigger asChild disabled={keepOpen}>
            <Button
              variant="secondary"
              size="icon"
              className="size-7"
              aria-label={keepOpen || open ? '折叠构件属性' : '展开构件属性'}
            >
              {/* 属性面板折叠指示 */}
              <ChevronDownIcon aria-hidden="true" className={keepOpen || open ? 'rotate-180' : undefined} />
            </Button>
          </CollapsibleTrigger>
          <Button
            variant="secondary"
            size="icon"
            className="size-7"
            aria-label="关闭构件属性"
            onClick={onClose}
          >
            {/* 关闭并清除选择 */}
            <XIcon aria-hidden="true" />
          </Button>
        </header>
        <CollapsibleContent>
          {children ?? (
            /** 未提供专属属性的构件仍可查看稳定身份 */
            <NodePropertyGroup title="基本信息" fields={{ 类型: node.type, ID: node.id }} />
          )}
        </CollapsibleContent>
      </Collapsible>
    </aside>
  )
}
