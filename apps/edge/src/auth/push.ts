// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Web push (docs/push-notifications.md): new inbox notifications reach a browser with the app closed.
// - A browser subscribes with this server's VAPID public key and hands over an address at its maker's
//   push service, plus the keys to encrypt for it. auth-do.ts keeps one per session.
// - That address comes from the browser and this server calls it, so it must pass the same check as a
//   webhook's address, redirects are not followed, and the reply is never shown to anyone.
// - The push service cannot read the message: it is encrypted for that one browser (RFC 8291).

import { encryptNotification } from "@block65/webcrypto-web-push";
import type { Env } from "../env";
import { checkWebhookUrl } from "../workspace/webhooks";
import { base64url, fromBase64url } from "./tokens";

/** expirationTime: the browser's guess, which is not kept; the push service says when one is gone. */
export type TPushSubscription = { endpoint: string; expirationTime: null; keys: { p256dh: string; auth: string } };

/** How long a push service keeps a message for a device that is off or offline. */
const PUSH_TTL_SECONDS = 24 * 60 * 60;

const encoder = new TextEncoder();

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

/**
 * Proves to a push service who is sending (RFC 8292). The library's own version also states when the
 * token was made, and Google's push service answers 403 if this server's clock is a second ahead.
 */
const vapidHeader = async (vapid: NonNullable<ReturnType<typeof vapidKeys>>, audience: string): Promise<string> => {
  const point = fromBase64url(vapid.publicKey);
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: base64url(point.slice(1, 33)),
      y: base64url(point.slice(33, 65)),
      d: vapid.privateKey,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const claims = { aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: vapid.subject };
  const signed = [{ typ: "JWT", alg: "ES256" }, claims]
    .map((part) => base64url(encoder.encode(JSON.stringify(part))))
    .join(".");
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(signed));
  return `vapid t=${signed}.${base64url(new Uint8Array(signature))}, k=${vapid.publicKey}`;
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
  const { host, origin } = new URL(subscription.endpoint);
  try {
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        authorization: await vapidHeader(vapid, origin),
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: String(PUSH_TTL_SECONDS),
        // Deliver now, even to a phone that is saving power.
        urgency: "high",
      },
      body: await encryptNotification(subscription, encoder.encode(JSON.stringify(message))),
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
