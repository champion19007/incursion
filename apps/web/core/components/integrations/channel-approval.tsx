/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
import useSWR, { mutate } from "swr";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import { agileButton } from "@/components/agile/primitives";

type TOffers = { connect?: { slack?: boolean; discord?: boolean }; slackAppUrl?: string | null };

/** What this server can connect with one approval (apps/edge/src/routes/sign-in.ts, /api/auth/config). */
export const useIntegrationOffers = () =>
  useSWR<TOffers>("/api/auth/config", async (path: string) => {
    const response = await fetch(path, { credentials: "same-origin" });
    if (!response.ok) throw new Error("not loaded");
    return response.json();
  });

const APPS = { Slack: "slack", Discord: "discord" } as const;

/** Connects a channel by approving it at Slack or Discord; nothing where this server has no app there. */
export function ChannelApproval({
  name,
  workspaceSlug,
  projectId,
}: {
  name: string;
  workspaceSlug: string;
  projectId: string;
}) {
  const app = name in APPS ? APPS[name as keyof typeof APPS] : null;
  const { data } = useIntegrationOffers();
  const [status, setStatus] = useState<"idle" | "saving" | "connected">("idle");
  const [error, setError] = useState("");
  // Every open tab hears the answer; only the one that asked connects the channel.
  const asked = useRef(false);
  const offered = app !== null && data?.connect?.[app] === true;

  // The approval window sends the channel's address here (server: auth/page.ts).
  useEffect(() => {
    if (!app) return;
    const channel = new BroadcastChannel(`connect-${app}`);
    channel.addEventListener("message", (event: MessageEvent<string>) => {
      if (!asked.current) return;
      asked.current = false;
      setStatus("saving");
      setError("");
      agileService
        .createConnection(workspaceSlug, projectId, { provider: "slack", webhook_url: event.data })
        .then(() => {
          setStatus("connected");
          return mutate(["agile-connections", workspaceSlug, projectId]);
        })
        .catch((cause: unknown) => {
          setStatus("idle");
          setError(planningError(cause));
        });
    });
    return () => channel.close();
  }, [app, workspaceSlug, projectId]);

  if (!offered) return null;
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={agileButton}
        disabled={status === "saving"}
        onClick={() => {
          asked.current = true;
          window.open(`/api/connect/${app}/start`, "_blank", "popup,width=760,height=800");
        }}
      >
        {status === "connected" ? `Connect another ${name} channel` : `Connect ${name}`}
      </button>
      <p className="text-12 leading-5 text-secondary">
        Choose a channel in {name} and approve. New work items, status changes and comments in this project are posted
        there.
      </p>
      {status === "connected" && <output className="block text-13">Connected. The next change is posted there.</output>}
      {error && (
        <p role="alert" className="text-13 text-danger-primary">
          {error}
        </p>
      )}
      <p className="pt-2 text-12 text-tertiary">Or paste a webhook address yourself:</p>
    </div>
  );
}
