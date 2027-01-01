/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Loader } from "@incursion/ui";
import { isEdgeBackend } from "@/edge/config";

type TJoinable = { workspaces: { id: string; slug: string; name: string }[]; emailProved: boolean };

/** Workspaces that approved this person's email domain, to join without an invite. */
export function JoinByDomain() {
  const joinable = useSWR(isEdgeBackend ? "joinable-workspaces" : null, async () => {
    const response = await fetch("/api/users/me/joinable-workspaces", { credentials: "same-origin" });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()) as TJoinable;
  });
  const [joining, setJoining] = useState("");

  const join = async (slug: string) => {
    setJoining(slug);
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/join`, {
        method: "POST",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(String(response.status));
      // A full load, so the workspace list and its local copy start fresh.
      window.location.assign(`/${slug}`);
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not join", message: "Please try again." });
      setJoining("");
    }
  };

  const data = joinable.data;
  if (joinable.isLoading) return <Loader.Item height="96px" />;
  if (!data)
    return (
      <p role="alert" className="text-13 text-secondary">
        This could not be loaded.{" "}
        <button type="button" className="underline hover:text-primary" onClick={() => void joinable.mutate()}>
          Try again
        </button>
      </p>
    );
  if (data.workspaces.length === 0)
    return (
      <div className="rounded-md border border-subtle p-4">
        <h2 className="text-14 font-medium text-primary">No workspaces to join yet</h2>
        <p className="mt-1 text-13 leading-5 text-secondary">
          Ask an admin to invite you by email, or to let your company&apos;s email addresses join.
        </p>
      </div>
    );
  return (
    <div className="flex w-full flex-col gap-3 rounded-md border border-subtle p-4">
      <h2 className="text-14 font-medium text-primary">Your company is on Incursion</h2>
      {!data.emailProved && (
        <p className="text-12 text-secondary">
          To join, sign out and sign in again with an email link (or Google). That proves the address is yours.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {data.workspaces.map((workspace) => (
          <li key={workspace.id} className="flex items-center justify-between gap-3">
            <span className="text-13">{workspace.name}</span>
            <Button
              variant="primary"
              size="sm"
              disabled={!data.emailProved || joining !== ""}
              loading={joining === workspace.slug}
              onClick={() => void join(workspace.slug)}
            >
              Join
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
