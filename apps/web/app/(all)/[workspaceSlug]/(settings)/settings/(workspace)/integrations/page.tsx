/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Link } from "react-router";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { WorkspaceSettingsTabHeader } from "@/components/settings/workspace/tab-header";

/** Workspace settings > Integrations: what connects to Incursion, and where each one is set up. */
function IntegrationsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const items: { name: string; what: string; where: string; href?: string }[] = [
    {
      name: "GitHub, GitLab, Gitea and Gogs",
      what: "Pull requests that mention a work item link back, move it to In Progress when opened and Done when merged.",
      where: "Each project: Agile planning > Connections",
    },
    {
      name: "Slack, Discord and Microsoft Teams",
      what: "Posts a project's changes to a channel.",
      where: "Each project: Agile planning > Connections",
    },
    {
      name: "Zapier, Make, n8n, Sentry and forms",
      what: "A secret address per project creates work items from anything that can send a web request.",
      where: "Each project: Project settings > General > Create work items from other tools",
    },
    {
      name: "Webhooks",
      what: "Sends workspace events to any address you choose.",
      where: "Workspace settings > Webhooks",
      href: `/${slug}/settings/webhooks`,
    },
    {
      name: "Import from Trello, Jira, Asana, Pivotal, CSV or GitHub",
      what: "Brings existing work into a project.",
      where: "Workspace settings > Import",
      href: `/${slug}/settings/imports`,
    },
    {
      name: "API and MCP",
      what: "Scripts and AI assistants work with your data using a personal access token.",
      where: "Profile > Personal Access Tokens",
      href: "/settings/profile/api-tokens",
    },
  ];
  return (
    <SettingsContentWrapper header={<WorkspaceSettingsTabHeader tab="integrations" />} hugging>
      <WorkspacePageHead title="Integrations" />
      <div className="flex w-full flex-col gap-y-4">
        <SettingsHeading
          title="Integrations"
          description="What connects to this workspace, and where to set each one up."
        />
        <ul className="flex flex-col divide-y divide-subtle rounded-md border border-subtle">
          {items.map((item) => (
            <li key={item.name} className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-13 font-medium">{item.name}</span>
              <span className="text-12 text-secondary">{item.what}</span>
              {item.href ? (
                <Link to={item.href} className="text-12 text-accent-primary hover:underline">
                  {item.where}
                </Link>
              ) : (
                <span className="text-12 text-tertiary">{item.where}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(IntegrationsPage);
