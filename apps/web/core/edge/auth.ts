/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Edge sign-in and sign-up. The Django flow posts an HTML form and the server redirects; edge
// takes JSON and sets the session cookie, so the page navigates itself. Errors go back to the
// sign-in page as the error codes it already understands.

import { EAuthErrorCodes } from "@plane/constants";

const ERROR_CODES: Record<string, EAuthErrorCodes> = {
  invalid_credentials: EAuthErrorCodes.AUTHENTICATION_FAILED_SIGN_IN,
  password_reset_required: EAuthErrorCodes.AUTHENTICATION_FAILED_SIGN_IN,
  email_taken: EAuthErrorCodes.USER_ALREADY_EXIST,
  signup_disabled: EAuthErrorCodes.SIGNUP_DISABLED,
  weak_password: EAuthErrorCodes.INVALID_PASSWORD,
  invalid_email: EAuthErrorCodes.INVALID_EMAIL_SIGN_UP,
};

/** Where to go after the attempt: the next page, or back to the form with an error code. */
export const edgeAuthRedirect = (
  mode: "sign-in" | "sign-up",
  email: string,
  nextPath: string | undefined,
  errorCode: string | undefined,
  invitationId?: string | null
): string => {
  if (!errorCode) return nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";
  const fallback =
    mode === "sign-in" ? EAuthErrorCodes.AUTHENTICATION_FAILED_SIGN_IN : EAuthErrorCodes.AUTHENTICATION_FAILED_SIGN_UP;
  const query = new URLSearchParams({ error_code: ERROR_CODES[errorCode] ?? fallback, email });
  if (nextPath) query.set("next_path", nextPath);
  if (invitationId) query.set("invitation_id", invitationId);
  return `${mode === "sign-in" ? "/" : "/sign-up"}?${query.toString()}`;
};

/** Signs in or up against the edge API and navigates. */
export const edgePasswordAuth = async (
  mode: "sign-in" | "sign-up",
  email: string,
  password: string,
  nextPath?: string,
  displayName?: string
) => {
  // From an invitation's link: the server joins that workspace.
  const invitationId = new URLSearchParams(window.location.search).get("invitation_id");
  let errorCode: string | undefined;
  try {
    const response = await fetch(mode === "sign-in" ? "/api/auth/login" : "/api/auth/signup", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        ...(displayName?.trim() ? { displayName: displayName.trim() } : {}),
        ...(invitationId ? { invitationId } : {}),
      }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      errorCode = data.error ?? "unknown";
    }
  } catch {
    errorCode = "network";
  }
  window.location.assign(edgeAuthRedirect(mode, email, nextPath, errorCode, invitationId));
};

/** Signs out of edge. The caller reloads the page. */
export const edgeSignOut = () =>
  fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
