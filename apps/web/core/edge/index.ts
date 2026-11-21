/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Edge backend for the web app (build with VITE_BACKEND=edge). The web APIService uses
// edgeAdapter, so every service call is answered from the synced copy or the edge API.

import { createEdgeAdapter } from "./adapter";
import { edgeSignOut } from "./auth";
import type { ILocalCopy, TLocalEvent } from "./local-copy";
import type { TEdgeContext } from "./router";
import { createEdgeApi, createLocalPrefs, EdgeHttpError } from "./session";
import { closeWorkerCopy, wipeWorkerCopies, workerCopy } from "./worker-copy";

export { isEdgeBackend } from "./config";
export { edgePasswordAuth } from "./auth";

const READY_TIMEOUT_MS = 20_000;

type TListener = (slug: string, event: TLocalEvent) => void;
const listeners = new Set<TListener>();
const subscribed = new WeakSet<ILocalCopy>();

/** Changes, refusals and connection status of the open workspace's copy. */
export const onEdgeEvent = (listener: TListener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const api = createEdgeApi();
let userId: string | undefined;

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([
    promise,
    new Promise<never>((_resolve, reject) =>
      setTimeout(
        () => reject(new EdgeHttpError(503, { error: "sync_unavailable", detail: "Could not load this workspace." })),
        ms
      )
    ),
  ]);

export const edgeContext: TEdgeContext = {
  api: {
    ...api,
    me: () =>
      api.me().then((user) => {
        userId = user.id;
        return user;
      }),
  },
  prefs: createLocalPrefs(() => userId),
  newId: () => crypto.randomUUID(),
  writeWaitMs: 3_000,
  currentPath: () => window.location.pathname,
  copy: async (slug) => {
    const me = await edgeContext.api.me();
    const copy = workerCopy(slug, me.id);
    if (!subscribed.has(copy)) {
      subscribed.add(copy);
      copy.subscribe((event) => listeners.forEach((listener) => listener(slug, event)));
    }
    await withTimeout(copy.ready(), READY_TIMEOUT_MS);
    return copy;
  },
};

export const edgeAdapter = createEdgeAdapter(edgeContext);

/**
 * Sign-out: delete this browser's copies (they hold the workspace's data, and any edits not
 * yet sent), end the session and start over on the sign-in page.
 */
export const signOutOfEdge = async () => {
  await wipeWorkerCopies().catch(() => undefined);
  closeWorkerCopy();
  api.invalidate();
  await edgeSignOut();
  window.location.assign("/");
};
