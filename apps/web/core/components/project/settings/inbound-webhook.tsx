/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { copyTextToClipboard } from "@incursion/utils";
import { askFirst } from "@/components/common/confirm";
import { SettingsControlItem } from "@/components/settings/control-item";

type Props = {
  workspaceSlug: string;
  projectId: string;
  /** An integration with an address of its own; without it, the project's general address. */
  tool?: { id: string; name: string };
};
type TAddresses = { url: string; email: string | null };

/** One secret address, with a button to copy it. */
const Address = ({ value }: { value: string }) => (
  <div className="flex items-center gap-2 px-4 pb-3.5">
    <code className="truncate rounded-sm bg-layer-1 px-2 py-1 text-12">{value}</code>
    <Button
      variant="secondary"
      size="sm"
      onClick={() =>
        void copyTextToClipboard(value).then(() =>
          setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied", message: "It will not be shown again." })
        )
      }
    >
      Copy
    </Button>
  </div>
);

/**
 * Project settings > General (admins): a secret address that creates work items from Zapier, Make, Sentry, forms,
 * and one for email when the server receives it. Integrations shows it too, once for each tool.
 */
export function ProjectInboundWebhook({ workspaceSlug, projectId, tool }: Props) {
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/inbound${tool ? `?tool=${tool.id}` : ""}`;
  const state = useSWR(["inbound-hook", projectId, tool?.id], async () => {
    const response = await fetch(base, { credentials: "same-origin" });
    return response.ok ? ((await response.json()) as { enabled: boolean; takesEmail: boolean }) : null;
  });
  const [made, setMade] = useState<TAddresses | null>(null);

  const create = async () => {
    const replace =
      !state.data?.enabled ||
      (await askFirst({
        title: "Replace the address",
        content: "The current address stops working at once. Put the new one wherever you used it.",
        action: "Replace",
      }));
    if (!replace) return;
    const response = await fetch(base, { method: "POST", credentials: "same-origin" });
    if (!response.ok) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not created", message: "Only project admins can do this." });
      return;
    }
    setMade((await response.json()) as TAddresses);
    await state.mutate();
  };

  const turnOff = async () => {
    const yes = await askFirst({
      title: "Turn off work items from other tools",
      content:
        "Anything sent to the project's addresses stops creating work items. Turning it on again makes new addresses.",
      action: "Turn off",
    });
    if (!yes) return;
    await fetch(base, { method: "DELETE", credentials: "same-origin" });
    setMade(null);
    await state.mutate();
  };

  if (state.isLoading) return null;
  if (!state.data)
    return (
      <p role="alert" className="text-13 text-secondary">
        This could not be loaded.{" "}
        <button type="button" className="underline hover:text-primary" onClick={() => void state.mutate()}>
          Try again
        </button>
      </p>
    );
  return (
    <div>
      <SettingsControlItem
        title={tool ? `Address for ${tool.name}` : "Create work items from other tools"}
        description={
          tool ? (
            "Anyone who has it can add work items here, so keep it private. They land in Intake when the project uses it, up to 60 an hour."
          ) : (
            <>
              A secret address that turns any POST with JSON <code>{'{ "title", "description", "priority" }'}</code>{" "}
              into a work item, for Zapier, Make, n8n, Sentry or your own forms. Requests land in intake when it is on.
              Up to 60 an hour.
              {state.data.takesEmail && (
                <>
                  {" "}
                  You also get a secret email address: the subject becomes the title and the text the description, up to
                  1 MB, without attachments. Anyone who knows it can send work items, and the sender shown is not
                  checked.
                </>
              )}
            </>
          )
        }
        control={
          <div className="flex gap-2">
            {state.data.enabled && (
              <Button variant="secondary" size="lg" onClick={() => void turnOff()}>
                Turn off
              </Button>
            )}
            <Button variant="secondary" size="lg" onClick={() => void create()}>
              {state.data.enabled ? "Replace address" : "Create address"}
            </Button>
          </div>
        }
      />
      {made && <Address value={made.url} />}
      {!tool && made?.email && <Address value={made.email} />}
    </div>
  );
}
