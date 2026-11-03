/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane types
import { useTranslation } from "@plane/i18n";
// hooks
import type { IUser } from "@plane/types";
import { useCurrentTime } from "@/hooks/use-current-time";
import { getLocalClockParts } from "@/helpers/local-clock";
// types

export interface IUserGreetingsView {
  user: IUser;
}

export function UserGreetingsView(props: IUserGreetingsView) {
  const { user } = props;
  // current time hook
  const { currentTime } = useCurrentTime();
  // store hooks
  const { t } = useTranslation();

  const { date, time, timeZone, greeting } = getLocalClockParts(currentTime);

  return (
    <div className="my-6 flex flex-col items-center">
      <h2 className="text-center text-20 font-semibold">
        {t("good")} {t(greeting)}, {user?.first_name} {user?.last_name}
      </h2>
      <div className="text-sm flex flex-wrap items-center justify-center gap-2 font-medium text-secondary">
        <div>{greeting === "morning" ? "🌤️" : greeting === "afternoon" ? "🌥️" : "🌙️"}</div>
        <time dateTime={currentTime.toISOString()} title={`Device time: ${timeZone}`}>
          {date} {time} <span className="text-tertiary">({timeZone})</span>
        </time>
      </div>
    </div>
  );
}
