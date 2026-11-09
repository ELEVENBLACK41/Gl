/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

"use client";

import { PanelLeftIcon } from "@gl/ui-web";
import { Button } from "@gl/ui-web/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@gl/ui-web/components/collapsible";
import type { ReactNode } from "react";

/* 组装左侧入口和构件面板，children 是面板内的编辑内容 */
export function EditorSidebar({ children }: { children?: ReactNode }) {
  return (
    <Collapsible asChild defaultOpen>
      <aside
        aria-label="编辑器侧边栏"
        className="flex border-e border-border bg-muted"
      >
        <div className="flex w-13 items-start justify-center pt-1">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="构件面板"
              className="cursor-pointer text-muted-foreground data-[state=open]:bg-foreground/10 data-[state=open]:text-foreground"
            >
              <PanelLeftIcon aria-hidden="true" />
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="w-[min(22vw,25.5rem)] overflow-y-auto border-s border-border">
          {children}
        </CollapsibleContent>
      </aside>
    </Collapsible>
  );
}
