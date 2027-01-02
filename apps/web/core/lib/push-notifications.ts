// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Push notifications in this browser, with the app closed (Settings > Notifications). The browser
// subscribes at its maker's push service, the server keeps the address (edge: auth/push.ts), and the
// service worker (public/sw.js) shows what arrives.

const PATH = "/api/users/me/push";

/**
 * hidden: this server has no push keys.
 * needs-home-screen: iPhone and iPad allow push only in an app added to the Home Screen.
 */
export type TPushState = "hidden" | "unsupported" | "needs-home-screen" | "off" | "on";
export type TPush = { state: TPushState; publicKey: string };

const send = async (method: string, body?: unknown) => {
  const response = await fetch(PATH, {
    method,
    ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`Push settings could not be saved (${response.status})`);
  return response;
};

/** An iPhone or iPad. An iPad says it is a Mac, but no Mac has a touch screen. */
export const isAppleMobile = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

/** Whether push can be, and is, on in this browser. */
export const readPush = async (): Promise<TPush> => {
  const { publicKey, on } = (await (await send("GET")).json()) as { publicKey: string | null; on: boolean };
  if (!publicKey) return { state: "hidden", publicKey: "" };
  // No worker: a browser without them, a page not served over https, or a development build.
  const worker = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  if (!worker || !("PushManager" in window)) {
    return { state: isAppleMobile() ? "needs-home-screen" : "unsupported", publicKey };
  }
  // Both must agree: the browser drops its subscription when notifications are blocked in its settings.
  const subscribed = on && (await worker.pushManager.getSubscription()) !== null;
  return { state: subscribed ? "on" : "off", publicKey };
};

/** Asks the browser, subscribes and tells the server. False when notifications are not allowed. Call it from a press. */
export const turnPushOn = async (publicKey: string): Promise<boolean> => {
  // First, with nothing awaited before it: browsers only ask in answer to a press.
  if ((await Notification.requestPermission()) !== "granted") return false;
  const { pushManager } = await navigator.serviceWorker.ready;
  // One left from an earlier sign-in may belong to other server keys, which cannot be subscribed over.
  await (await pushManager.getSubscription())?.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  await send("PUT", subscription);
  return true;
};

/** Stops notifications to this device. */
export const turnPushOff = async () => {
  await send("DELETE");
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe();
};
