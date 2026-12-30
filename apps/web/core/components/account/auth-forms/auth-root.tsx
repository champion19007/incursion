/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { useSearchParams } from "next/navigation";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { OAuthOptions } from "@plane/ui";
import { edgeStartSso } from "@/edge/auth";
import { isEdgeBackend } from "@/edge/config";
// helpers
import type { TAuthErrorInfo } from "@/helpers/authentication.helper";
import {
  EAuthModes,
  EAuthSteps,
  EAuthenticationErrorCodes,
  EErrorAlertType,
  authErrorHandler,
} from "@/helpers/authentication.helper";
// hooks
import { useOAuthConfig } from "@/hooks/use-oauth-config";
import { useInstance } from "@/hooks/store/use-instance";
// local imports
import { TermsAndConditions } from "../terms-and-conditions";
import { AuthBanner } from "./auth-banner";
import { AuthHeader, AuthHeaderBase } from "./auth-header";
import { EdgeSignInForm } from "./edge-sign-in";
import { AuthFormRoot } from "./form-root";

type TAuthRoot = {
  authMode: EAuthModes;
};

export const AuthRoot = observer(function AuthRoot(props: TAuthRoot) {
  //router
  const searchParams = useSearchParams();
  // query params
  const emailParam = searchParams.get("email");
  const invitation_id = searchParams.get("invitation_id");
  const workspaceSlug = searchParams.get("slug");
  const error_code = searchParams.get("error_code");
  // props
  const { authMode: currentAuthMode } = props;
  // states
  const [authMode, setAuthMode] = useState<EAuthModes | undefined>(undefined);
  const [authStep, setAuthStep] = useState<EAuthSteps>(EAuthSteps.EMAIL);
  const [email, setEmail] = useState(emailParam ? emailParam.toString() : "");
  const [errorInfo, setErrorInfo] = useState<TAuthErrorInfo | undefined>(undefined);
  const [askingCode, setAskingCode] = useState(false);
  // store hooks
  const { config } = useInstance();
  // derived values
  const oAuthActionText = authMode === EAuthModes.SIGN_UP ? "Sign up" : "Sign in";
  const { isOAuthEnabled, oAuthOptions } = useOAuthConfig(oAuthActionText);
  const isEmailBasedAuthEnabled = config?.is_email_password_enabled || config?.is_magic_login_enabled;
  const noAuthMethodsAvailable = !isOAuthEnabled && !isEmailBasedAuthEnabled;
  // Signing in on the edge server: email and password together (EdgeSignInForm). Sign-up and
  // emailed codes keep the step-by-step form.
  const useOneScreenSignIn =
    isEdgeBackend &&
    authMode === EAuthModes.SIGN_IN &&
    Boolean(config?.is_email_password_enabled) &&
    authStep !== EAuthSteps.UNIQUE_CODE;

  useEffect(() => {
    if (!authMode && currentAuthMode) setAuthMode(currentAuthMode);
  }, [currentAuthMode, authMode]);

  useEffect(() => {
    if (error_code && authMode) {
      const errorhandler = authErrorHandler(error_code?.toString() as EAuthenticationErrorCodes);
      if (errorhandler) {
        // password error handler
        if ([EAuthenticationErrorCodes.AUTHENTICATION_FAILED_SIGN_UP].includes(errorhandler.code)) {
          setAuthMode(EAuthModes.SIGN_UP);
          setAuthStep(EAuthSteps.PASSWORD);
        }
        if ([EAuthenticationErrorCodes.AUTHENTICATION_FAILED_SIGN_IN].includes(errorhandler.code)) {
          setAuthMode(EAuthModes.SIGN_IN);
          setAuthStep(EAuthSteps.PASSWORD);
        }
        // magic_code error handler
        if (
          [
            EAuthenticationErrorCodes.INVALID_MAGIC_CODE_SIGN_UP,
            EAuthenticationErrorCodes.INVALID_EMAIL_MAGIC_SIGN_UP,
            EAuthenticationErrorCodes.EXPIRED_MAGIC_CODE_SIGN_UP,
            EAuthenticationErrorCodes.EMAIL_CODE_ATTEMPT_EXHAUSTED_SIGN_UP,
          ].includes(errorhandler.code)
        ) {
          setAuthMode(EAuthModes.SIGN_UP);
          setAuthStep(EAuthSteps.UNIQUE_CODE);
        }
        if (
          [
            EAuthenticationErrorCodes.INVALID_MAGIC_CODE_SIGN_IN,
            EAuthenticationErrorCodes.INVALID_EMAIL_MAGIC_SIGN_IN,
            EAuthenticationErrorCodes.EXPIRED_MAGIC_CODE_SIGN_IN,
            EAuthenticationErrorCodes.EMAIL_CODE_ATTEMPT_EXHAUSTED_SIGN_IN,
          ].includes(errorhandler.code)
        ) {
          setAuthMode(EAuthModes.SIGN_IN);
          setAuthStep(EAuthSteps.UNIQUE_CODE);
        }

        setErrorInfo(errorhandler);
      }
    }
  }, [error_code, authMode]);

  if (!authMode) return <></>;

  if (noAuthMethodsAvailable) {
    return (
      <AuthContainer>
        <AuthHeaderBase
          header="No authentication methods available"
          subHeader="Please contact your administrator to enable authentication for your instance."
        />
      </AuthContainer>
    );
  }

  return (
    <AuthContainer>
      {!useOneScreenSignIn && errorInfo && errorInfo?.type === EErrorAlertType.BANNER_ALERT && (
        <AuthBanner message={errorInfo.message} handleBannerData={(value) => setErrorInfo(value)} />
      )}
      <AuthHeader
        workspaceSlug={workspaceSlug?.toString() || undefined}
        invitationId={invitation_id?.toString() || undefined}
        invitationEmail={email || undefined}
        authMode={authMode}
        currentAuthStep={authStep}
      />
      {isOAuthEnabled && !askingCode && (
        <OAuthOptions
          options={oAuthOptions}
          compact={authStep === EAuthSteps.PASSWORD}
          showDivider={isEmailBasedAuthEnabled}
        />
      )}
      {useOneScreenSignIn ? (
        <EdgeSignInForm
          initialEmail={email}
          error={errorInfo?.message}
          onEmailChange={setEmail}
          askingCode={askingCode}
          setAskingCode={setAskingCode}
        />
      ) : (
        isEmailBasedAuthEnabled && (
          <AuthFormRoot
            authStep={authStep}
            authMode={authMode}
            email={email}
            setEmail={setEmail}
            setAuthMode={setAuthMode}
            setAuthStep={setAuthStep}
            setErrorInfo={setErrorInfo}
            currentAuthMode={currentAuthMode}
          />
        )
      )}
      {isEdgeBackend && authMode === EAuthModes.SIGN_IN && <SingleSignOnLink email={email} />}
      <TermsAndConditions authType={authMode} />
    </AuthContainer>
  );
});

