// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { observer } from "mobx-react";
import { QRCodeSVG } from "qrcode.react";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Input } from "@incursion/ui";
import { copyTextToClipboard } from "@incursion/utils";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsSection } from "@/components/settings/section";
import { twoFactorError } from "@/edge";
import { useUser } from "@/hooks/store/user";

type TStatus = { on: boolean; recoveryCodesLeft: number; emailProved: boolean };

const PATH = "/api/auth/two-factor";

/** 160 random bits in base32, the form authenticator apps take. */
const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[byte & 31]).join(
    ""
  );

/** Throws the server's error code. */
const post = async (path: string, body: Record<string, unknown>) => {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; recoveryCodes?: string[] };
  if (!response.ok) throw new Error(data.error);
  return data;
};

const copy = async (text: string, what: string) => {
  await copyTextToClipboard(text);
  setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied", message: `${what} copied to the clipboard.` });
};

/** Profile > Security: a code from an authenticator app when signing in. */
export const TwoFactor = observer(function TwoFactor() {
  const { data: user } = useUser();
  const status = useSWR<TStatus>(PATH, async () => {
    const response = await fetch(PATH, { credentials: "same-origin" });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  });
  // One of these is open at a time; all closed is the plain row.
  const [key, setKey] = useState<string>();
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>();
  const [turningOff, setTurningOff] = useState(false);

  if (!status.data || !user) return null;
  const { on, recoveryCodesLeft, emailProved } = status.data;

  const emailLink = async () => {
    try {
      await post("/api/auth/magic-link", { email: user.email });
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Check your email", message: `We sent a link to ${user.email}.` });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not send the link", message: "Please try again later." });
    }
  };

  let row = { description: "Off. Set it up with any authenticator app.", control: <></> };
  if (on)
    row = {
      description: `On. ${recoveryCodesLeft} recovery ${recoveryCodesLeft === 1 ? "code" : "codes"} left. For new ones, turn it off and set it up again.`,
      control: (
        <Button variant="secondary" size="lg" onClick={() => setTurningOff(true)}>
          Turn off
        </Button>
      ),
    };
  else if (!emailProved)
    row = {
      description:
        "First open a sign-in link we email you, to show this address is yours. That link removes your password, signs out your other devices and deletes your API tokens, so set a new password afterwards.",
      control: (
        <Button variant="secondary" size="lg" onClick={() => void emailLink()}>
          Email me a link
        </Button>
      ),
    };
  else
    row.control = (
      <Button variant="primary" size="lg" onClick={() => setKey(newKey())}>
        Set up
      </Button>
    );

  return (
    <SettingsSection
      title="Two-factor sign-in"
      description="Ask for a code from your phone after your password or an email link."
    >
      <SettingsControlItem
        title="Authenticator app"
        description={row.description}
        control={!key && !recoveryCodes && !turningOff && row.control}
      />
      {key && (
        <CodeForm
          submitLabel="Turn on"
          askPassword={!user.is_password_autoset}
          onCancel={() => setKey(undefined)}
          onSubmit={async (code, password) => {
            const result = await post(PATH, { key, code, password });
            setRecoveryCodes(result.recoveryCodes);
            setKey(undefined);
            await status.mutate();
          }}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            {/* White in the dark theme too: many scanners need dark on light. */}
            <div className="w-fit shrink-0 rounded-lg border border-subtle bg-[#fff] p-3">
              <QRCodeSVG
                value={`otpauth://totp/Incursion:${encodeURIComponent(user.email)}?secret=${key}&issuer=Incursion`}
                size={148}
                title="QR code for your authenticator app"
              />
            </div>
            <div className="flex min-w-0 flex-col items-start gap-2 text-13 text-secondary">
              <p>Scan this with your authenticator app. If you can&apos;t scan it, type this key into the app:</p>
              <code className="font-mono text-13 break-words text-primary">{key.match(/.{4}/g)?.join(" ")}</code>
              <Button variant="secondary" onClick={() => void copy(key, "Key")}>
                Copy key
              </Button>
            </div>
          </div>
        </CodeForm>
      )}
      {recoveryCodes && (
        <div className="flex flex-col items-start gap-4 p-4">
          <div className="flex flex-col gap-1">
            <h4 className="text-13 font-medium text-primary">Save your recovery codes</h4>
            <p className="text-13 text-secondary">
              Each one signs you in once if you lose your phone. Keep them somewhere safe: they won&apos;t be shown
              again.
            </p>
          </div>
          <ul className="grid w-full grid-cols-1 gap-x-8 gap-y-1.5 rounded-lg border border-subtle bg-surface-1 p-4 text-13 text-primary sm:grid-cols-2">
            {recoveryCodes.map((code) => (
              <li key={code}>
                <code className="font-mono">{code}</code>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" onClick={() => void copy(recoveryCodes.join("\n"), "Recovery codes")}>
              Copy codes
            </Button>
            <Button variant="primary" size="lg" onClick={() => setRecoveryCodes(undefined)}>
              I saved them
            </Button>
          </div>
        </div>
      )}
      {turningOff && (
        <CodeForm
          submitLabel="Turn off"
          onCancel={() => setTurningOff(false)}
          onSubmit={async (code) => {
            await post(`${PATH}/turn-off`, { code });
            setTurningOff(false);
            await status.mutate();
          }}
        >
          <p className="text-13 text-secondary">
            Enter a code from your authenticator app, or a recovery code, to turn this off.
          </p>
        </CodeForm>
      )}
      <p className="px-4 py-3 text-12 text-tertiary">
        Signing in with Google, GitHub or GitLab doesn&apos;t ask for this code. Turn on two-step sign-in in that
        account instead.
      </p>
    </SettingsSection>
  );
});

function CodeForm(props: {
  children: ReactNode;
  submitLabel: string;
  askPassword?: boolean;
  onCancel: () => void;
  onSubmit: (code: string, password: string) => Promise<void>;
}) {
  const { children, submitLabel, askPassword, onCancel, onSubmit } = props;
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit(code, password);
    } catch (refused) {
      setError(twoFactorError((refused as Error).message));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5 p-4">
      {children}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {askPassword && (
          <div className="flex flex-col gap-2">
            <label htmlFor="two-factor-password" className="text-13">
              Your password
            </label>
            <Input
              id="two-factor-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <label htmlFor="two-factor-code" className="text-13">
            Code from the app
          </label>
          <Input
            id="two-factor-code"
            autoComplete="one-time-code"
            required
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-13 text-danger-primary">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!code.trim()}>
          {submitLabel}
        </Button>
        <Button variant="secondary" size="lg" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
