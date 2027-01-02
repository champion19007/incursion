/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { startTransition, StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";

import { MaintenanceView } from "@/components/instance/maintenance-view";
import { isEdgeBackend, openEarly } from "@/edge";
import { watchInstallOffer } from "@/lib/install-app";
import polyfills from "@/lib/polyfills";
import { isStaleAssetErrorMessage, recoverFromStaleAsset, reloadIfServerAnswers } from "@/lib/stale-asset-error";
import { startOpenMotion } from "@/lib/open-motion";
import { startPhoneSheets } from "@/lib/phone-sheets";
import { canOpenAfterReload } from "@/lib/preload-pages";
import { hasSignedInBefore } from "@/lib/signed-in-before";

void polyfills;

watchInstallOffer();

if (isEdgeBackend && hasSignedInBefore()) void openEarly();

// Menus and dialogs grow out of the place you clicked (lib/open-motion.ts).
startOpenMotion();
startPhoneSheets();

const registerOfflineShell = () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined);

// Production-only: in dev these errors come from the dev server itself (restarts,
// stale optimized deps) and auto-reloading would mask them.
if (import.meta.env.PROD) {
  window.addEventListener("vite:preloadError", (event) => {
    if (recoverFromStaleAsset()) event.preventDefault();
  });

  window.addEventListener("error", (event) => {
    if (isStaleAssetErrorMessage(event.message || "")) recoverFromStaleAsset();
  });

  // The offline shell (public/sw.js): the app opens with no network, from its last visit.
  // This module can run after the page's load event, so register now if that already happened.
  if ("serviceWorker" in navigator) {
    if (document.readyState === "complete") registerOfflineShell();
    else window.addEventListener("load", registerOfflineShell, { once: true });
  }

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason ?? "");
    if (isStaleAssetErrorMessage(reason)) recoverFromStaleAsset();
  });
}

async function hydrate() {
  if (import.meta.env.PROD && !(await canOpenAfterReload())) {
    // Often a single file that failed once: another try opens the page.
    if (await reloadIfServerAnswers()) return;
    const screen = document.createElement("div");
    document.body.replaceChildren(screen);
    createRoot(screen).render(<MaintenanceView />);
    setInterval(() => void reloadIfServerAnswers(), 3_000);
    return;
  }
  startTransition(() => {
    hydrateRoot(
      document,
      <StrictMode>
        <HydratedRouter />
      </StrictMode>
    );
  });
}

// Finish parsing the router's streamed data before hydration can replace the document.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void hydrate(), { once: true });
} else {
  void hydrate();
}
