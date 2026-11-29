// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@plane/propel/button";
import { edgePasswordAuth } from "@/edge";

const FIELD =
  "h-10 w-full rounded-lg border border-subtle bg-layer-1 px-3 text-14 text-primary placeholder:text-placeholder focus:border-accent-strong focus:outline-none";

/**
 * Email and password on one screen, then Log in (the edge server signs in with both at once). The
 * two-step Plane form is still used for sign-up and emailed codes.
 */
export function EdgeSignInForm({
  initialEmail,
  error,
  onEmailChange,
}: {
  initialEmail: string;
  error?: ReactNode;
  onEmailChange: (email: string) => void;
}) {
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next_path") ?? undefined;
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!email.trim() || !password) return;
        setBusy(true);
        // Navigates away on success, or back here with an error code.
        await edgePasswordAuth("sign-in", email.trim(), password, nextPath);
        setBusy(false);
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-13 font-bold text-primary">Email</span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            onEmailChange(event.target.value);
          }}
          placeholder="name@company.com"
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="flex items-center justify-between text-13 font-bold text-primary">
          Password
          <Link
            href={`/accounts/forgot-password?email=${encodeURIComponent(email)}`}
            className="text-12 font-semibold text-accent-primary hover:underline"
          >
            Forgot your password?
          </Link>
        </span>
        <span className="relative">
          <input
            type={showPassword ? "text" : "password"}
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Your password"
            className={`${FIELD} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-tertiary hover:text-primary"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </span>
      </label>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-danger-subtle bg-danger-subtle px-3 py-2 text-13 text-danger-primary"
        >
          {error}
        </p>
      )}
      <Button
        type="submit"
        variant="primary"
        size="xl"
        className="w-full"
        loading={busy}
        disabled={!email || !password}
      >
        {busy ? "Logging in…" : "Log in"}
      </Button>
    </form>
  );
}
