/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
// oxlint-disable-next-line import/no-unassigned-import -- the intro styles
import "./startup-intro.css";

/** Set once the full intro has played on this device; cleared on sign-out so it plays again. */
export const INTRO_SEEN_KEY = "qwertyqas:intro-seen";

type TVariant = "full" | "short" | null;

const pickVariant = (): TVariant => {
  if (typeof window === "undefined") return null;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) ? "short" : "full";
  } catch {
    // Storage blocked (private mode): the short version, so nobody sits through it every time.
    return "short";
  }
};

/**
 * A cinematic logo reveal over the app while it loads: about 1.5 s the first time, under 1 s after
 * that. The app keeps loading underneath. Any click or key skips it.
 */
export function StartupIntro() {
  const [variant] = useState(pickVariant);
  const [skipped, setSkipped] = useState(false);
  const [gone, setGone] = useState(variant === null);

  useEffect(() => {
    if (variant !== "full") return;
    try {
      window.localStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      // Not remembered: it plays in full again next time, which is harmless.
    }
    const skip = () => setSkipped(true);
    window.addEventListener("keydown", skip, { once: true });
    return () => window.removeEventListener("keydown", skip);
  }, [variant]);

  if (gone || variant === null) return null;

  return (
    <div
      className="qq-intro"
      data-variant={variant}
      data-skipped={skipped || undefined}
      aria-hidden="true"
      onClick={() => setSkipped(true)}
      // The overlay's own fade-out is the last animation; remove it once that ends.
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setGone(true);
      }}
    >
      <div className="qq-intro__stage">
        <div className="qq-intro__mark">
          <svg viewBox="0 0 64 64">
            <rect className="qq-intro__tile" x="1" y="1" width="62" height="62" rx="14" />
            <path className="qq-intro__road" d="M15 47c11 0 10-15 17-15s7-14 17-14" pathLength={100} />
            <circle className="qq-intro__start" cx="15" cy="47" r="4.5" />
            <circle className="qq-intro__end" cx="49" cy="18" r="6" />
          </svg>
          <div className="qq-intro__sweep" />
        </div>
        {variant === "full" && (
          <>
            <div className="qq-intro__name">Friday</div>
            <div className="qq-intro__tagline">Projects, work items and docs</div>
          </>
        )}
      </div>
      {variant === "full" && <div className="qq-intro__skip">Click or press any key to skip</div>}
    </div>
  );
}
