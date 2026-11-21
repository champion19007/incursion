/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TTimezoneObject, TTimezones } from "@plane/types";

/** "GMT+5:30" / "GMT-3" / "GMT" (Intl's shortOffset) as minutes east of UTC. */
const offsetMinutes = (zone: string, at: Date): number => {
  const name =
    new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  const [, sign, hours, minutes] = /GMT([+-])(\d+)(?::(\d+))?/.exec(name) ?? [];
  if (!sign) return 0;
  return (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes ?? 0));
};

/** Every IANA zone the browser knows, shaped and sorted like the Django /api/timezones answer. */
// ponytail: the browser's canonical names (e.g. Asia/Calcutta, not Asia/Kolkata); add an alias map if a
// saved zone stops showing as selected.
export const timezoneList = (at = new Date()): TTimezones => {
  const names = new Set([...Intl.supportedValuesOf("timeZone"), "UTC"]);
  const zones = [...names].map((zone) => {
    const minutes = offsetMinutes(zone, at);
    const abs = Math.abs(minutes);
    const offset = `${minutes < 0 ? "-" : "+"}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
    const item: TTimezoneObject = {
      utc_offset: `UTC${offset}`,
      gmt_offset: `GMT${offset}`,
      value: zone,
      label: zone.replaceAll("_", " "),
    };
    return { minutes, item };
  });
  zones.sort((a, b) => a.minutes - b.minutes || a.item.label.localeCompare(b.item.label));
  return { timezones: zones.map((zone) => zone.item) };
};
