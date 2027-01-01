/**
 * Copyright (c) 2026-present Incursion contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { Button } from "@incursion/propel/button";
import { setToast, TOAST_TYPE } from "@incursion/propel/toast";
import { EModalPosition, EModalWidth, Input, ModalCore } from "@incursion/ui";

type Props = { isOpen: boolean; onClose: () => void };
type TWorkspaceCreation = "everyone" | "admins";
type TSettings = { workspaceCreation: TWorkspaceCreation; attachmentCapMb: number | null };

const CREATION_CHOICES: { value: TWorkspaceCreation; label: string; hint: string }[] = [
  { value: "everyone", label: "Everyone", hint: "Anyone with an account can create a workspace." },
  { value: "admins", label: "Instance admins only", hint: "Others are told to ask an instance admin." },
];

/** Instance admins: soft guardrails for this server (GET/PUT /api/admin/settings). Nothing is limited
 * until an admin turns it on here. */
export function InstanceSettingsModal(props: Props) {
  const { isOpen, onClose } = props;
  const [creation, setCreation] = useState<TWorkspaceCreation>("everyone");
  const [cap, setCap] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "saving" | "failed">("loading");

  useEffect(() => {
    if (!isOpen) return;
    // oxlint-disable-next-line react/set-state-in-effect -- clears the last result each time the dialog opens
    setStatus("loading");
    const load = async () => {
      const response = await fetch("/api/admin/settings", { credentials: "same-origin" });
      if (!response.ok) throw new Error(String(response.status));
      const settings = (await response.json()) as TSettings;
      setCreation(settings.workspaceCreation);
      setCap(settings.attachmentCapMb === null ? "" : String(settings.attachmentCapMb));
      setStatus("ready");
    };
    load().catch(() => setStatus("failed"));
  }, [isOpen]);

  const capValue = cap.trim() === "" ? null : Number(cap);
  const capInvalid = capValue !== null && !(Number.isInteger(capValue) && capValue > 0);

  const save = async () => {
    setStatus("saving");
    const response = await fetch("/api/admin/settings", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspaceCreation: creation, attachmentCapMb: capValue }),
    }).catch(() => null);
    setStatus("ready");
    if (!response?.ok) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: "The settings could not be saved." });
      return;
    }
    setToast({ type: TOAST_TYPE.SUCCESS, title: "Saved", message: "Instance settings apply right away." });
    onClose();
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.TOP} width={EModalWidth.XL}>
      <div className="flex flex-col gap-5 p-5">
        <div>
          <h3 className="text-16 font-medium">Instance settings</h3>
          <p className="text-13 text-secondary">
            Optional guardrails for everyone on this server. Users and workspaces stay unlimited.
          </p>
        </div>

        {status === "failed" ? (
          <p className="text-13 text-danger-primary">The settings could not be loaded.</p>
        ) : (
          <>
            <fieldset className="flex flex-col gap-2" disabled={status !== "ready"}>
              <legend className="mb-2 text-13 font-medium">Who can create workspaces</legend>
              {CREATION_CHOICES.map((choice) => (
                <label key={choice.value} className="flex cursor-pointer items-start gap-2 text-13">
                  <input
                    type="radio"
                    name="workspace-creation"
                    value={choice.value}
                    className="mt-1"
                    checked={creation === choice.value}
                    onChange={() => setCreation(choice.value)}
                  />
                  <span>
                    {choice.label}
                    <span className="block text-11 text-secondary">{choice.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="flex flex-col gap-1">
              <label htmlFor="attachment-cap" className="text-13 font-medium">
                Storage per workspace (MB)
              </label>
              <Input
                id="attachment-cap"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                placeholder="No limit"
                value={cap}
                onChange={(e) => setCap(e.target.value)}
                hasError={capInvalid}
                disabled={status !== "ready"}
                className="w-40"
              />
              <span className={capInvalid ? "text-11 text-danger-primary" : "text-11 text-secondary"}>
                {capInvalid
                  ? "Enter a whole number of megabytes, or leave it empty."
                  : "Attachments and images in documents. Leave empty for no limit."}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={() => void save()} disabled={status !== "ready" || capInvalid}>
                {status === "saving" ? "Saving…" : "Save"}
              </Button>
            </div>
          </>
        )}
      </div>
    </ModalCore>
  );
}
