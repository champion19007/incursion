// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import useSWR from "swr";
import { Check } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { ToggleSwitch } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { askFirst } from "@/components/common/confirm";
import { agileTextarea } from "@/components/agile/primitives";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsSection } from "@/components/settings/section";
import { attempt, usePlan, workspaceApi } from "./plan";

type TPolicy = { ip_ranges: string[]; require_two_factor: boolean; your_ip: string };

/** Workspace settings > Security: which addresses may open the workspace, and whether two-factor is a must. */
export function AccessRules({ workspaceSlug }: { workspaceSlug: string }) {
  const { has } = usePlan(workspaceSlug);
  const saved = useSWR(["access-policy", workspaceSlug], () => workspaceApi<TPolicy>(workspaceSlug, "access-policy"));
  const [ranges, setRanges] = useState<string | null>(null);
  const [required, setRequired] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  if (!saved.data) return null;
  const policy = saved.data;
  const text = ranges ?? policy.ip_ranges.join("\n");
  const changed = ranges !== null || required !== null;

  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    await attempt(change);
    setBusy(false);
  };
  const save = () =>
    run(async () => {
      const next = await workspaceApi<TPolicy>(workspaceSlug, "access-policy", "PUT", {
        ip_ranges: text.split(/[\s,]+/).filter(Boolean),
        require_two_factor: required ?? policy.require_two_factor,
      });
      await saved.mutate(next, { revalidate: false });
      setRanges(null);
      setRequired(null);
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Access rules saved" });
    });
  const copy = async () => {
    const yes = await askFirst({
      title: "Copy to your other workspaces",
      content: "This replaces the access rules of every other workspace you are an admin of with these.",
      action: "Replace rules",
    });
    if (!yes) return;
    void run(async () => {
      const { workspaces } = await workspaceApi<{ workspaces: { name: string; error: string | null }[] }>(
        workspaceSlug,
        "access-policy/copy",
        "POST"
      );
      const failed = workspaces.filter((one) => one.error).map((one) => one.name);
      const done = workspaces.length - failed.length;
      setToast({
        type: failed.length ? TOAST_TYPE.ERROR : TOAST_TYPE.SUCCESS,
        title: `Copied to ${done} ${done === 1 ? "workspace" : "workspaces"}`,
        message: failed.length ? `Not copied (check their plan and rules): ${failed.join(", ")}` : undefined,
      });
    });
  };

  return (
    <SettingsSection
      title="Access rules"
      description="Checked on every request, for the app, the API and connected AI tools. Changes take up to 30 seconds. A tab that is already open keeps its live connection until it reconnects."
    >
      {has("required_two_factor") && (
        <SettingsControlItem
          title="Require two-factor sign-in"
          description="Everyone needs a second step to open this workspace. Single sign-on counts."
          toggle
          control={
            <ToggleSwitch
              size="md"
              value={required ?? policy.require_two_factor}
              onChange={setRequired}
              label="Require two-factor sign-in"
            />
          }
        />
      )}
      {has("ip_limits") && (
        <div className="flex flex-col gap-2 px-4 py-4">
          <label htmlFor="ip-ranges" className="text-14 font-medium text-primary">
            Allowed IP addresses
          </label>
          <p className="text-13 text-secondary">
            One address or range per line. Leave it empty to allow any. Your address now is{" "}
            <code className="text-primary select-all">{policy.your_ip}</code>
          </p>
          <textarea
            id="ip-ranges"
            rows={4}
            spellCheck={false}
            placeholder="203.0.113.0/24"
            value={text}
            onChange={(event) => setRanges(event.target.value)}
            className={cn(agileTextarea, "font-mono")}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2 px-4 py-3.5">
        <Button variant="primary" size="lg" loading={busy} disabled={!changed} onClick={() => void save()}>
          Save
        </Button>
        {has("central_rules") && (
          <Button variant="secondary" size="lg" disabled={busy || changed} onClick={copy}>
            Copy to my other workspaces
          </Button>
        )}
      </div>
    </SettingsSection>
  );
}

type TProof = { domain: string; proved: boolean; record: { name: string; value: string } };

/** Workspace settings > Security: proves an approved domain by DNS, which single sign-on and SCIM need. */
export function DomainProofs({ workspaceSlug }: { workspaceSlug: string }) {
  const { data, mutate } = useSWR(
    ["domain-proofs", workspaceSlug],
    async () => (await workspaceApi<{ domains: TProof[] }>(workspaceSlug, "domains/proofs")).domains
  );
  const [busy, setBusy] = useState("");
  const check = async (domain: string) => {
    setBusy(domain);
    if (await attempt(() => workspaceApi(workspaceSlug, `domains/proofs/${encodeURIComponent(domain)}`, "POST")))
      await mutate();
    setBusy("");
  };
  if (!data) return null;
  return (
    <SettingsSection
      title="Prove your domains"
      description="Single sign-on and SCIM only work for domains your company controls. Add the TXT record where your domain's DNS is managed, then check it."
    >
      {data.length === 0 && <p className="px-4 py-3.5 text-13 text-tertiary">Add an approved domain above first.</p>}
      {data.map(({ domain, proved, record }) => (
        <div key={domain} className="flex flex-col gap-3 px-4 py-3.5 text-13">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-primary">{domain}</span>
            {proved ? (
              <span className="flex items-center gap-1.5 text-secondary">
                <Check className="size-3.5" aria-hidden /> Proved
              </span>
            ) : (
              <Button variant="secondary" size="lg" loading={busy === domain} onClick={() => void check(domain)}>
                Check record
              </Button>
            )}
          </div>
          {!proved && (
            <dl className="grid grid-cols-[4rem_1fr] gap-1 rounded-lg bg-layer-1 p-3 text-12">
              <dt className="text-secondary">Name</dt>
              <dd className="break-all select-all">{record.name}</dd>
              <dt className="text-secondary">Type</dt>
              <dd>TXT</dd>
              <dt className="text-secondary">Value</dt>
              <dd className="break-all select-all">{record.value}</dd>
            </dl>
          )}
        </div>
      ))}
    </SettingsSection>
  );
}
