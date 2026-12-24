/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Link } from "react-router";
import { ClipboardList, FileSpreadsheet, KeyRound, Search, Webhook, type LucideIcon } from "lucide-react";
import { BrandLogo, LOGO_TILE, type TBrand } from "@/components/common/brand-logo";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";

/** `logos` are brands; an icon stands for what has none (a file format, our own API). */
type TIntegration = { logos: (TBrand | LucideIcon)[]; name: string; what: string; where: string; href?: string };

/** Workspace features > Integrations: a searchable catalog, grouped like Shortcut's, of what really connects today. */
function IntegrationsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const [query, setQuery] = useState("");
  const inProject = "Each project: Agile planning > Connections";
  const groups: { title: string; items: TIntegration[] }[] = [
    {
      title: "Code",
      items: [
        {
          logos: ["github"],
          name: "GitHub",
          what: "Pull requests show in Reviews, link to the work items they mention and move them along.",
          where: inProject,
        },
        {
          logos: ["gitlab"],
          name: "GitLab",
          what: "Merge requests show in Reviews, link to work items and close them when merged.",
          where: inProject,
        },
        {
          logos: ["bitbucket"],
          name: "Bitbucket",
          what: "Pull requests show in Reviews, link to work items and close them when merged.",
          where: inProject,
        },
        {
          logos: ["gitea", "gogs"],
          name: "Gitea and Gogs",
          what: "Self-hosted Git: the same Reviews and linking as GitHub.",
          where: inProject,
        },
      ],
    },
    {
      title: "Communication",
      items: [
        { logos: ["slack"], name: "Slack", what: "Posts a project's changes to a channel.", where: inProject },
        { logos: ["discord"], name: "Discord", what: "Posts a project's changes to a channel.", where: inProject },
        {
          logos: ["teams"],
          name: "Microsoft Teams",
          what: "Posts a project's changes to a channel.",
          where: inProject,
        },
      ],
    },
    {
      title: "Automations",
      items: [
        {
          logos: ["zapier", "make", "n8n"],
          name: "Zapier, Make and n8n",
          what: "A secret address per project creates work items from any automation tool.",
          where: "Each project: General > Create work items from other tools",
        },
        {
          logos: ["sentry", ClipboardList],
          name: "Sentry and forms",
          what: "Errors and form answers become work items through the same address.",
          where: "Each project: General > Create work items from other tools",
        },
      ],
    },
    {
      title: "Import",
      items: [
        {
          logos: ["trello", "jira", "asana", "pivotal", FileSpreadsheet, "github"],
          name: "Trello, Jira, Asana, Pivotal, CSV and GitHub",
          what: "Brings existing work into a project.",
          where: "Workspace > Imports",
          href: `/${slug}/settings/imports`,
        },
      ],
    },
    {
      title: "Developer",
      items: [
        {
          logos: [Webhook],
          name: "Webhooks",
          what: "Sends workspace events to any address you choose.",
          where: "Workspace > Webhooks and API",
          href: `/${slug}/settings/webhooks`,
        },
        {
          logos: [KeyRound, "mcp"],
          name: "API and MCP",
          what: "Scripts and AI assistants work with your data using a personal token.",
          where: "Account > API tokens",
          href: `/${slug}/settings/account/api-tokens`,
        },
      ],
    },
  ];
  const q = query.trim().toLowerCase();
  const shown = groups.flatMap(({ title, items }) => {
    const matches = items.filter((i) => `${i.name} ${i.what}`.toLowerCase().includes(q));
    return matches.length > 0 ? [{ title, items: matches }] : [];
  });

  return (
    <SettingsContentWrapper>
      <WorkspacePageHead title="Integrations" />
      <SettingsHeading
        title="Integrations"
        description="Connect this workspace with the tools your team already uses."
      />
      <label className="mt-6 flex h-9 w-full items-center gap-2 rounded-md border border-subtle px-2.5 text-13 focus-within:border-strong">
        <Search className="size-3.5 text-placeholder" aria-hidden />
        <input
          data-inline-input
          className="w-full bg-transparent outline-none placeholder:text-placeholder"
          placeholder="Search integrations…"
          aria-label="Search integrations"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {shown.length === 0 && <p className="mt-8 text-13 text-tertiary">No integration matches “{query}”.</p>}
      {shown.map((group) => (
        <section key={group.title} className="mt-8">
          <h2 className="mb-3 text-14 font-semibold">{group.title}</h2>
          <ul className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
            {group.items.map((item) => (
              <li key={item.name} className="flex flex-col rounded-xl border border-subtle bg-layer-2 p-4">
                <span className="mb-3 flex flex-wrap gap-1.5">
                  {item.logos.map((Logo) =>
                    typeof Logo === "string" ? (
                      <BrandLogo key={Logo} brand={Logo} />
                    ) : (
                      <span key={Logo.displayName} className={LOGO_TILE}>
                        <Logo className="size-[18px]" strokeWidth={1.75} aria-hidden />
                      </span>
                    )
                  )}
                </span>
                <span className="text-14 font-medium">{item.name}</span>
                <span className="mt-1 grow text-13 text-secondary">{item.what}</span>
                <div className="mt-3 border-t border-subtle pt-2.5 text-12">
                  {item.href ? (
                    <Link to={item.href} className="text-accent-primary hover:underline">
                      {item.where}
                    </Link>
                  ) : (
                    <span className="text-tertiary">{item.where}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </SettingsContentWrapper>
  );
}

export default observer(IntegrationsPage);
