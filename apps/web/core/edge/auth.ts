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

/** What to say when a two-factor code, or turning two-factor sign-in on or off, is refused. */
export const twoFactorError = (errorCode: string | undefined): string =>
  ({
    invalid_code: "That code isn't right. Each code works once, so wait for the next one and try again.",
    too_many_attempts: "Too many wrong codes. Wait 15 minutes, then try again.",
    current_password_required: "That password isn't right.",
  })[errorCode ?? ""] ?? "Something went wrong. Please try again.";

/**
 * Signs in or up against the edge API and navigates. Stays on the page, and returns the error code, when the
 * account needs a two-factor code or the one given was refused.
 */
export const edgePasswordAuth = async (
  mode: "sign-in" | "sign-up",
  email: string,
  password: string,
  nextPath?: string,
  displayName?: string,
  code?: string
): Promise<string | undefined> => {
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
        code,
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
  // The address's workspace requires single sign-on: go to the company's login instead.
  if (errorCode === "sso_required" && !(await edgeStartSso(email))) return undefined;
  if (errorCode === "two_factor_required" || (errorCode && code)) return errorCode;
  window.location.assign(edgeAuthRedirect(mode, email, nextPath, errorCode, invitationId));
  return undefined;
};

/** Starts single sign-on for an address and leaves for the provider; otherwise returns why not. */
export const edgeStartSso = async (email: string): Promise<string | null> => {
  try {
    const response = await fetch("/api/auth/sso/start", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!response.ok || !data.url) return data.error ?? "unknown";
    window.location.assign(data.url);
    return null;
  } catch {
    return "network";
  }
};

/** Signs out of edge. The caller reloads the page. */
export const edgeSignOut = () =>
  fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
