/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@plane/i18n";
import type { IUser } from "@plane/types";
import { Avatar } from "@plane/ui";
import { getFileURL } from "@plane/utils";
import { useCurrentTime } from "@/hooks/use-current-time";
import { getLocalClockParts } from "@/helpers/local-clock";

export interface IUserGreetingsView {
  user: IUser;
}

/** A compact time-of-day greeting with the user's avatar. */
export function UserGreetingsView(props: IUserGreetingsView) {
  const { user } = props;
  const { currentTime } = useCurrentTime();
  const { t } = useTranslation();
  const { greeting } = getLocalClockParts(currentTime);

  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar src={getFileURL(user.avatar_url)} name={user.display_name} size="lg" />
      <div className="min-w-0">
        <h1 className="font-heading text-24 leading-tight font-bold tracking-tight text-primary">
          <span className="capitalize">{t(greeting)}</span>, {user.first_name || user.display_name}
        </h1>
        <p className="mt-0.5 text-13 text-tertiary">
          {currentTime.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
        </p>
      </div>
    </div>
  );
}
