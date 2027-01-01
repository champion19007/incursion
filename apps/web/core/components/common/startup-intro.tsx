/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { INCURSION_LETTERS } from "@incursion/propel/icons";
// oxlint-disable-next-line import/no-unassigned-import -- the intro styles
import "./startup-intro.css";

/** Set once the full intro has played on this device: it plays in full once per browser. */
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
 * A logo reveal over the app while it loads: about 4 s the first time, under 1 s after that. The
 * Incursion name breaks up and its dot and o fall into the mark. The app keeps loading
 * underneath. Any click or key skips it.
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
        {/* Name coordinates match IncursionLockup. */}
        <svg className="qq-intro__scene" viewBox="-40 -820 3852.7 3222">
          {INCURSION_LETTERS.map((d, i) => (
            <path key={d} className="qq-intro__letter" style={{ "--i": i } as CSSProperties} d={d} />
          ))}
          {/* Drawn as the finished mark (10x IncursionLogo, centred); each group animates from where
              the piece starts. */}
          <g className="qq-intro__glide">
            <g className="qq-intro__o-fall">
              <g className="qq-intro__o-merge">
                <circle cx="1936" cy="841" r="340" fill="currentColor" fillOpacity="0.45" />
                {/* The hole of the o, in the background colour; it shrinks so the o fills from its edge. */}
                <circle className="qq-intro__o-hole" cx="1936" cy="841" r="230" fill="#050505" />
              </g>
            </g>
            <g className="qq-intro__dot-fall">
              <g className="qq-intro__dot-merge">
                {/* The gap between the two worlds, in the background colour. */}
                <circle cx="1776" cy="681" r="305" fill="none" stroke="#050505" strokeWidth="50" />
                <circle cx="1776" cy="681" r="280" fill="currentColor" />
              </g>
            </g>
          </g>
        </svg>
      </div>
      {variant === "full" && <div className="qq-intro__skip">Click or press any key to skip</div>}
    </div>
  );
}
