/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Every optional feature of a project, as switches on one page. Turning one off hides it and keeps its data.

import { observer } from "mobx-react";
import { Kanban, Target, Wallet } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { CycleIcon, IntakeIcon, ModuleIcon, PageIcon, ViewsIcon } from "@plane/propel/icons";
import type { IProject } from "@plane/types";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { ProjectSettingsFeatureControlItem } from "@/components/settings/project/content/feature-control-item";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import type { Route } from "./+types/page";
import { FeaturesProjectSettingsHeader } from "./header";

type TFeature = {
  property: keyof IProject;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
};

const GROUPS: { title: string; description: string; features: TFeature[] }[] = [
  {
    title: "Everyday",
    description: "What most teams turn on.",
    features: [
      {
        property: "cycle_view",
        title: "Cycles",
        description: "Adds a Cycles tab: plan what gets done in each time box and track progress.",
        icon: CycleIcon,
      },
      {
        property: "page_view",
        title: "Pages",
        description: "Adds a Pages tab with a shared editor for documents.",
        icon: PageIcon,
      },
      {
        property: "inbox_view",
        title: "Intake",
        description: "Adds an Intake queue where requests wait to be accepted or declined.",
        icon: IntakeIcon,
      },
    ],
  },
  {
    title: "Advanced",
    description: "For bigger projects and teams that need more.",
    features: [
      {
        property: "module_view",
        title: "Modules",
        description: "Adds a Modules tab for grouping work items.",
        icon: ModuleIcon,
      },
      {
        property: "issue_views_view",
        title: "Views",
        description: "Adds saved filters for work items that anyone in the project can open.",
        icon: ViewsIcon,
      },
      {
        property: "agile_view",
        title: "Agile planning",
        description: "A backlog, sprints with story points, a board with WIP limits, and reports.",
        icon: Kanban,
      },
      {
        property: "planning_view",
        title: "Goals & ideas",
        description: "Goals with measurable key results, plus an ideas list.",
        icon: Target,
      },
      {
        property: "costs_view",
        title: "Budget & costs",
        description: "A planned budget and recorded expenses, seen only by project admins.",
        icon: Wallet,
      },
    ],
  },
];

function FeaturesSettingsPage({ params }: Route.ComponentProps) {
  const { workspaceSlug, projectId } = params;
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const { currentProjectDetails } = useProject();
  const canPerformProjectAdminActions = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT);

  if (workspaceUserInfo && !canPerformProjectAdminActions) {
    return <NotAuthorizedView section="settings" isProjectView className="h-auto" />;
  }

  return (
    <SettingsContentWrapper header={<FeaturesProjectSettingsHeader />}>
      <PageHead title={currentProjectDetails?.name ? `${currentProjectDetails.name} settings - Features` : undefined} />
      <SettingsHeading
        title="Features"
        description="Turn on only what this project needs. Turning a feature off hides it again without deleting anything."
      />
      <div className="mt-7 flex flex-col gap-8">
        {GROUPS.map((group) => (
          <section key={group.title} aria-label={group.title} className="flex flex-col gap-3">
            <div>
              <h3 className="text-body-sm-medium text-primary">{group.title}</h3>
              <p className="text-caption-md-regular text-tertiary">{group.description}</p>
            </div>
            <div className="overflow-hidden rounded-lg border border-subtle bg-layer-2">
              {group.features.map(({ property, title, description, icon: Icon }) => (
                <ProjectSettingsFeatureControlItem
                  key={property}
                  className="rounded-none border-x-0 border-t-0 bg-transparent py-4 last:border-b-0"
                  title={
                    <span className="flex items-center gap-2">
                      <Icon className="size-4 text-tertiary" />
                      {title}
                    </span>
                  }
                  description={description}
                  featureProperty={property}
                  projectId={projectId}
                  value={!!currentProjectDetails?.[property]}
                  workspaceSlug={workspaceSlug}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(FeaturesSettingsPage);
