/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@incursion/i18n";
import type { IUser } from "@incursion/types";
import { useCurrentTime } from "@/hooks/use-current-time";
import { getLocalClockParts } from "@/helpers/local-clock";

export interface IUserGreetingsView {
  user: IUser;
}

/** A time-of-day greeting over the date: type alone, so the page's first colour is the person's work. */
export function UserGreetingsView(props: IUserGreetingsView) {
  const { user } = props;
  const { currentTime } = useCurrentTime();
  const { t } = useTranslation();
  const { greeting } = getLocalClockParts(currentTime);

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="min-w-0">
        <h1 className="text-20 font-semibold tracking-[-0.01em] text-primary">
          <span className="capitalize">{t(greeting)}</span>, {user.first_name || user.display_name}
        </h1>
        <p className="mt-0.5 text-13 text-tertiary">
          {currentTime.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
        </p>
      </div>
    </div>
  );
}
