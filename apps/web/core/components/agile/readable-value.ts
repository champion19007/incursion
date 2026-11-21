/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A logged activity value as a person reads it: JSON objects as "key value" pairs, ids dropped. */
export function readableValue(value?: string | null): string {
  if (!value) return "";
  let parsed: unknown = value;
  try {
    parsed = JSON.parse(value);
  } catch {
    // Plain text, not JSON.
  }
  if (Array.isArray(parsed))
    return parsed
      .map(String)
      .filter((entry) => !UUID.test(entry))
      .join(", ");
  if (parsed && typeof parsed === "object")
    return Object.entries(parsed)
      .map(([key, entry]) => `${key} ${String(entry)}`)
      .join(", ");
  const text = String(parsed);
  return UUID.test(text) ? "" : text;
}
