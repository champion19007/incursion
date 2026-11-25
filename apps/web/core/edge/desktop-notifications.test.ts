/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { describeNotification, desktopNotificationsEnabled, setDesktopNotifications } from "./desktop-notifications";

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe("desktop notifications", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says what a notification is about", () => {
    const item = { project_identifier: "LCH", item_sequence: 12, item_name: "Book the venue" };
    expect(describeNotification({ ...item, is_mention: 1, field: "comment", verb: "updated" })).toEqual({
      title: "You were mentioned",
      body: "LCH-12 Book the venue",
    });
    expect(describeNotification({ ...item, is_mention: 0, field: "state", verb: "updated" }).title).toBe(
      "State changed"
    );
    expect(describeNotification({ ...item, is_mention: 0, field: "anything", verb: "created" }).title).toBe(
      "New work item"
    );
  });

  it("turns on only when the browser allows it, and remembers the choice", async () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const notification = { permission: "default", requestPermission: vi.fn(async () => "denied") };
    vi.stubGlobal(
      "Notification",
      Object.assign(function Notification() {}, notification)
    );
    expect(await setDesktopNotifications(true)).toBe(false);
    expect(desktopNotificationsEnabled()).toBe(false);

    notification.requestPermission = vi.fn(async () => "granted");
    vi.stubGlobal(
      "Notification",
      Object.assign(function Notification() {}, { ...notification, permission: "granted" })
    );
    expect(await setDesktopNotifications(true)).toBe(true);
    expect(desktopNotificationsEnabled()).toBe(true);
    expect(await setDesktopNotifications(false)).toBe(false);
    expect(desktopNotificationsEnabled()).toBe(false);
  });
});
