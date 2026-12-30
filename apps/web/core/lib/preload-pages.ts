/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { matchRoutes } from "react-router";
import type { RouteObject } from "react-router";
import { requestIdle } from "./idle-task";

type TRoute = { id: string; module: string; imports?: string[]; parentId?: string; path?: string; index?: boolean };
export type TManifest = { routes: Record<string, TRoute> };

/** The script files of every page inside a workspace, each once. */
export const workspacePageFiles = (manifest: TManifest | undefined): string[] => {
  const files = new Set<string>();
  for (const route of Object.values(manifest?.routes ?? {})) {
    if (!route.id.includes("[workspaceSlug]")) continue;
    files.add(route.module);
    route.imports?.forEach((file) => files.add(file));
  }
  return [...files];
};

/** The script files of the layouts and the page at one address, with the files those need if asked. */
export const addressFiles = (manifest: TManifest | undefined, pathname: string, withImports = false): string[] => {
  const routes = Object.values(manifest?.routes ?? {});
  const under = (parentId?: string): RouteObject[] =>
    routes
      .filter((route) => route.parentId === parentId)
      .map(({ id, path, index }) => (index ? { id, path, index } : { id, path, children: under(id) }));
  return (matchRoutes(under(), pathname) ?? []).flatMap(({ route }) => {
    const { module, imports = [] } = manifest!.routes[route.id!]!;
    return withImports ? [module].concat(imports) : [module];
  });
};

/**
 * False when this page was just reloaded and its files still can't be loaded. React Router reloads the
 * page whenever a page's file fails to load, with no limit, so with the server down the page would
 * reload forever. A normal opening is not held up by this check: only a reload is.
 */
export const canOpenAfterReload = async (): Promise<boolean> => {
  const [opening] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (opening?.type !== "reload") return true;
  return importPage(window.location.pathname);
};

/** Loads and runs the code of the page at an address. False when a file could not be loaded. */
export const importPage = (pathname: string): Promise<boolean> => {
  const manifest = (window as { __reactRouterManifest?: TManifest }).__reactRouterManifest;
  return Promise.all(addressFiles(manifest, pathname).map((file) => import(/* @vite-ignore */ file))).then(
    () => true,
    () => false
  );
};

/**
 * Runs downloaded page code one file at a time while nothing else is happening. Running it on the
 * first click instead is what made the first opening of each page stutter. No time limit: a busy browser
 * is left alone, and a page opened before its turn runs its own code then, as it always did.
 */
const runInIdle = async (files: string[]) => {
  for (const file of files) {
    // oxlint-disable-next-line no-await-in-loop -- one file per idle moment is the point
    await new Promise<void>((resolve) => requestIdle(() => resolve()));
    // oxlint-disable-next-line no-await-in-loop
    await import(/* @vite-ignore */ file);
  }
};

/** Downloads page files without running them. Rejects when one of them fails to load. */
const download = (files: string[]) =>
  Promise.all(
    files.map(
      (href) =>
        new Promise((resolve, reject) => {
          const link = document.createElement("link");
          link.rel = "modulepreload";
          link.href = href;
          link.dataset.ahead = "";
          link.addEventListener("load", resolve);
          link.addEventListener("error", reject);
          document.head.append(link);
        })
    )
  );

/** How many files are asked for at once. All of them together made an early click wait behind the lot. */
const GROUP = 40;

let isAhead = false;

/**
 * Loads the code of every workspace page ahead of time, so moving between pages never waits for it.
 * `first` is the address they will open next: its files are asked for before the others.
 * Skipped for people who asked their browser to save data; links still load their page on hover.
 *
 * Plain preload links on purpose: React Router's own PrefetchPageLinks reloads the page when a file
 * fails to load, which would loop on a bad connection. A failed link here does nothing (`data-ahead`
 * keeps the stale-script recovery in root.tsx from acting on it).
 */
export const preloadPages = async (first?: string) => {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (!import.meta.env.PROD || connection?.saveData || isAhead) return;
  isAhead = true;
  // ponytail: React Router's internal manifest global; if it goes away, pages load on hover as before.
  const manifest = (window as { __reactRouterManifest?: TManifest }).__reactRouterManifest;
  const ahead = first ? addressFiles(manifest, first, true) : [];
  const files = [...new Set([...ahead, ...workspacePageFiles(manifest)])];
  try {
    for (let at = 0; at < files.length; at += GROUP) {
      // oxlint-disable-next-line no-await-in-loop -- the next group waits for this one on purpose
      await download(files.slice(at, at + GROUP));
    }
    // Shared files come after the page that lists them, so from the end each file finds what it needs already run.
    // oxlint-disable-next-line unicorn/no-array-reverse -- a fresh list, and toReversed is newer than the code we target
    await runInIdle(files.reverse());
  } catch {
    // A file did not load: the rest is left alone, and each page asks for its own files when it is opened.
  }
};
