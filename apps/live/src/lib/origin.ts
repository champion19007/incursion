/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Parse a comma-separated origin list into normalised origins (scheme://host[:port]).
 * Invalid entries are dropped.
 */
export const parseAllowedOrigins = (raw: string): string[] =>
  raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .flatMap((value) => {
      try {
        return [new URL(value).origin];
      } catch {
        return [];
      }
    });

/**
 * Decide whether a WebSocket upgrade may proceed, based on its Origin header.
 *
 * Browsers always send Origin on WebSocket handshakes and cannot forge it, so checking it
 * blocks cross-site WebSocket hijacking with the visitor's session cookie. An empty allow
 * list keeps the upstream behaviour (allow all) for local development.
 */
export const isWebSocketOriginAllowed = (origin: string | undefined, allowedOrigins: readonly string[]): boolean => {
  if (allowedOrigins.length === 0) return true;
  if (!origin) return false;
  try {
    return allowedOrigins.includes(new URL(origin).origin);
  } catch {
    return false;
  }
};
