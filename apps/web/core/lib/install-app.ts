// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Installing Incursion as an app, with its own window and icon (Help > Install app).
// Chrome and Edge offer it once, early in the page, so the offer is kept until the person asks for it.
// Safari never offers it: there the menu says where Safari keeps it.

import { observable, runInAction } from "mobx";
import { isAppleMobile } from "./push-notifications";

type TOffer = Event & { prompt: () => Promise<unknown> };

const offer = observable.box<TOffer | null>(null, { deep: false });
const keep = (next: TOffer | null) => runInAction(() => offer.set(next));

/** Call it before the app draws: an offer made earlier is lost. */
export const watchInstallOffer = () => {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    keep(event as TOffer);
  });
  window.addEventListener("appinstalled", () => keep(null));
};

/** Safari on a Mac from version 17, which added "Add to Dock". */
const isMacSafari = () => {
  const { userAgent } = navigator;
  return userAgent.includes("Macintosh") && Number(/Version\/(\d+)[\d.]* Safari/.exec(userAgent)?.[1] ?? 0) >= 17;
};

/** A function that installs it, the steps to do by hand, or null: already installed, or this browser can't. */
export const howToInstall = (): (() => void) | string | null => {
  if (window.matchMedia("(display-mode: standalone)").matches) return null;
  const offered = offer.get();
  if (offered) {
    return () => {
      // An offer works once. The browser makes a new one if it is turned down.
      keep(null);
      void offered.prompt();
    };
  }
  if (isAppleMobile()) return "Tap Share, then Add to Home Screen.";
  return isMacSafari() ? "In Safari's menu: File, then Add to Dock." : null;
};
