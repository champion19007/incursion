/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

type TRoute = { id: string; module: string; imports?: string[] };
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

/**
 * Loads the code of every workspace page ahead of time, so moving between pages never waits for it.
 * Skipped for people who asked their browser to save data; links still load their page on hover.
 *
 * Plain preload links on purpose: React Router's own PrefetchPageLinks reloads the page when a file
 * fails to load, which would loop on a bad connection. A failed link here does nothing (`data-ahead`
 * keeps the stale-script recovery in root.tsx from acting on it).
 */
export const preloadPages = () => {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (!import.meta.env.PROD || connection?.saveData || document.querySelector("link[data-ahead]")) return;
  // ponytail: React Router's internal manifest global; if it goes away, pages load on hover as before.
  const manifest = (window as { __reactRouterManifest?: TManifest }).__reactRouterManifest;
  const links = workspacePageFiles(manifest).map((href) => {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = href;
    link.dataset.ahead = "";
    return link;
  });
  document.head.append(...links);
};
