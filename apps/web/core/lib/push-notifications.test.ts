// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { afterEach, describe, expect, it, vi } from "vitest";
import { readPush, turnPushOff, turnPushOn } from "./push-notifications";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";

/** A fake browser and server; `log` is what happened, in order. */
const setup = ({
  publicKey = "server-key" as string | null,
  on = false,
  subscribed = false,
  canPush = true,
  permission = "granted",
  putStatus = 204,
  userAgent = CHROME,
} = {}) => {
  const log: string[] = [];
  const subscription = {
    unsubscribe: async () => {
      log.push("unsubscribe");
      current = null;
      return true;
    },
    toJSON: () => ({ endpoint: "https://push.example.com/1" }),
  };
  let current = subscribed ? subscription : null;
  const registration = {
    pushManager: {
      getSubscription: async () => current,
      subscribe: async (options: { applicationServerKey: string; userVisibleOnly: boolean }) => {
        log.push(`subscribe ${options.applicationServerKey} ${options.userVisibleOnly}`);
        current = subscription;
        return subscription;
      },
    },
  };
  vi.stubGlobal("window", canPush ? { PushManager: {} } : {});
  vi.stubGlobal("navigator", {
    userAgent,
    maxTouchPoints: 0,
    serviceWorker: { ready: Promise.resolve(registration), getRegistration: async () => registration },
  });
  vi.stubGlobal("Notification", {
    requestPermission: async () => {
      log.push("ask");
      return permission;
    },
  });
  vi.stubGlobal("fetch", async (_path: string, init: RequestInit) => {
    log.push([init.method, init.body].filter(Boolean).join(" "));
    if (init.method === "GET") return Response.json({ publicKey, on });
    return new Response(null, { status: init.method === "PUT" ? putStatus : 204 });
  });
  return log;
};

afterEach(() => vi.unstubAllGlobals());

describe("push notifications in this browser", () => {
  it("are hidden when the server has no keys", async () => {
    setup({ publicKey: null });
    expect((await readPush()).state).toBe("hidden");
  });

  it("are on only when both the server and the browser have the subscription", async () => {
    setup({ on: true, subscribed: true });
    expect((await readPush()).state).toBe("on");
    setup({ on: true, subscribed: false });
    expect((await readPush()).state).toBe("off");
    setup({ on: false, subscribed: true });
    expect((await readPush()).state).toBe("off");
  });

  it("say what an iPhone needs, and that another browser cannot", async () => {
    setup({ canPush: false, userAgent: IPHONE });
    expect((await readPush()).state).toBe("needs-home-screen");
    setup({ canPush: false });
    expect((await readPush()).state).toBe("unsupported");
  });

  it("ask first, then subscribe anew and tell the server", async () => {
    const log = setup({ subscribed: true });
    expect(await turnPushOn("server-key")).toBe(true);
    expect(log).toEqual([
      "ask",
      "unsubscribe",
      "subscribe server-key true",
      'PUT {"endpoint":"https://push.example.com/1"}',
    ]);
  });

  it("stay off when the person or browser says no", async () => {
    const log = setup({ permission: "denied" });
    expect(await turnPushOn("server-key")).toBe(false);
    expect(log).toEqual(["ask"]);
  });

  it("report a server that did not save the subscription", async () => {
    setup({ putStatus: 500 });
    await expect(turnPushOn("server-key")).rejects.toThrow();
  });

  it("are turned off on the server and in the browser", async () => {
    const log = setup({ subscribed: true });
    await turnPushOff();
    expect(log).toEqual(["DELETE", "unsubscribe"]);
  });
});
