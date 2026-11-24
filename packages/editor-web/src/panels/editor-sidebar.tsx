/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */
// 编辑器的侧边栏
"use client";

import { HammerIcon, PanelLeftIcon, XIcon } from "@gl/ui-web";
import { Button } from "@gl/ui-web/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@gl/ui-web/components/collapsible";
import { type ReactNode, useRef } from "react";

/* 组装左侧入口和构件面板，children 是面板内的编辑内容 */
export function EditorSidebar({ children }: { children?: ReactNode }) {
  const buildTriggerRef = useRef<HTMLButtonElement>(null);

  /* 从面板内关闭时，将键盘焦点交还给可重新打开面板的 Build 入口 */
  function focusBuildTrigger() {
    buildTriggerRef.current?.focus();
  }

  return (
    <>
      {/* 左侧入口和右侧内容共享面板的展开状态 */}
      <Collapsible asChild defaultOpen>
        <aside
          aria-label="编辑器侧边栏"
          className="flex min-h-0 shrink-0 border-e border-border bg-background text-foreground"
        >
          <nav
            aria-label="编辑器面板"
            className="flex w-12 shrink-0 flex-col gap-2 px-1.5 pt-2 sm:w-36 sm:px-2 lg:w-40"
          >
            {/* 顶部折叠入口 */}
            <CollapsibleTrigger asChild>
              {/* 侧栏折叠按钮 */}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="构件面板"
                className="cursor-pointer text-muted-foreground"
              >
                {/* 侧栏折叠图标 */}
                <PanelLeftIcon aria-hidden="true" />
              </Button>
            </CollapsibleTrigger>
            {/* Build 面板的入口 */}
            <CollapsibleTrigger asChild>
              {/* 高亮当前展开的 Build 入口，窄屏保留图标 */}
              <Button
                ref={buildTriggerRef}
                type="button"
                variant="ghost"
                className="w-full cursor-pointer px-0 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground sm:justify-start sm:px-3"
              >
                {/* 构件工具图标 */}
                <HammerIcon aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Build</span>
              </Button>
            </CollapsibleTrigger>
          </nav>
          {/* Build 内容面板，构件卡片由宿主提供 */}
          <CollapsibleContent
            role="region"
            aria-label="Build"
            className="w-26 overflow-y-auto border-s border-border bg-card text-card-foreground sm:w-52 lg:w-64 xl:w-72 2xl:w-75"
          >
            <header className="flex h-12 items-center justify-between gap-2 border-b border-border px-2 sm:px-3">
              <h2 className="text-sm font-semibold">Build</h2>
              {/* 面板标题栏的关闭入口 */}
              <CollapsibleTrigger asChild>
                {/* 关闭后将焦点送回左侧 Build 入口 */}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="关闭 Build 面板"
                  className="size-7 shrink-0 cursor-pointer text-muted-foreground"
                  onClick={focusBuildTrigger}
                >
                  {/* 关闭面板图标 */}
                  <XIcon aria-hidden="true" />
                </Button>
              </CollapsibleTrigger>
            </header>
            <div className="p-2 sm:p-3">{children}</div>
          </CollapsibleContent>
        </aside>
      </Collapsible>
    </>
  );
}
