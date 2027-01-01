// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ComponentType } from "react";
import {
  BudgetIcon,
  ComposeIcon,
  CycleIcon,
  DocsIcon,
  HomeIcon,
  InboxIcon,
  IntakeIcon,
  TimelineLayoutIcon,
  ViewsIcon,
  WorkItemsIcon,
  YourWorkIcon,
} from "@incursion/propel/icons";
import type { ISvgIcons } from "@incursion/propel/icons";
import { cn } from "@incursion/utils";
import type { TTool } from "@/lib/project-kinds";

const TOOLS: Record<TTool, { name: string; icon: ComponentType<ISvgIcons> }> = {
  items: { name: "Work items", icon: WorkItemsIcon },
  cycles: { name: "Cycles", icon: CycleIcon },
  views: { name: "Views", icon: ViewsIcon },
  intake: { name: "Intake", icon: IntakeIcon },
  agile: { name: "Agile planning", icon: TimelineLayoutIcon },
  budget: { name: "Budget & costs", icon: BudgetIcon },
};
const PLACES = [
  { key: "home", name: "Home", icon: HomeIcon },
  { key: "inbox", name: "Inbox", icon: InboxIcon },
  { key: "docs", name: "Docs", icon: DocsIcon },
  { key: "your-work", name: "Your work", icon: YourWorkIcon },
];
// Stand-ins until there is real work to show: how wide each card's line of text is.
export const COLUMNS = [
  { name: "Todo", dot: "border-2 border-strong", lines: ["w-4/5", "w-3/5"] },
  { name: "In progress", dot: "bg-warning-primary", lines: ["w-2/3"] },
  { name: "Done", dot: "bg-success-primary", lines: ["w-3/4", "w-1/2"] },
];

type TRow = { id: string; name: string; icon: ComponentType<ISvgIcons>; isOpen?: boolean };
const Row = ({ id, name, icon: Icon, isOpen }: TRow) => (
  <span
    data-demo={id}
    className={cn(
      "flex h-6 items-center gap-2 rounded-md px-1.5 text-secondary",
      isOpen && "bg-layer-transparent-active font-medium text-primary"
    )}
  >
    <Icon className="size-3.5 shrink-0" />
    <span className="truncate">{name}</span>
  </span>
);

const Bar = ({ className }: { className: string }) => (
  <span className={cn("block h-1.5 rounded-full bg-layer-3", className)} />
);

type TSidebar = { workspace: string; project: string; tools: TTool[]; active?: string; className?: string };

/** The app's sidebar in small. `data-demo` names its rows for the pointer in app-demo.tsx. */
export const PreviewSidebar = ({ workspace, project, tools, active = "items", className }: TSidebar) => (
  <div className={cn("flex w-40 shrink-0 flex-col gap-0.5 p-2.5 text-12", className)}>
    <span className="mb-2 flex items-center gap-2 px-1">
      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-accent-primary text-12 font-bold text-on-accent">
        {[...workspace.trim()][0]?.toUpperCase() ?? ""}
      </span>
      <span className="truncate text-13 font-semibold text-primary">{workspace}</span>
    </span>
    <span
      data-demo="new"
      className="mb-1.5 flex h-7 items-center gap-2 rounded-md border border-subtle-1 px-1.5 font-medium text-primary"
    >
      <ComposeIcon className="size-3.5 shrink-0" />
      <span className="truncate">New work item</span>
    </span>
    {PLACES.map(({ key, ...place }) => (
      <Row key={key} id={key} {...place} isOpen={active === key} />
    ))}
    <span className="mt-3 mb-0.5 truncate px-1.5 font-semibold text-primary">{project}</span>
    {tools.map((tool) => (
      <Row key={tool} id={tool} {...TOOLS[tool]} isOpen={active === tool} />
    ))}
  </div>
);

type Props = {
  workspace: string;
  project: string;
  identifier: string;
  tools: TTool[];
  /** Typed so far; stand-ins show while there are none. */
  items?: string[];
  view?: "list" | "kanban";
  className?: string;
};

/** The app in small, filling in as someone names things. A picture of the form's answers, so hidden from screen readers. */
export function AppPreview({ workspace, project, identifier, tools, items, view = "kanban", className }: Props) {
  const numberOf = (index: number) => `${identifier}-${index + 1}`;
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-xl border border-subtle-1 bg-surface-1 text-12 shadow-raised-300 select-none",
        className
      )}
    >
      <div className="flex min-h-0 flex-1">
        <PreviewSidebar workspace={workspace} project={project} tools={tools} className="border-r border-subtle" />
        <div className="min-w-0 flex-1 p-3.5">
          <p className="mb-3 truncate text-13 font-semibold text-primary">Work items</p>
          {view === "kanban" ? (
            <div className="grid grid-cols-3 gap-2.5">
              {COLUMNS.map((column, at) => (
                <div key={column.name} className="min-w-0 space-y-2">
                  <span className="flex items-center gap-1.5 text-11 font-medium text-secondary">
                    <span className={cn("size-2 shrink-0 rounded-full", column.dot)} />
                    <span className="truncate">{column.name}</span>
                  </span>
                  {items?.length
                    ? at === 0 &&
                      items.map((item, index) => (
                        <span key={numberOf(index)} className="block rounded-lg border border-subtle-1 bg-layer-2 p-2">
                          <span className="block truncate text-10 text-tertiary">{numberOf(index)}</span>
                          <span className="mt-0.5 line-clamp-2 leading-4 break-words text-primary">{item}</span>
                        </span>
                      ))
                    : column.lines.map((line) => (
                        <span key={line} className="block space-y-2 rounded-lg border border-subtle-1 bg-layer-2 p-2.5">
                          <Bar className="w-1/3" />
                          <Bar className={line} />
                        </span>
                      ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-subtle border-y border-subtle">
              {(items?.length ? items : ["", "", "", ""]).map((item, index) => (
                <span key={numberOf(index)} className="flex h-8 items-center gap-2.5">
                  <span className="shrink-0 text-10 text-tertiary">{numberOf(index)}</span>
                  <span className={cn("size-2 shrink-0 rounded-full", COLUMNS[0]!.dot)} />
                  {item ? (
                    <span className="truncate text-primary">{item}</span>
                  ) : (
                    <Bar className={index % 2 ? "w-1/3" : "w-1/2"} />
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