const SSO_REFUSALS: Record<string, string> = {
  sso_not_configured: "Single sign-on isn't set up for that email domain. Sign in another way.",
  sso_provider_unreachable: "Your company's login page isn't answering. Please try again shortly.",
  invalid_email: "Enter your work email address.",
};

/** Sends someone at a company with single sign-on to its identity provider. */
function SingleSignOnLink({ email }: { email: string }) {
  const [busy, setBusy] = useState(false);
  const start = async () => {
    const address = email.trim() || window.prompt("Your work email address")?.trim() || "";
    if (!address) return;
    setBusy(true);
    const error = await edgeStartSso(address);
    setBusy(false);
    if (error)
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Can't use single sign-on",
        message: SSO_REFUSALS[error] ?? "Please try again.",
      });
  };
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void start()}
      className="text-center text-13 font-semibold text-accent-primary hover:underline"
    >
      {busy ? "Opening your company's login…" : "Log in with single sign-on (SSO)"}
    </button>
  );
}

function AuthContainer({ children }: { children: React.ReactNode }) {
  return (
    // A card in the middle of the page.
    <div className="flex w-full flex-grow flex-col items-center justify-center px-4 py-12">
      <div className="relative flex w-full max-w-[25rem] flex-col gap-6 rounded-2xl border border-subtle bg-surface-1 px-6 py-8 shadow-raised-200 sm:px-9 sm:py-10">
        {children}
      </div>
    </div>
  );
}
