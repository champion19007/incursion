// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ReactNode } from "react";
import Link from "next/link";
import { getButtonStyling } from "@incursion/propel/button";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsLoading } from "@/components/settings/loading";
import { SettingsSection } from "@/components/settings/section";
import { planWith, PRO_FEATURES, usePlan, type TProFeature } from "./plan";

/** A Pro setting: itself when the plan includes it, else a line saying how to get it. */
export function ProOnly({
  workspaceSlug,
  feature,
  children,
}: {
  workspaceSlug: string;
  feature: TProFeature;
  children: ReactNode;
}) {
  const { plan, error, reload, has } = usePlan(workspaceSlug);
  if (!plan) return <SettingsLoading className="mt-6" error={error} onRetry={reload} rows={1} />;
  if (has(feature)) return children;
  return (
    <SettingsSection>
      <SettingsControlItem
        title={PRO_FEATURES[feature]}
        description={
          plan.available
            ? `Included in the ${planWith(plan, feature) ?? "paid"} plan.`
            : "Part of a paid plan, which this server does not have."
        }
        control={
          plan.available && (
            <Link href={`/${workspaceSlug}/settings/plan/`} className={getButtonStyling("secondary", "lg")}>
              See your plan
            </Link>
          )
        }
      />
    </SettingsSection>
  );
}

/** Stands in for a workspace whose access rules shut this person out, and says what to do. */
export function AccessGuard({ workspaceSlug, children }: { workspaceSlug: string; children: ReactNode }) {
  const { error } = usePlan(workspaceSlug);
  const needsCode = error?.code === "two_factor_setup_required";
  if (!needsCode && error?.code !== "ip_not_allowed") return children;
  return (
    <main className="grid h-full w-full place-items-center p-6">
      <div className="flex max-w-md flex-col gap-3 text-center">
        <h1 className="text-18 font-semibold text-primary">
          {needsCode ? "Turn on two-factor sign-in" : "Not available from this network"}
        </h1>
        <p className="text-13 text-secondary">
          {needsCode
            ? "This workspace asks everyone to use two-factor sign-in. Set it up on your account, then come back."
            : "This workspace can only be opened from addresses its admins chose. Connect to your company's network or VPN, or ask an admin."}
        </p>
        {needsCode && (
          <Link href="/settings/profile/security/" className="text-13 text-accent-primary hover:underline">
            Open account security
          </Link>
        )}
        <Link href="/" className="text-13 text-secondary hover:underline">
          Other workspaces
        </Link>
      </div>
    </main>
  );
}
