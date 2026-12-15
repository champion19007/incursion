/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import useSWR from "swr";
import { CalendarDays } from "lucide-react";
import type { TEntity } from "@plane/edge-sync";
import { ChevronDownIcon } from "@plane/propel/icons";
import { CustomMenu, Loader } from "@plane/ui";
import { cn, generateWorkItemLink, renderFormattedDate } from "@plane/utils";
import { onEdgeEvent } from "@/edge";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProject } from "@/hooks/store/use-project";
import { UserService } from "@/services/user.service";
import { isOverdue, type TMyWorkItem } from "./helpers";

const userService = new UserService();

/** Refetches when the synced copy changes one of `entities` (edge backend; a no-op otherwise). */
export const useRefreshOnEdgeChange = (refresh: () => unknown, entities: TEntity[]) =>
  useEffect(
    () =>
      onEdgeEvent((_slug, event) => {
        if (event.type === "change" && event.entities.some((entity) => entities.includes(entity))) void refresh();
      }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the entity list is a constant per caller
    [refresh]
  );

/** Work items assigned to the person, shared by My open work and Upcoming due dates. */
export const useMyWorkItems = (workspaceSlug: string, userId: string | undefined) => {
  const result = useSWR(userId ? ["HOME_MY_WORK_ITEMS", workspaceSlug, userId] : null, async () => {
    // ponytail: one page of 1000; a person with more open work than that sees the first 1000.
    const response = await userService.getUserProfileIssues(workspaceSlug, userId!, {
      assignees: userId,
      per_page: 1000,
      cursor: "1000:0:0",
    });
    return Array.isArray(response?.results) ? (response.results as TMyWorkItem[]) : [];
  });
  useRefreshOnEdgeChange(result.mutate, ["work_item"]);
  return result;
};

type TPanelProps = {
  title: string;
  count?: number;
  action?: React.ReactNode;
  className?: string;
  /** A full-width row of tabs under the header (Activity). */
  tabs?: React.ReactNode;
  children: React.ReactNode;
};

/** A rounded dashboard card: a header row over a body that scrolls once it reaches its height. */
export function Panel({ title, count, action, tabs, className, children }: TPanelProps) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex max-h-[560px] min-h-0 min-w-0 flex-col rounded-[14px] border border-subtle bg-lane",
        className
      )}
    >
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 px-4 pt-2.5">
        <h3 className="flex min-w-0 items-center gap-2 font-heading text-16 font-semibold whitespace-nowrap text-primary">
          <span className="truncate">{title}</span>
          {count !== undefined && (
            <span className="rounded-full border border-subtle bg-surface-1 px-2 py-0.5 text-11 font-semibold text-secondary">
              {count}
            </span>
          )}
        </h3>
        <div className="flex-shrink-0 whitespace-nowrap">{action}</div>
      </div>
      {tabs}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
    </section>
  );
}

export function PanelEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="grid h-full min-h-24 place-items-center px-4 text-center text-13 leading-relaxed text-tertiary">
      {children}
    </p>
  );
}

export function PanelLoader() {
  return (
    <Loader className="flex flex-col gap-2">
      <Loader.Item height="32px" />
      <Loader.Item height="32px" />
      <Loader.Item height="32px" />
    </Loader>
  );
}

type TPanelSelectProps<T extends string> = {
  label: string;
  value: T;
  options: { key: T; label: string }[];
  onChange: (value: T) => void;
};

/** The small filter dropdown in a panel's header. */
export function PanelSelect<T extends string>({ label, value, options, onChange }: TPanelSelectProps<T>) {
  return (
    <CustomMenu
      placement="bottom-end"
      closeOnSelect
      customButton={
        <span
          aria-label={label}
          className="flex items-center gap-1 rounded-md border border-subtle px-2 py-1 text-12 font-medium whitespace-nowrap text-secondary hover:bg-layer-transparent-hover"
        >
          {options.find((option) => option.key === value)?.label}
          <ChevronDownIcon className="size-3 text-tertiary" />
        </span>
      }
    >
      {options.map((option) => (
        <CustomMenu.MenuItem key={option.key} onClick={() => onChange(option.key)} className="text-12">
          {option.label}
        </CustomMenu.MenuItem>
      ))}
    </CustomMenu>
  );
}

type TWorkItemLinkProps = {
  workspaceSlug: string;
  projectId: string | null;
  issueId: string;
  sequenceId: number;
  className?: string;
  children: React.ReactNode;
};

/** Opens the work item in the peek view; a modified click opens its page as usual. */
export const WorkItemLink = observer(function WorkItemLink(props: TWorkItemLinkProps) {
  const { workspaceSlug, projectId, issueId, sequenceId, className, children } = props;
  const { setPeekIssue } = useIssueDetail();
  const { getProjectIdentifierById } = useProject();
  const href = generateWorkItemLink({
    workspaceSlug,
    projectId,
    issueId,
    projectIdentifier: getProjectIdentifierById(projectId),
    sequenceId,
  });
  return (
    <Link
      href={href}
      className={className}
      onClick={(event) => {
        if (!projectId || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        setPeekIssue({ workspaceSlug, projectId, issueId });
      }}
    >
      {children}
    </Link>
  );
});

/** A chip like the due date's, for short text such as an identifier. */
export function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex flex-shrink-0 items-center rounded-full bg-layer-1 px-2 py-0.5 font-code text-[11px] leading-4 font-medium text-secondary">
      {children}
    </span>
  );
}

/** A work item's "PROJ-12". */
export const useIdentifier = () => {
  const { getProjectIdentifierById } = useProject();
  return (item: Pick<TMyWorkItem, "project_id" | "sequence_id">) =>
    `${getProjectIdentifierById(item.project_id) ?? ""}-${item.sequence_id}`;
};

export function DueDateChip({ date }: { date: string | null }) {
  if (!date) return null;
  const overdue = isOverdue(date, new Date());
  return (
    <span
      title={overdue ? "Overdue" : "Due date"}
      className={cn(
        "inline-flex flex-shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-4 font-medium",
        overdue ? "bg-danger-subtle text-danger-primary" : "bg-layer-1 text-secondary"
      )}
    >
      <CalendarDays className="size-3" />
      {renderFormattedDate(date, "MMM d")}
    </span>
  );
}
