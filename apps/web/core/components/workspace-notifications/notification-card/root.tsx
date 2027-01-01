/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Fragment } from "react";
import { observer } from "mobx-react";
import { ENotificationLoader, ENotificationQueryParamType } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
// components
import { NotificationItem } from "@/components/workspace-notifications/sidebar/notification-card/item";
// hooks
import { useWorkspaceNotifications } from "@/hooks/store/notifications";

type TNotificationCardListRoot = {
  workspaceSlug: string;
  workspaceId: string;
};

/** The heading a message sits under in the list. */
const dayOf = (createdAt: string | undefined) => {
  const day = new Date(createdAt ?? Date.now()).toDateString();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === new Date().toDateString()) return "Today";
  return day === yesterday.toDateString() ? "Yesterday" : "Earlier";
};

export const NotificationCardListRoot = observer(function NotificationCardListRoot(props: TNotificationCardListRoot) {
  const { workspaceSlug, workspaceId } = props;
  // hooks
  const { loader, paginationInfo, getNotifications, notificationIdsByWorkspaceId, notifications } =
    useWorkspaceNotifications();
  const notificationIds = notificationIdsByWorkspaceId(workspaceId);
  const { t } = useTranslation();

  const getNextNotifications = async () => {
    try {
      await getNotifications(workspaceSlug, ENotificationLoader.PAGINATION_LOADER, ENotificationQueryParamType.NEXT);
    } catch (error) {
      console.error(error);
    }
  };

  if (!workspaceSlug || !workspaceId || !notificationIds) return <></>;
  return (
    <div>
      {notificationIds.map((notificationId, index) => {
        const day = dayOf(notifications[notificationId]?.created_at);
        const isFirstOfDay = index === 0 || day !== dayOf(notifications[notificationIds[index - 1]]?.created_at);
        return (
          <Fragment key={notificationId}>
            {isFirstOfDay && <h2 className="px-6 pt-4 pb-1.5 text-12 font-medium text-tertiary">{day}</h2>}
            <NotificationItem workspaceSlug={workspaceSlug} notificationId={notificationId} />
          </Fragment>
        );
      })}

      {/* fetch next page notifications */}
      {paginationInfo && paginationInfo?.next_page_results && (
        <>
          {loader === ENotificationLoader.PAGINATION_LOADER ? (
            <div className="flex items-center justify-center py-4 text-13 font-medium">
              <div className="text-accent-secondary">{t("loading")}...</div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void getNextNotifications()}
              className="w-full py-4 text-13 font-medium text-secondary hover:text-primary"
            >
              {t("load_more")}
            </button>
          )}
        </>
      )}
    </div>
  );
});
