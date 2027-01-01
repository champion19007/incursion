// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { Kanban, Target, Wallet } from "lucide-react";
import { CycleIcon, IntakeIcon, PageIcon, ViewsIcon } from "@incursion/propel/icons";
import { setPromiseToast } from "@incursion/propel/toast";
import type { IProject } from "@incursion/types";
import { ToggleSwitch } from "@incursion/ui";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsSection } from "@/components/settings/section";
import { useProject } from "@/hooks/store/use-project";

type TFeature = {
  property: keyof IProject;
  title: string;
  description: string;
  /** Who it is for, so a project admin can tell if they need it. */
  forWhom: string;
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
        description: "Plan what gets done in each time box and track progress.",
        forWhom: "Teams that work in fixed time boxes, such as two-week sprints.",
        icon: CycleIcon,
      },
      {
        property: "page_view",
        title: "Pages",
        description: "Documents for this project with a shared editor, found under Docs.",
        forWhom: "Every team: specs, meeting notes and decisions kept next to the work.",
        icon: PageIcon,
      },
      {
        property: "inbox_view",
        title: "Intake",
        description: "A queue where requests wait to be accepted or declined.",
        forWhom: "Teams that take requests from other people and review them before they become work.",
        icon: IntakeIcon,
      },
    ],
  },
  {
    title: "Advanced",
    description: "For bigger projects and teams that need more.",
    features: [
      {
        property: "issue_views_view",
        title: "Views",
        description: "Saved filters for work items that anyone in the project can open.",
        forWhom: "People who check the same filtered list often, such as the team's open bugs.",
        icon: ViewsIcon,
      },
      {
        property: "agile_view",
        title: "Agile planning",
        description: "A backlog, sprints with story points, a board with WIP limits, and reports.",
        forWhom: "Scrum or kanban teams that estimate in story points and track velocity.",
        icon: Kanban,
      },
      {
        property: "planning_view",
        title: "Goals & ideas",
        description: "Goals with measurable key results, plus an ideas list, found under Docs.",
        forWhom: "Leads who set goals for the quarter and collect ideas from the team.",
        icon: Target,
      },
      {
        property: "costs_view",
        title: "Budget & costs",
        description: "A planned budget and recorded expenses, seen only by project admins.",
        forWhom: "Projects with a budget to track, such as client or funded work.",
        icon: Wallet,
      },
    ],
  },
];

/** Every optional part of a project with its switch. Shown in settings and right after creating a project. */
export const ProjectFeatures = observer(function ProjectFeatures(props: { workspaceSlug: string; projectId: string }) {
  const { workspaceSlug, projectId } = props;
  const { getProjectById, updateProject } = useProject();
  const project = getProjectById(projectId);

  const change = (feature: TFeature, on: boolean) =>
    setPromiseToast(updateProject(workspaceSlug, projectId, { [feature.property]: on }), {
      loading: "Saving...",
      success: { title: `${feature.title} is ${on ? "on" : "off"}` },
      error: { title: `Could not turn ${feature.title} ${on ? "on" : "off"}`, message: () => "Please try again." },
    });

  return GROUPS.map((group) => (
    <SettingsSection key={group.title} title={group.title} description={group.description}>
      {group.features.map((feature) => (
        <SettingsControlItem
          key={feature.property}
          title={
            <span className="flex items-center gap-2">
              <feature.icon className="size-4 text-tertiary" />
              {feature.title}
            </span>
          }
          description={
            <>
              {feature.description}
              <span className="mt-0.5 block text-tertiary">For: {feature.forWhom}</span>
            </>
          }
          toggle
          control={
            <ToggleSwitch
              value={!!project?.[feature.property]}
              onChange={(on) => change(feature, on)}
              disabled={!project}
              size="md"
            />
          }
        />
      ))}
    </SettingsSection>
  ));
});
