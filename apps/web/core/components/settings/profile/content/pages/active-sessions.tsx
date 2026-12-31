/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { SettingsLoading } from "@/components/settings/loading";
import { SETTINGS_CARD, SettingsSection } from "@/components/settings/section";

type TSession = { id: string; method: string; device: string; createdAt: number; current: boolean };

const METHOD: Record<string, string> = {
  password: "Password",
  magic_link: "Email link",
  google: "Google",
  sso: "Single sign-on",
};

const request = async (path: string, method = "GET") => {
  const response = await fetch(path, { method, credentials: "same-origin" });
  if (!response.ok) throw new Error(String(response.status));
  return response.status === 204 ? null : ((await response.json()) as { sessions: TSession[] });
};

/** Profile > Security: where this account is signed in, with a way to sign the others out. */
export function ActiveSessions() {
  const sessions = useSWR("auth-sessions", async () => (await request("/api/auth/sessions"))?.sessions ?? []);

  const signOut = async (path: string, method: string) => {
    try {
      await request(path, method);
      await sessions.mutate();
      // Other devices notice within about 30 seconds (servers cache sessions that long).
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Signed out", message: "Those devices will be signed out shortly." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not sign out", message: "Please try again." });
    }
  };

  const others = (sessions.data ?? []).filter((session) => !session.current);
  return (
    <SettingsSection title="Active sessions" description="Where you are signed in." card={false}>
      {!sessions.data && <SettingsLoading error={sessions.error} onRetry={sessions.mutate} rows={2} />}
      <ul className={sessions.data && SETTINGS_CARD}>
        {(sessions.data ?? []).map((session) => (
          <li key={session.id} className="flex items-center justify-between gap-4 px-4 py-4">
            <div className="flex flex-col gap-1">
              <span className="text-14 font-medium text-primary">
                {session.device}
                {session.current && <span className="ml-2 text-11 text-accent-primary">This device</span>}
              </span>
              <span className="text-13 text-secondary">
                {METHOD[session.method] ?? session.method} · signed in{" "}
                {new Date(session.createdAt * 1000).toLocaleDateString()}
              </span>
            </div>
            {!session.current && (
              <Button
                variant="secondary"
                size="lg"
                onClick={() => void signOut(`/api/auth/sessions/${encodeURIComponent(session.id)}`, "DELETE")}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      {others.length > 1 && (
        <div className="mt-3">
          <Button
            variant="secondary"
            size="lg"
            onClick={() => void signOut("/api/auth/sessions/revoke-others", "POST")}
          >
            Sign out all other sessions
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
