/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */
import { INCURSION_CRESCENT } from "@incursion/propel/icons";
// oxlint-disable-next-line import/no-unassigned-import -- the loader animation
import "./logo-spinner.css";

/** The Incursion mark, animated, wherever something is loading. */
export function LogoSpinner({ size = 48 }: { size?: number }) {
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
    <div className="flex items-center justify-center" role="status">
      <svg className="qq-loader" width={size} height={size} viewBox="8 8 86 86" aria-hidden="true">
        <path className="qq-loader__o" fill="currentColor" fillOpacity="0.45" d={INCURSION_CRESCENT} />
        <circle className="qq-loader__dot" cx="40" cy="40" r="28" fill="currentColor" />
      </svg>
      <span className="sr-only">Loading</span>
    </div>
  );
}
