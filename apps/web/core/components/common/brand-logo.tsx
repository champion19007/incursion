// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { cn } from "@incursion/utils";
import asana from "@/app/assets/logos/asana-logo.svg?url";
import bitbucket from "@/app/assets/logos/bitbucket-logo.svg?url";
import discord from "@/app/assets/logos/discord-logo.svg?url";
import gitea from "@/app/assets/logos/gitea-logo.svg?url";
import github from "@/app/assets/logos/github-logo.svg?url";
import gitlab from "@/app/assets/logos/gitlab-logo.svg?url";
import gogs from "@/app/assets/logos/gogs-logo.png?url";
import jira from "@/app/assets/logos/jira-logo.svg?url";
import make from "@/app/assets/logos/make-logo.svg?url";
import mcp from "@/app/assets/logos/mcp-logo.svg?url";
import n8n from "@/app/assets/logos/n8n-logo.svg?url";
import pivotal from "@/app/assets/logos/pivotal-logo.svg?url";
import sentry from "@/app/assets/logos/sentry-logo.svg?url";
import slack from "@/app/assets/logos/slack-logo.svg?url";
import teams from "@/app/assets/logos/teams-logo.svg?url";
import trello from "@/app/assets/logos/trello-logo.svg?url";
import zapier from "@/app/assets/logos/zapier-logo.svg?url";

const LOGOS = {
  asana,
  bitbucket,
  discord,
  gitea,
  github,
  gitlab,
  gogs,
  jira,
  make,
  mcp,
  n8n,
  pivotal,
  sentry,
  slack,
  teams,
  trello,
  zapier,
};
export type TBrand = keyof typeof LOGOS;

/** The small square a logo, or an icon where there is no brand, sits on. */
export const LOGO_TILE =
  "grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-subtle bg-white text-[#3f3f46]";

/** A product's logo in its own colours, on white so that it reads the same in every theme. Always beside its name. */
export function BrandLogo({ brand, className }: { brand: TBrand; className?: string }) {
  return (
    <span className={cn(LOGO_TILE, className)}>
      <img src={LOGOS[brand]} alt="" className="size-[62%] object-contain" />
    </span>
  );
}
