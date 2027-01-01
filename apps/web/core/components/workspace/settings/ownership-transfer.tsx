/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { SettingsSection } from "@/components/settings/section";
import { useMember } from "@/hooks/store/use-member";
import { useUser } from "@/hooks/store/user";

type TOwnership = { ownerId: string | null; pending: { toUserId: string; expiresAt: number } | null };

const ownershipUrl = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/ownership`;

const request = async (slug: string, init?: RequestInit) => {
  const response = await fetch(ownershipUrl(slug), {
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    ...init,
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(String(body.error ?? "failed"));
  return body;
};

/** Workspace settings > General: the owner hands the workspace to another admin, who accepts by email. */
export const WorkspaceOwnershipTransfer = observer(function WorkspaceOwnershipTransfer() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { data: me } = useUser();
  const {
    workspace: { workspaceMemberIds, getWorkspaceMemberDetails },
  } = useMember();
  const ownership = useSWR(
    slug ? ["workspace-ownership", slug] : null,
    async () => (await request(slug)) as TOwnership
  );
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);

  if (!ownership.data) return null;
  const nameOf = (userId: string | null) =>
    (userId && getWorkspaceMemberDetails(userId)?.member?.display_name) || "another member";
  const isOwner = ownership.data.ownerId === me?.id;
  const admins = (workspaceMemberIds ?? []).filter(
    (userId) => userId !== me?.id && getWorkspaceMemberDetails(userId)?.role === 20
  );

  const send = async () => {
    setBusy(true);
    try {
      const result = await request(slug, { method: "POST", body: JSON.stringify({ userId: choice }) });
      setToast({
        type: result.emailSent ? TOAST_TYPE.SUCCESS : TOAST_TYPE.WARNING,
        title: result.emailSent ? "Request sent" : "Request saved, but not emailed",
        message: result.emailSent
          ? `${nameOf(choice)} has 7 days to accept from the email.`
          : "The email could not be sent. Try again later.",
      });
      await ownership.mutate();
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not send the request", message: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await fetch(ownershipUrl(slug), { method: "DELETE", credentials: "same-origin" });
      await ownership.mutate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection title="Ownership">
      <div className="flex flex-col gap-3 p-4">
        {!isOwner && <p className="text-13 text-secondary">{nameOf(ownership.data.ownerId)} owns this workspace.</p>}
        {isOwner && ownership.data.pending && (
          <div className="flex flex-wrap items-center gap-3 text-13">
            <span>
              Waiting for {nameOf(ownership.data.pending.toUserId)} to accept, until{" "}
              {new Date(ownership.data.pending.expiresAt * 1000).toLocaleDateString()}.
            </span>
            <Button variant="secondary" size="lg" onClick={() => void cancel()} disabled={busy}>
              Cancel request
            </Button>
          </div>
        )}
        {isOwner && !ownership.data.pending && (
          <>
            <p className="text-13 text-secondary">
              You own this workspace. Hand it to another admin: they accept from an email, and you stay an admin.
            </p>
            {admins.length === 0 ? (
              <p className="text-13 text-secondary">Make someone an admin first.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="New owner"
                  value={choice}
                  onChange={(e) => setChoice(e.target.value)}
                  className="h-9 rounded-lg border border-subtle bg-surface-1 px-2.5 text-13"
                >
                  <option value="">Choose an admin…</option>
                  {admins.map((userId) => (
                    <option key={userId} value={userId}>
                      {nameOf(userId)}
                    </option>
                  ))}
                </select>
                <Button variant="primary" size="lg" disabled={!choice || busy} onClick={() => void send()}>
                  Send transfer request
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </SettingsSection>
  );
});
