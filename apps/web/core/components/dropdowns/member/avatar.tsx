/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import type { LucideIcon } from "lucide-react";
import { MembersPropertyIcon } from "@plane/propel/icons";
// plane ui
import { Avatar, AvatarGroup } from "@plane/ui";
import { cn, getFileURL } from "@plane/utils";
// plane utils
// helpers
// hooks
import { useMember } from "@/hooks/store/use-member";
import { HoverCardPill, HoverCardTitle } from "@/components/common/hover-card";

type AvatarProps = {
  showTooltip: boolean;
  userIds: string | string[] | null;
  icon?: LucideIcon;
  size?: "sm" | "md" | "base" | "lg" | number;
};

/** Shortcut's person hover card: the avatar, full name and an @handle pill. */
const personCard = (user: { avatar_url?: string; first_name?: string; last_name?: string; display_name: string }) => ({
  tooltipContent: (
    <span className="flex items-center gap-3 pr-2">
      <Avatar src={getFileURL(user.avatar_url ?? "")} name={user.display_name} size={32} showTooltip={false} />
      <span className="flex flex-col gap-1">
        <HoverCardTitle>
          {`${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() || user.display_name}
        </HoverCardTitle>
        <HoverCardPill>@{user.display_name}</HoverCardPill>
      </span>
    </span>
  ),
});

export const ButtonAvatars = observer(function ButtonAvatars(props: AvatarProps) {
  const { showTooltip, userIds, icon: Icon, size = "md" } = props;
  // store hooks
  const { getUserDetails } = useMember();

  if (Array.isArray(userIds)) {
    if (userIds.length > 0)
      return (
        <AvatarGroup size={size} showTooltip={!showTooltip}>
          {userIds.map((userId) => {
            const userDetails = getUserDetails(userId);

            if (!userDetails) return;
            return (
              <Avatar
                key={userId}
                src={getFileURL(userDetails.avatar_url)}
                name={userDetails.display_name}
                {...personCard(userDetails)}
              />
            );
          })}
        </AvatarGroup>
      );
  } else {
    if (userIds) {
      const userDetails = getUserDetails(userIds);
      return (
        <Avatar
          src={getFileURL(userDetails?.avatar_url ?? "")}
          name={userDetails?.display_name}
          {...(userDetails ? personCard(userDetails) : {})}
          size={size}
          showTooltip={!showTooltip}
        />
      );
    }
  }

  return Icon ? (
    <Icon className="h-3 w-3 flex-shrink-0" />
  ) : (
    <MembersPropertyIcon className={cn("mx-[4px] h-3 w-3 flex-shrink-0")} />
  );
});
