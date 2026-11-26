/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";

type TSso =
  | { configured: false; redirect_uri: string }
  | { configured: true; issuer: string; client_id: string; enforced: boolean; redirect_uri: string };

const REFUSALS: Record<string, string> = {
  invalid_issuer: "The issuer must be an https address, such as https://acme.okta.com.",
  client_id_required: "Enter the client ID from your identity provider.",
  client_secret_required: "Enter the client secret from your identity provider.",
  approved_domain_required: "Approve your company's email domain above before requiring single sign-on.",
};

const api = (slug: string, part: string) => `/api/workspaces/${encodeURIComponent(slug)}/${part}`;
const send = (url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
const refused = async (response: Response) => {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: REFUSALS[body.error ?? ""] ?? "Please try again." });
};
const copy = (text: string) =>
  void navigator.clipboard.writeText(text).then(() => setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied" }));

const field = "w-full rounded-md border border-subtle bg-transparent px-3 py-1.5 text-13";

/** Workspace settings > Security: OpenID Connect single sign-on (Okta, Entra ID, Google Workspace...). */
export function SingleSignOn({ workspaceSlug }: { workspaceSlug: string }) {
  const saved = useSWR(["workspace-sso", workspaceSlug], async () => {
    const response = await fetch(api(workspaceSlug, "sso"), { credentials: "same-origin" });
    return (await response.json()) as TSso;
  });
  const [issuer, setIssuer] = useState("");
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [enforced, setEnforced] = useState(false);
  const [busy, setBusy] = useState(false);
  const sso = saved.data;

  useEffect(() => {
    if (!sso?.configured) return;
    setIssuer(sso.issuer);
    setClientId(sso.client_id);
    setEnforced(sso.enforced);
  }, [sso]);

  const save = async () => {
    setBusy(true);
    try {
      const response = await send(api(workspaceSlug, "sso"), "PUT", {
        issuer,
        client_id: clientId,
        client_secret: secret,
        enforced,
      });
      if (!response.ok) return await refused(response);
      setSecret("");
      await saved.mutate();
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Single sign-on saved" });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Turn single sign-on off? People will sign in with email links, Google or passwords again."))
      return;
    setBusy(true);
    try {
      await send(api(workspaceSlug, "sso"), "DELETE");
      setIssuer("");
      setClientId("");
      setEnforced(false);
      await saved.mutate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-subtle pt-6">
      <div>
        <h4 className="text-body-sm-medium text-primary">Single sign-on (OpenID Connect)</h4>
        <p className="text-caption-md-regular text-secondary">
          People at your approved domains sign in through your identity provider: Okta, Microsoft Entra ID, Google
          Workspace, Auth0, OneLogin, JumpCloud or any OpenID Connect provider. Create a web app there with this
          redirect URI, then paste its details below.
        </p>
      </div>
      {sso && (
        <div className="flex items-center gap-2 text-13">
          <span className="text-secondary">Redirect URI</span>
          <code className="rounded-sm bg-layer-2 px-2 py-0.5">{sso.redirect_uri}</code>
          <button type="button" className="text-12 text-accent-primary" onClick={() => copy(sso.redirect_uri)}>
            Copy
          </button>
        </div>
      )}
      <form
        className="grid max-w-xl gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="flex flex-col gap-1 text-12 text-secondary">
          Issuer URL
          <input
            className={field}
            value={issuer}
            onChange={(e) => setIssuer(e.target.value)}
            placeholder="https://acme.okta.com"
          />
        </label>
        <label className="flex flex-col gap-1 text-12 text-secondary">
          Client ID
          <input className={field} value={clientId} onChange={(e) => setClientId(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-12 text-secondary">
          Client secret
          <input
            className={field}
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={sso?.configured ? "Saved. Leave empty to keep it." : ""}
          />
        </label>
        <label className="flex items-center gap-2 text-13 text-primary">
          <input type="checkbox" checked={enforced} onChange={(e) => setEnforced(e.target.checked)} />
          Require single sign-on for everyone at the approved domains (the workspace owner can still use a password)
        </label>
        <div className="flex gap-2">
          <Button
            variant="primary"
            size="sm"
            type="submit"
            loading={busy}
            disabled={!issuer.trim() || !clientId.trim()}
          >
            {sso?.configured ? "Save changes" : "Turn on single sign-on"}
          </Button>
          {sso?.configured && (
            <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => void remove()}>
              Turn off
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Workspace settings > Security: SCIM 2.0, so a directory adds and removes people automatically. */
export function ScimProvisioning({ workspaceSlug }: { workspaceSlug: string }) {
  const saved = useSWR(["workspace-scim", workspaceSlug], async () => {
    const response = await fetch(api(workspaceSlug, "scim"), { credentials: "same-origin" });
    return ((await response.json()) as { enabled?: boolean }).enabled === true;
  });
  const [shown, setShown] = useState<{ url: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (saved.data && !window.confirm("Make a new token? The directory stops working until it has the new one."))
      return;
    setBusy(true);
    try {
      const response = await send(api(workspaceSlug, "scim"), "POST");
      if (!response.ok) return await refused(response);
      setShown((await response.json()) as { url: string; token: string });
      await saved.mutate(true, { revalidate: false });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Turn SCIM off? Your directory will no longer add or remove people here.")) return;
    setBusy(true);
    try {
      await send(api(workspaceSlug, "scim"), "DELETE");
      setShown(null);
      await saved.mutate(false, { revalidate: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-subtle pt-6">
      <div>
        <h4 className="text-body-sm-medium text-primary">User provisioning (SCIM 2.0)</h4>
        <p className="text-caption-md-regular text-secondary">
          Your directory adds people to this workspace when they are assigned the app, and removes them, ending every
          session, when they are unassigned or leave. {saved.data ? "SCIM is on." : "SCIM is off."}
        </p>
      </div>
      {shown && (
        <div className="flex max-w-xl flex-col gap-2 rounded-md border border-subtle p-3 text-13">
          <p className="text-secondary">Copy the token now. It is not shown again.</p>
          {(
            [
              ["SCIM base URL", shown.url],
              ["Bearer token", shown.token],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-secondary">{label}</span>
              <code className="truncate rounded-sm bg-layer-2 px-2 py-0.5">{value}</code>
              <button type="button" className="text-12 text-accent-primary" onClick={() => copy(value)}>
                Copy
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" loading={busy} onClick={() => void create()}>
          {saved.data ? "Make a new token" : "Turn on SCIM"}
        </Button>
        {saved.data && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void remove()}>
            Turn off
          </Button>
        )}
      </div>
    </div>
  );
}
