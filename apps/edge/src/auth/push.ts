// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Web push (docs/push-notifications.md): new inbox notifications reach a browser with the app closed.
// - A browser subscribes with this server's VAPID public key and hands over an address at its maker's
//   push service, plus the keys to encrypt for it. auth-do.ts keeps one per session.
// - That address comes from the browser and this server calls it, so it must pass the same check as a
//   webhook's address, redirects are not followed, and the reply is never shown to anyone.
// - The push service cannot read the message: it is encrypted for that one browser (RFC 8291).

import { buildPushPayload, encryptNotification } from "@block65/webcrypto-web-push";
import type { Env } from "../env";
import { checkWebhookUrl } from "../workspace/webhooks";

/** expirationTime: the browser's guess, which is not kept; the push service says when one is gone. */
export type TPushSubscription = { endpoint: string; expirationTime: null; keys: { p256dh: string; auth: string } };

/** How long a push service keeps a message for a device that is off or offline. */
const PUSH_TTL_SECONDS = 24 * 60 * 60;

/** The server's VAPID keys, or null when it has none: push is then off. */
export const vapidKeys = (env: Env) =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.APP_ORIGIN }
    : null;

/** A browser's subscription (PushSubscription.toJSON()), or null if it is not one we would send to. */
export const checkPushSubscription = async (input: Record<string, unknown>): Promise<TPushSubscription | null> => {
  const endpoint = checkWebhookUrl(input.endpoint);
  const { p256dh, auth } = (input.keys ?? {}) as Record<string, unknown>;
  if (!endpoint || typeof p256dh !== "string" || typeof auth !== "string") return null;
  const subscription = { endpoint, expirationTime: null, keys: { p256dh, auth } };
  try {
    // Throws unless the keys are ones a message can be encrypted with.
    await encryptNotification(subscription, new Uint8Array());
    return subscription;
  } catch {
    return null;
  }
};

/** Sends one message. False when the push service says the subscription no longer exists. */
export const sendPush = async (
  env: Env,
  subscription: TPushSubscription,
  message: { title: string; body: string; url: string }
): Promise<boolean> => {
  const vapid = vapidKeys(env);
  if (!vapid) return true;
  // The address is a secret of that browser: only its host is logged.
  const { host } = new URL(subscription.endpoint);
  try {
    const request = await buildPushPayload(
      // "high": deliver now, even to a phone that is saving power.
      { data: message, options: { ttl: PUSH_TTL_SECONDS, urgency: "high" } },
      subscription,
      vapid
    );
    const response = await fetch(subscription.endpoint, {
      ...request,
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404 || response.status === 410) return false;
    // ponytail: not retried; the notification is in the inbox either way.
    if (!response.ok) console.warn("push not delivered", host, response.status);
  } catch (error) {
    console.warn("push failed", host, error instanceof Error ? error.message : "");
  }
  return true;
};
