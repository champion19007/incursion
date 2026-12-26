/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { X } from "lucide-react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";

const REFUSALS: Record<string, string> = {
  invalid_domain: "That is not a domain. Use the part after the @, such as acme.com.",
  public_email_domain: "Anyone can get an address there. Approve your company's own domain instead.",
  too_many_domains: "Up to 10 domains.",
  domain_not_proved:
    "You can only add the domain of your own email address. If this is yours, sign in with an email link or Google first.",
};

const domainsUrl = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/domains`;

/** Workspace settings > Security: people at these domains join without an invitation (Linear-style). */
export function ApprovedDomains({ workspaceSlug }: { workspaceSlug: string }) {
  const saved = useSWR(["workspace-domains", workspaceSlug], async () => {
    const response = await fetch(domainsUrl(workspaceSlug), { credentials: "same-origin" });
    return ((await response.json()) as { domains?: string[] }).domains ?? [];
  });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (domains: string[]) => {
    setBusy(true);
    try {
      const response = await fetch(domainsUrl(workspaceSlug), {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ domains }),
      });
      const body = (await response.json().catch(() => ({}))) as { domains?: string[]; error?: string };
      if (!response.ok) {
        setToast({
          type: TOAST_TYPE.ERROR,
          title: "Not saved",
          message: REFUSALS[body.error ?? ""] ?? "Please try again.",
        });
        return;
      }
      await saved.mutate(body.domains, { revalidate: false });
      setDraft("");
    } finally {
      setBusy(false);
    }
  };

  const domains = saved.data ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h4 className="text-body-sm-medium text-primary">Approved email domains</h4>
        <p className="text-caption-md-regular text-secondary">
          Anyone with a verified address at these domains can join this workspace as a member, without an invitation.
          They prove the address by signing in with an email link or Google. You can add the domain of your own address,
          proved the same way.
        </p>
      </div>
      {domains.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {domains.map((domain) => (
            <li key={domain} className="flex items-center gap-1 rounded-sm border border-subtle px-2 py-1 text-13">
              {domain}
              <button
                type="button"
                aria-label={`Remove ${domain}`}
                disabled={busy}
                onClick={() => void save(domains.filter((d) => d !== domain))}
                className="text-tertiary hover:text-primary"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim()) void save([...domains, draft]);
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="acme.com"
          aria-label="Domain to approve"
          className="w-64 rounded-md border border-subtle bg-transparent px-3 py-1.5 text-13"
        />
        <Button variant="secondary" size="sm" type="submit" loading={busy} disabled={!draft.trim()}>
          Add domain
        </Button>
      </form>
    </div>
  );
}
