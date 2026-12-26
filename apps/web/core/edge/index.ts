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
import { closeWorkerCopy, startWorker, wipeWorkerCopies, workerCopy } from "./worker-copy";

export { isEdgeBackend } from "./config";
export { edgePasswordAuth, twoFactorError } from "./auth";

const READY_CHECK_MS = 20_000;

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

/**
 * Waits for the copy to hold data, however long a first load takes (a big workspace, a busy
 * computer). It fails only when a check finds the copy cut off from the server.
 */
const waitUntilReady = async (copy: ILocalCopy) => {
  const ready = copy.ready().then(() => true);
  const nextCheck = () => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), READY_CHECK_MS));
  // oxlint-disable-next-line no-await-in-loop -- each check follows a wait
  while (!(await Promise.race([ready, nextCheck()]))) {
    // oxlint-disable-next-line no-await-in-loop -- as above
    if ((await copy.status()) === "offline")
      throw new EdgeHttpError(503, { error: "sync_unavailable", detail: "Could not load this workspace." });
  }
};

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
    await waitUntilReady(copy);
    return copy;
  },
};

export const edgeAdapter = createEdgeAdapter(edgeContext);

/**
 * Called as the app's code starts, for someone who has signed in here before: loads the account,
 * the database engine and the workspace in the address side by side, while the first screen is
 * still being drawn. The screens then ask for the same things and share these answers.
 */
export const openEarly = async () => {
  startWorker();
  const slug = window.location.pathname.split("/")[1];
  try {
    const [, workspaces] = await Promise.all([edgeContext.api.me(), edgeContext.api.workspaces()]);
    if (workspaces.some((workspace) => workspace.slug === slug)) await edgeContext.copy(slug);
  } catch {
    // Signed out, or offline: the screens ask again and show it.
  }
};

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
