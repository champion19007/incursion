/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { CheckCheck } from "lucide-react";
import { ENotificationLoader } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { useWorkspaceNotifications } from "@/hooks/store/notifications";
// local imports
import { NotificationFilter } from "../../filters/menu";
import { NotificationHeaderMenuOption } from "./menu-option";

export const NotificationSidebarHeaderOptions = observer(function NotificationSidebarHeaderOptions({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { loader, markAllNotificationsAsRead, unreadNotificationsCount } = useWorkspaceNotifications();
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-1">
      {unreadNotificationsCount.total_unread_notifications_count > 0 && (
        <Button
          variant="secondary"
          size="sm"
          prependIcon={<CheckCheck />}
          loading={loader === ENotificationLoader.MARK_ALL_AS_READY}
          disabled={!!loader}
          onClick={() => void markAllNotificationsAsRead(workspaceSlug).catch(console.error)}
        >
          {t("notification.options.mark_all_as_read")}
        </Button>
      )}
      <NotificationFilter />
      <NotificationHeaderMenuOption />
    </div>
  );
});
