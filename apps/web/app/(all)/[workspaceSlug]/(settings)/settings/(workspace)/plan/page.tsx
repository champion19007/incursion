// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Check } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { WorkspacePageHead } from "@/components/core/page-title";
import { agileInput } from "@/components/agile/primitives";
import {
  attempt,
  PLAN_NAMES,
  planWith,
  PRO_FEATURES,
  usePlan,
  workspaceApi,
  type TPlanName,
  type TProFeature,
} from "@/components/pro/plan";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsSection } from "@/components/settings/section";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";

/** What each part does, and where it is. */
const ABOUT: Record<TProFeature, string> = {
  customers: "Link what customers ask for to the work that answers it.",
  sso: "People sign in through your company's identity provider. Settings, Security.",
  scim: "Your directory adds and removes people for you. Settings, Security.",
  audit_log: "See who changed what, and download it. Settings, Audit log.",
  sla: "Promise how soon work gets done, and be told when it runs late. Project settings, SLAs.",
  ip_limits: "Only open the workspace from networks you choose. Settings, Security.",
  required_two_factor: "Nobody gets in without a second step. Settings, Security.",
  approvals: "Choose who may move work into a state. Project settings, States.",
  workspace_roles: "Limit what some members can do in every project. Settings, Roles.",
  central_rules: "Copy your access rules to your other workspaces. Settings, Security.",
};

const ABOUT_PLAN: Record<TPlanName, string> = {
  pro: "Adds the AI manager.",
  business: "Everything in Pro with twice the AI, and the features marked Business above.",
  enterprise: "Everything in Business with four times the AI, and the features marked Enterprise above.",
};

function PlanPage() {
  const slug = useParams().workspaceSlug?.toString() ?? "";
  const { currentWorkspace } = useWorkspace();
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const { plan, error, reload } = usePlan(slug);
  const [key, setKey] = useState("");
  const [refusal, setRefusal] = useState("");
  const [busy, setBusy] = useState(false);

  if (workspaceUserInfo && !allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE))
    return <NotAuthorizedView />;

  const billing = plan?.billing;
  const current = billing?.plan;
  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    const done = await attempt(change);
    setBusy(false);
    return done;
  };
  const saveKey = async () => {
    setRefusal("");
    setBusy(true);
    // Said beside the field: a toast here covers the Save key button.
    const saved = await workspaceApi(slug, "customers/license", "PUT", { key }).then(
      () => true,
      (reason: Error) => setRefusal(reason.message)
    );
    setBusy(false);
    if (!saved) return;
    setKey("");
    await reload();
    setToast({ type: TOAST_TYPE.SUCCESS, title: "License key saved" });
  };
  const openBilling = (chosen: TPlanName) =>
    run(async () =>
      window.location.assign((await workspaceApi<{ url: string }>(slug, "plan/billing", "POST", { plan: chosen })).url)
    );

  return (
    <SettingsContentWrapper>
      <WorkspacePageHead title="Plan" />
      <div className="flex w-full flex-col">
        <SettingsHeading title="Plan" description="What this workspace can use, and how to get more." />
        {!plan && <SettingsLoading className="mt-6" error={error} onRetry={reload} rows={6} />}
        {plan && !plan.available && (
          <p className="mt-6 text-13 text-secondary">
            This server runs the open source edition. Paid plans are not part of it.
          </p>
        )}
        {plan?.available && (
          <>
            <SettingsSection
              title={current ? `${PLAN_NAMES[current]} plan` : "Free plan"}
              description="Everything marked Included works in this workspace now."
            >
              {(Object.keys(PRO_FEATURES) as TProFeature[]).map((feature) => (
                <SettingsControlItem
                  key={feature}
                  title={PRO_FEATURES[feature]}
                  description={ABOUT[feature]}
                  control={
                    plan.features.includes(feature) ? (
                      <span className="flex items-center gap-1.5 text-13 text-secondary">
                        <Check className="size-3.5" aria-hidden /> Included
                      </span>
                    ) : (
                      <span className="text-13 text-tertiary">In {planWith(plan, feature) ?? "a paid plan"}</span>
                    )
                  }
                />
              ))}
            </SettingsSection>
            {billing?.on && billing.paying && current && (
              <div className="mt-4">
                <Button variant="secondary" size="lg" loading={busy} onClick={() => void openBilling(current)}>
                  Manage payment
                </Button>
              </div>
            )}
            {billing?.on && !billing.paying && (
              <SettingsSection
                title="Buy a plan"
                description="Paid each month for every member and admin. Guests are free. The price is on the next page."
              >
                {billing.plans
                  .filter(({ sold }) => sold)
                  .map(({ name }) => (
                    <SettingsControlItem
                      key={name}
                      title={PLAN_NAMES[name]}
                      description={ABOUT_PLAN[name]}
                      control={
                        <Button variant="secondary" size="lg" loading={busy} onClick={() => void openBilling(name)}>
                          Buy {PLAN_NAMES[name]}
                        </Button>
                      }
                    />
                  ))}
              </SettingsSection>
            )}
            {!billing?.paying && (
              <SettingsSection title="License key">
                <form
                  className="flex flex-col gap-2 px-4 py-3.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveKey();
                  }}
                >
                  <label htmlFor="license-key" className="text-body-sm-medium text-primary">
                    {current ? "Replace the license key" : "Have a license key?"}
                  </label>
                  <p className="text-12 text-secondary">
                    A key works only for the workspace ID it was made for:{" "}
                    <code className="break-all text-primary select-all">{currentWorkspace?.id}</code>
                  </p>
                  <p id="license-key-refusal" role="alert" className="text-13 text-danger-primary empty:hidden">
                    {refusal}
                  </p>
                  <div className="flex gap-2">
                    <input
                      id="license-key"
                      required
                      autoComplete="off"
                      value={key}
                      aria-invalid={!!refusal}
                      aria-describedby="license-key-refusal"
                      onChange={(event) => {
                        setKey(event.target.value);
                        setRefusal("");
                      }}
                      className={agileInput}
                    />
                    <Button type="submit" variant="secondary" size="xl" loading={busy}>
                      Save key
                    </Button>
                  </div>
                </form>
              </SettingsSection>
            )}
          </>
        )}
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(PlanPage);
