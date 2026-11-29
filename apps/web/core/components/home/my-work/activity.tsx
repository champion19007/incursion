/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import type { TNotification } from "@plane/types";
import { calculateTimeAgo, cn } from "@plane/utils";
import { NotificationContent } from "@/components/workspace-notifications/sidebar/notification-card/content";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { WorkspaceNotificationService } from "@/services/workspace-notification.service";
import { ACTIVITY_TABS, filterActivity, groupByDay, mergeActivity, type TActivityTab } from "./helpers";
import { Panel, PanelEmpty, PanelLoader, useRefreshOnEdgeChange, WorkItemLink } from "./shared";

const notificationService = new WorkspaceNotificationService();
const PAGE = 30;

type TProps = { workspaceSlug: string; userId: string; className?: string };

/** What happened on the person's work items (their inbox notifications), newest first, by day. */
export const MyActivityPanel = observer(function MyActivityPanel({ workspaceSlug, className }: TProps) {
  const [tab, setTab] = useState<TActivityTab>("all");
  const [shown, setShown] = useState(PAGE);
  const { currentWorkspace } = useWorkspace();
  // The inbox lists mentions apart from everything else, so read both and merge them.
  const { data, isLoading, mutate } = useSWR(["HOME_MY_ACTIVITY", workspaceSlug], async () => {
    const [changes, mentions] = await Promise.all(
      [false, true].map((mentioned) =>
        notificationService.fetchNotifications(workspaceSlug, { mentioned, per_page: 100 })
      )
    );
    return mergeActivity<TNotification>(changes?.results ?? [], mentions?.results ?? []);
  });
  useRefreshOnEdgeChange(mutate, ["notification"]);

  const entries = filterActivity<TNotification>(data ?? [], tab);
  const days = groupByDay(entries.slice(0, shown), new Date());

  return (
    <Panel
      title="Activity"
      className={className}
      tabs={
        <div role="tablist" aria-label="Activity" className="flex border-b border-subtle px-2">
          {ACTIVITY_TABS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="tab"
              aria-selected={tab === option.key}
              onClick={() => {
                setTab(option.key);
                setShown(PAGE);
              }}
              className={cn(
                "-mb-px flex-1 border-b-2 px-2 py-2.5 text-12 font-semibold transition-colors",
                tab === option.key
                  ? "border-accent-primary text-primary"
                  : "border-transparent text-tertiary hover:text-secondary"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      }
    >
      {isLoading && <PanelLoader />}
      {data && entries.length === 0 && (
        <PanelEmpty>
          {tab === "mentions"
            ? "No mentions yet."
            : tab === "comments"
              ? "No comments on your work items yet."
              : "No activity on your work items yet."}
        </PanelEmpty>
      )}
      {days.map((day) => (
        <div key={day.label} className="mb-3 last:mb-0">
          <h4 className="sticky top-0 bg-surface-1 px-2 py-1 text-12 font-medium text-tertiary">{day.label}</h4>
          <ul className="flex flex-col gap-1">
            {day.entries.map((entry) => {
              const issue = entry.data?.issue;
              return (
                <li key={entry.id} className="rounded-md px-2 py-1.5 text-13 hover:bg-layer-transparent-hover">
                  <p className="line-clamp-2 break-words">
                    <NotificationContent
                      notification={entry}
                      workspaceId={currentWorkspace?.id ?? ""}
                      workspaceSlug={workspaceSlug}
                      projectId={entry.project ?? ""}
                    />
                  </p>
                  <div className="mt-0.5 flex items-center gap-2 text-12 text-tertiary">
                    {issue?.id && (
                      <WorkItemLink
                        workspaceSlug={workspaceSlug}
                        projectId={entry.project ?? null}
                        issueId={issue.id}
                        sequenceId={issue.sequence_id ?? 0}
                        className="flex min-w-0 gap-1 hover:text-secondary"
                      >
                        <span className="flex-shrink-0 font-medium">
                          {issue.identifier}-{issue.sequence_id}
                        </span>
                        <span className="truncate">{issue.name}</span>
                      </WorkItemLink>
                    )}
                    <span className="ml-auto flex-shrink-0">{calculateTimeAgo(entry.created_at ?? null)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {entries.length > shown && (
        <button
          type="button"
          onClick={() => setShown(shown + PAGE)}
          className="mt-2 w-full rounded-md py-1.5 text-12 font-medium text-accent-primary hover:bg-layer-transparent-hover"
        >
          Show more
        </button>
      )}
    </Panel>
  );
});
