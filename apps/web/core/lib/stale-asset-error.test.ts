/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reload = vi.fn();
const fetched = vi.fn();
let saved: Record<string, string> = {};

/** A fresh copy of the module, as after a reload. The browser's session storage stays. */
const openPage = async () => {
  vi.resetModules();
  return (await import("./stale-asset-error")).reloadIfServerAnswers;
};

describe("reloadIfServerAnswers", () => {
  beforeEach(() => {
    saved = {};
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubGlobal("window", { location: { href: "http://localhost/demo", reload } });
    vi.stubGlobal("fetch", fetched);
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => saved[key] ?? null,
      setItem: (key: string, value: string) => void (saved[key] = value),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("does not reload while the server is down or answers with an error", async () => {
    const reloadIfServerAnswers = await openPage();
    fetched.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ ok: false });
    expect(await reloadIfServerAnswers()).toBe(false);
    expect(await reloadIfServerAnswers()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads once the server answers, and not again within 30 seconds", async () => {
    fetched.mockResolvedValue({ ok: true });
    expect(await (await openPage())()).toBe(true);
    const afterReload = await openPage();
    expect(await afterReload()).toBe(false);
    vi.setSystemTime(Date.now() + 31_000);
    expect(await afterReload()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
