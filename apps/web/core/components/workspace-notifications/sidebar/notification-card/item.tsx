/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { Clock } from "lucide-react";
import { Avatar } from "@incursion/ui";
import {
  cn,
  calculateTimeAgo,
  calculateTimeAgoShort,
  renderFormattedDate,
  renderFormattedTime,
  getFileURL,
} from "@incursion/utils";
// hooks
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
import { useNotification } from "@/hooks/store/notifications/use-notification";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useWorkspace } from "@/hooks/store/use-workspace";
// local imports
import { NotificationContent } from "./content";
import { NotificationOption } from "./options";

type TNotificationItem = {
  workspaceSlug: string;
  notificationId: string;
};

export const NotificationItem = observer(function NotificationItem(props: TNotificationItem) {
  const { workspaceSlug, notificationId } = props;
  // hooks
  const { currentSelectedNotificationId, setCurrentSelectedNotificationId } = useWorkspaceNotifications();
  const { asJson: notification, markNotificationAsRead } = useNotification(notificationId);
  const { getIsIssuePeeked, setPeekIssue } = useIssueDetail();
  const { getWorkspaceBySlug } = useWorkspace();
  // states
  const [isSnoozeStateModalOpen, setIsSnoozeStateModalOpen] = useState(false);
  const [customSnoozeModal, setCustomSnoozeModal] = useState(false);

  // derived values
  const projectId = notification?.project || undefined;
  const issueId = notification?.data?.issue?.id || undefined;
  const workspace = getWorkspaceBySlug(workspaceSlug);

  const notificationField = notification?.data?.issue_activity.field || undefined;
  const notificationTriggeredBy = notification.triggered_by_details || undefined;

  const isUnread = !notification.read_at;
  const reference = `${notification.data?.issue?.identifier}-${notification.data?.issue?.sequence_id}`;

  const handleNotificationIssuePeekOverview = async () => {
    if (workspaceSlug && projectId && issueId && !isSnoozeStateModalOpen && !customSnoozeModal) {
      setPeekIssue(undefined);
      setCurrentSelectedNotificationId(notificationId);

      // make the notification as read
      if (isUnread) {
        try {
          await markNotificationAsRead(workspaceSlug);
        } catch (error) {
          console.error(error);
        }
      }

      if (notification?.is_inbox_issue === false) {
        if (!getIsIssuePeeked(issueId)) {
          setPeekIssue({ workspaceSlug, projectId, issueId });
        }
      }
    }
  };

  if (!workspaceSlug || !notificationId || !notification?.id || !notificationField || !workspace?.id || !projectId)
    return <></>;

  return (
    <div
      className={cn(
        "group relative flex gap-3 border-b border-subtle py-3 pr-4 pl-6 transition-colors hover:bg-layer-1-hover",
        currentSelectedNotificationId === notification.id && "bg-layer-1"
      )}
    >
      {/* The whole row opens the message; its small buttons sit above this one. */}
      <button
        type="button"
        aria-label={`${isUnread ? "Unread: " : ""}${reference} ${notification.data?.issue?.name ?? ""}`}
        aria-current={currentSelectedNotificationId === notification.id || undefined}
        className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-strong"
        onClick={() => void handleNotificationIssuePeekOverview()}
      />
      {isUnread && <span className="absolute top-6 left-2.5 size-1.5 rounded-full bg-accent-primary" />}

      <Avatar
        name={notificationTriggeredBy?.display_name || notificationTriggeredBy?.first_name}
        src={getFileURL(notificationTriggeredBy?.avatar_url ?? "")}
        size={32}
        shape="circle"
        className="shrink-0 bg-layer-1 text-body-xs-medium"
      />

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex h-5 items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-13",
              isUnread ? "font-semibold text-primary" : "text-secondary"
            )}
          >
            {notification.data?.issue?.name}
          </span>
          <NotificationOption
            workspaceSlug={workspaceSlug}
            notificationId={notification.id}
            isSnoozeStateModalOpen={isSnoozeStateModalOpen}
            setIsSnoozeStateModalOpen={setIsSnoozeStateModalOpen}
            customSnoozeModal={customSnoozeModal}
            setCustomSnoozeModal={setCustomSnoozeModal}
          />
          <span
            className="shrink-0 text-12 text-tertiary group-focus-within:hidden group-hover:hidden"
            title={calculateTimeAgo(notification.created_at ?? null)}
          >
            {calculateTimeAgoShort(notification.created_at ?? null)}
          </span>
        </div>
        <p className="line-clamp-2 text-13 break-words text-secondary">
          <NotificationContent notification={notification} />
        </p>
        <p className="flex items-center gap-1 text-12 text-tertiary">
          {reference}
          {notification.snoozed_till && (
            <>
              <Clock className="ml-1 size-3" />
              Until {renderFormattedDate(notification.snoozed_till)},{" "}
              {renderFormattedTime(notification.snoozed_till, "12-hour")}
            </>
          )}
        </p>
      </div>
    </div>
  );
});
