// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Check } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { WorkspacePageHead } from "@/components/core/page-title";
import { planningInput } from "@/components/planning/styles";
import { attempt, PRO_FEATURES, usePlan, workspaceApi, type TProFeature } from "@/components/pro/plan";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";

function PlanPage() {
  const slug = useParams().workspaceSlug?.toString() ?? "";
  const { currentWorkspace } = useWorkspace();
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const { plan, reload } = usePlan(slug);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  if (workspaceUserInfo && !allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE))
    return <NotAuthorizedView />;

  const isPro = !!plan?.features.length;
  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    const done = await attempt(change);
    setBusy(false);
    return done;
  };
  const saveKey = async () => {
    if (!(await run(() => workspaceApi(slug, "customers/license", "PUT", { key })))) return;
    setKey("");
    await reload();
    setToast({ type: TOAST_TYPE.SUCCESS, title: "Incursion Pro is on" });
  };
  const openBilling = () =>
    run(async () => window.location.assign((await workspaceApi<{ url: string }>(slug, "plan/billing", "POST")).url));

  return (
    <SettingsContentWrapper hugging>
      <WorkspacePageHead title="Plan" />
      <div className="flex w-full flex-col gap-6">
        <SettingsHeading title="Plan" description="What this workspace can use, and how to turn on Incursion Pro." />
        {plan && !plan.available && (
          <p className="text-13 text-secondary">
            This server runs the open source edition. Incursion Pro is not part of it.
          </p>
        )}
        {plan?.available && (
          <>
            <section className="flex flex-col gap-3 rounded-lg border border-subtle p-4">
              <h4 className="text-body-sm-medium text-primary">{isPro ? "Incursion Pro is on" : "Incursion Pro"}</h4>
              <ul className="grid gap-2 text-13 sm:grid-cols-2">
                {(Object.keys(PRO_FEATURES) as TProFeature[]).map((feature) => {
                  const on = plan.features.includes(feature);
                  return (
                    <li key={feature} className={`flex items-center gap-2 ${on ? "text-primary" : "text-secondary"}`}>
                      <Check className={`size-3.5 shrink-0 ${on ? "" : "invisible"}`} aria-hidden />
                      {PRO_FEATURES[feature]}
                      <span className="sr-only">{on ? "included" : "not included"}</span>
                    </li>
                  );
                })}
              </ul>
              {plan.billing?.on && (
                <div>
                  <Button variant={isPro ? "secondary" : "primary"} loading={busy} onClick={() => void openBilling()}>
                    {plan.billing.paying ? "Manage payment" : "Buy Incursion Pro"}
                  </Button>
                </div>
              )}
            </section>
            {!plan.billing?.paying && (
              <form
                className="flex max-w-xl flex-col gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveKey();
                }}
              >
                <label htmlFor="license-key" className="text-body-sm-medium text-primary">
                  {isPro ? "Replace the license key" : "Have a license key?"}
                </label>
                <p className="text-12 text-secondary">
                  A key works only for the workspace ID it was made for:{" "}
                  <code className="break-all text-primary select-all">{currentWorkspace?.id}</code>
                </p>
                <div className="flex gap-2">
                  <input
                    id="license-key"
                    required
                    autoComplete="off"
                    value={key}
                    onChange={(event) => setKey(event.target.value)}
                    className={planningInput}
                  />
                  <Button type="submit" variant="secondary" size="xl" loading={busy}>
                    Save key
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(PlanPage);
