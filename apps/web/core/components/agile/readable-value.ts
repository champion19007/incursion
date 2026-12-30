/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A logged activity value as a person reads it: JSON objects as "key value" pairs, ids dropped.
 * `names` has the words for ids that are not dropped, such as a swimlane's.
 */
export function readableValue(value?: string | null, names: Record<string, string> = {}): string {
  if (!value) return "";
  const named = (entry: unknown) => names[String(entry)] ?? String(entry);
  let parsed: unknown = value;
  try {
    parsed = JSON.parse(value);
  } catch {
    // Plain text, not JSON.
  }
  if (Array.isArray(parsed))
    return parsed
      .filter((entry) => !UUID.test(String(entry)))
      .map(named)
      .join(", ");
  if (parsed && typeof parsed === "object")
    return Object.entries(parsed)
      .filter(([, entry]) => entry !== null && entry !== "")
      .map(([key, entry]) => `${named(key)} ${named(entry)}`)
      .join(", ");
  return UUID.test(String(parsed)) ? "" : named(parsed);
}
