/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import type { TNotification } from "@plane/types";
import { Avatar } from "@plane/ui";
import { cn, getFileURL } from "@plane/utils";
import { NotificationContent } from "@/components/workspace-notifications/sidebar/notification-card/content";
import { WorkspaceNotificationService } from "@/services/workspace-notification.service";
import { ACTIVITY_TABS, filterActivity, groupByDay, mergeActivity, type TActivityTab } from "./helpers";
import { Panel, PanelLoader, useRefreshOnEdgeChange, WorkItemLink } from "./shared";

const notificationService = new WorkspaceNotificationService();
const PAGE = 30;

/** "10:33 am", as Shortcut's feed shows the time of day. */
const clockTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();

type TProps = { workspaceSlug: string; userId: string; className?: string; action?: React.ReactNode };

/** Shortcut's My Activity Feed: what happened on the person's work items (their inbox notifications), by day. */
export const MyActivityPanel = observer(function MyActivityPanel({ workspaceSlug, className, action }: TProps) {
  const [tab, setTab] = useState<TActivityTab>("all");
  const [shown, setShown] = useState(PAGE);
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
      title="My Activity Feed"
      className={className}
      action={action}
      tabs={
        <div role="tablist" aria-label="Activity" className="flex gap-1 border-b border-subtle px-3">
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
                "-mb-px border-b-2 px-3 py-2.5 text-13 font-medium transition-colors",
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
      {data &&
        days.map((day) => (
          <div key={day.label} className="mb-4 last:mb-0">
            <h4 className="sticky top-0 z-[1] bg-lane px-2 py-1.5 font-heading text-14 font-semibold text-primary">
              {day.label}
            </h4>
            {day.entries.length === 0 && <p className="px-2 py-1 text-13 text-tertiary">No activity.</p>}
            <ul className="flex flex-col">
              {day.entries.map((entry) => {
                const issue = entry.data?.issue;
                const actor = entry.triggered_by_details;
                return (
                  <li key={entry.id} className="flex gap-3 rounded-[10px] px-2.5 py-2.5 hover:bg-surface-1/80">
                    <Avatar
                      name={actor?.display_name || actor?.first_name}
                      src={getFileURL(actor?.avatar_url ?? "")}
                      size={28}
                      shape="circle"
                      className="flex-shrink-0"
                    />
                    <p className="min-w-0 flex-1 text-13 leading-relaxed break-words text-tertiary">
                      <NotificationContent
                        notification={entry}
                        suffix={
                          issue?.id && (
                            <>
                              {" on "}
                              <WorkItemLink
                                workspaceSlug={workspaceSlug}
                                projectId={entry.project ?? null}
                                issueId={issue.id}
                                sequenceId={issue.sequence_id ?? 0}
                                className="inline font-medium text-primary hover:underline"
                              >
                                {issue.name}
                              </WorkItemLink>
                            </>
                          )
                        }
                      />
                    </p>
                    {entry.created_at && (
                      <time
                        dateTime={entry.created_at}
                        title={new Date(entry.created_at).toLocaleString()}
                        className="flex-shrink-0 pt-0.5 text-12 text-tertiary"
                      >
                        {clockTime(entry.created_at)}
                      </time>
                    )}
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
