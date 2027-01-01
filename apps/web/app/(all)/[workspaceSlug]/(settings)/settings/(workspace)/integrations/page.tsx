/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Link } from "react-router";
import {
  Activity,
  ArrowRight,
  Figma,
  FileSpreadsheet,
  KeyRound,
  Search,
  Siren,
  SquarePlay,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import { AgileDialog } from "@/components/agile/primitives";
import { McpConnect } from "@/components/api-token/mcp-setup";
import { BrandLogo, LOGO_TILE, type TBrand } from "@/components/common/brand-logo";
import { useIntegrationOffers } from "@/components/integrations/channel-approval";
import { ConnectDialog, type TSetup } from "@/components/integrations/connect-dialog";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";

/** `logos` are brands; an icon stands for what has none (a file format, our own API). */
type TIntegration = { logos: (TBrand | LucideIcon)[]; name: string; what: string } & (
  | { href: string }
  | { external: string }
  | { setup: TSetup | "mcp" }
  | { ready: string }
);

const CARD_BOX = "flex h-full w-full flex-col rounded-xl border border-subtle bg-layer-2 p-4 text-left";
const CARD = `group ${CARD_BOX} outline-none transition-colors hover:border-strong hover:bg-layer-2-hover focus-visible:border-strong focus-visible:bg-layer-2-hover`;

/** Workspace features > Integrations: a searchable, grouped catalog of what really connects today. */
function IntegrationsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ name: string; setup: TSetup | "mcp" } | null>(null);
  const { data: offers } = useIntegrationOffers();
  const groups: { title: string; items: TIntegration[] }[] = [
    {
      title: "AI tools",
      items: [
        {
          logos: ["mcp"],
          name: "Claude, ChatGPT, Antigravity, Cursor and VS Code",
          what: "Ask an AI tool about your work and let it make changes for you. It sees only what you can.",
          setup: "mcp",
        },
      ],
    },
    {
      title: "Code",
      items: [
        {
          logos: ["github"],
          name: "GitHub",
          what: "Pull requests show in Reviews, link to the work items they mention and move them along.",
          setup: "github",
        },
        {
          logos: ["gitlab"],
          name: "GitLab",
          what: "Merge requests show in Reviews, link to work items and close them when merged.",
          setup: "gitlab",
        },
        {
          logos: ["bitbucket"],
          name: "Bitbucket",
          what: "Pull requests show in Reviews, link to work items and close them when merged.",
          setup: "bitbucket",
        },
        {
          logos: ["gitea", "gogs"],
          name: "Gitea and Gogs",
          what: "Self-hosted Git: the same Reviews and linking as GitHub.",
          setup: "gogs",
        },
      ],
    },
    {
      title: "Communication",
      items: [
        ...(offers?.slackAppUrl
          ? [
              {
                logos: ["slack" as const],
                name: "Slack app",
                what: "Give, follow up and finish tasks inside Slack, with private reminders and reports.",
                external: `${offers.slackAppUrl}?${new URLSearchParams({ workspace: slug })}`,
              },
            ]
          : []),
        { logos: ["slack"], name: "Slack", what: "Posts a project's changes to a channel.", setup: "slack" },
        { logos: ["discord"], name: "Discord", what: "Posts a project's changes to a channel.", setup: "slack" },
        {
          logos: ["teams"],
          name: "Microsoft Teams",
          what: "Posts a project's changes to a channel.",
          setup: "slack",
        },
      ],
    },
    {
      title: "Alerts",
      items: [
        { logos: ["sentry"], name: "Sentry", what: "Errors become work items.", setup: "sentry" },
        { logos: [Siren], name: "PagerDuty", what: "New incidents become work items.", setup: "pagerduty" },
        {
          logos: [Activity],
          name: "Datadog",
          what: "A monitor's alerts become work items.",
          setup: "datadog",
        },
      ],
    },
    {
      title: "Automations and forms",
      items: [
        {
          logos: ["zapier"],
          name: "Zapier",
          what: "Form answers, emails or sales from the apps Zapier knows become work items.",
          setup: "zapier",
        },
        {
          logos: ["make"],
          name: "Make",
          what: "A scenario creates work items from the apps Make knows.",
          setup: "make",
        },
        { logos: ["n8n"], name: "n8n", what: "A workflow creates work items, on your own server too.", setup: "n8n" },
      ],
    },
    {
      title: "Previews",
      items: [
        {
          logos: [Figma, SquarePlay],
          name: "Figma, Loom and YouTube",
          what: "Paste a link on its own line in a description, comment or doc, or add it to a work item's links. Share Figma files with anyone who has the link.",
          ready: "Nothing to set up",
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
          href: `/${slug}/settings/webhooks`,
        },
        {
          logos: [KeyRound],
          name: "API",
          what: "Scripts work with your data using a personal token.",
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
            {group.items.map((item) => {
              const body = (
                <>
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
                  <span className="mt-3 flex items-center gap-1 text-13 font-medium text-tertiary group-hover:text-primary group-focus-visible:text-primary">
                    {"ready" in item ? item.ready : "href" in item ? "Open" : "Connect"}
                    {!("ready" in item) && <ArrowRight className="size-3.5" aria-hidden />}
                  </span>
                </>
              );
              return (
                <li key={item.name}>
                  {"ready" in item ? (
                    <div className={CARD_BOX}>{body}</div>
                  ) : "setup" in item ? (
                    <button
                      type="button"
                      className={CARD}
                      onClick={() => setOpen({ name: item.name, setup: item.setup })}
                    >
                      {body}
                    </button>
                  ) : "external" in item ? (
                    <a href={item.external} className={CARD}>
                      {body}
                    </a>
                  ) : (
                    <Link to={item.href} className={CARD}>
                      {body}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {open?.setup === "mcp" ? (
        <AgileDialog title="Connect an AI tool" onClose={() => setOpen(null)}>
          <McpConnect />
        </AgileDialog>
      ) : (
        open && <ConnectDialog workspaceSlug={slug} name={open.name} setup={open.setup} onClose={() => setOpen(null)} />
      )}
    </SettingsContentWrapper>
  );
}

export default observer(IntegrationsPage);
