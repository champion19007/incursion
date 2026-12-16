/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { AuthRoot } from "@/components/account/auth-forms/auth-root";
import type { EAuthModes } from "@/helpers/authentication.helper";
import { AuthFooter } from "./footer";
import { AuthHeader } from "./header";

const GLOW =
  "radial-gradient(38rem 26rem at 32% 38%, rgb(128 128 128 / 0.14), transparent 70%), radial-gradient(34rem 24rem at 70% 68%, rgb(128 128 128 / 0.08), transparent 70%)";

/** Two faint glows behind the card, in the blue and orange of the mark. Put it first inside a
 * `relative z-10` page wrapper. */
export function AuthGlow() {
  return <div aria-hidden className="pointer-events-none absolute inset-0 -z-10" style={{ background: GLOW }} />;
}

type AuthBaseProps = {
  authType: EAuthModes;
};

export function AuthBase({ authType }: AuthBaseProps) {
  return (
    <div className="relative z-10 flex h-screen w-screen flex-col items-center overflow-hidden overflow-y-auto px-8 pt-6 pb-8">
      <AuthGlow />
      <AuthHeader type={authType} />
      <AuthRoot authMode={authType} />
      <AuthFooter />
    </div>
  );
}
