// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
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
  const copy = () => {
    if (!window.confirm("Replace the access rules of every other workspace you are an admin of with these?")) return;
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
    <div className="flex max-w-xl flex-col gap-3 border-t border-subtle pt-6">
      <div>
        <h4 className="text-body-sm-medium text-primary">Access rules</h4>
        <p className="text-caption-md-regular text-secondary">
          Checked on every request, for the app, the API and connected AI tools. Changes take up to 30 seconds. A tab
          that is already open keeps its live connection until it reconnects.
        </p>
      </div>
      {has("required_two_factor") && (
        <label className="flex items-center gap-2 text-13">
          <input
            type="checkbox"
            checked={required ?? policy.require_two_factor}
            onChange={(event) => setRequired(event.target.checked)}
          />
          Everyone must use two-factor sign-in (single sign-on counts)
        </label>
      )}
      {has("ip_limits") && (
        <>
          <label htmlFor="ip-ranges" className="text-13">
            Only these IP addresses can open this workspace
          </label>
          <textarea
            id="ip-ranges"
            rows={4}
            spellCheck={false}
            placeholder={"Any address. To limit it, add one per line:\n203.0.113.0/24"}
            value={text}
            onChange={(event) => setRanges(event.target.value)}
            className="font-mono rounded-md border border-subtle bg-surface-1 px-3 py-2 text-13"
          />
          <p className="text-12 text-secondary">
            Your address now is <code className="text-primary select-all">{policy.your_ip}</code>
          </p>
        </>
      )}
      <div className="flex gap-2">
        <Button variant="primary" size="sm" loading={busy} disabled={!changed} onClick={() => void save()}>
          Save
        </Button>
        {has("central_rules") && (
          <Button variant="secondary" size="sm" disabled={busy || changed} onClick={copy}>
            Copy to my other workspaces
          </Button>
        )}
      </div>
    </div>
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
  return (
    <div className="flex flex-col gap-3 border-t border-subtle pt-6">
      <div>
        <h4 className="text-body-sm-medium text-primary">Prove your domains</h4>
        <p className="max-w-prose text-caption-md-regular text-secondary">
          Single sign-on and SCIM only work for domains your company controls. Add the TXT record below where your
          domain&apos;s DNS is managed, then check it.
        </p>
      </div>
      {data?.length === 0 && <p className="text-13 text-secondary">Add an approved domain above first.</p>}
      {data?.map(({ domain, proved, record }) => (
        <div key={domain} className="flex max-w-xl flex-col gap-2 rounded-md border border-subtle p-3 text-13">
          <div className="flex items-center justify-between gap-2">
            <span className="text-primary">{domain}</span>
            {proved ? (
              <span className="text-secondary">Proved</span>
            ) : (
              <Button variant="secondary" size="sm" loading={busy === domain} onClick={() => void check(domain)}>
                Check record
              </Button>
            )}
          </div>
          {!proved && (
            <dl className="grid grid-cols-[4rem_1fr] gap-1 text-12">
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
    </div>
  );
}
