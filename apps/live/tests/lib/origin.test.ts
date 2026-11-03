/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { isWebSocketOriginAllowed, parseAllowedOrigins } from "@/lib/origin";

describe("parseAllowedOrigins", () => {
  it("normalises entries and drops blanks and invalid values", () => {
    expect(parseAllowedOrigins(" https://app.example.com/ , ,not a url,https://Live.Example.com:443")).toEqual([
      "https://app.example.com",
      "https://live.example.com",
    ]);
  });

  it("returns an empty list for an empty value", () => {
    expect(parseAllowedOrigins("")).toEqual([]);
  });
});

describe("isWebSocketOriginAllowed", () => {
  const allowed = parseAllowedOrigins("https://app.example.com");

  it("allows a listed origin", () => {
    expect(isWebSocketOriginAllowed("https://app.example.com", allowed)).toBe(true);
  });

  it("rejects other origins, schemes and look-alike hosts", () => {
    expect(isWebSocketOriginAllowed("https://evil.example.net", allowed)).toBe(false);
    expect(isWebSocketOriginAllowed("http://app.example.com", allowed)).toBe(false);
    expect(isWebSocketOriginAllowed("https://app.example.com.evil.net", allowed)).toBe(false);
  });

  it("rejects a missing or malformed Origin when a list is configured", () => {
    expect(isWebSocketOriginAllowed(undefined, allowed)).toBe(false);
    expect(isWebSocketOriginAllowed("null", allowed)).toBe(false);
  });

  it("allows everything when no list is configured (local development)", () => {
    expect(isWebSocketOriginAllowed(undefined, [])).toBe(true);
    expect(isWebSocketOriginAllowed("https://anything.test", [])).toBe(true);
  });
});
