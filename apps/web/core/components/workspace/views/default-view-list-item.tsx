/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { Bell, Layers, PenLine, UserCheck } from "lucide-react";
import { useTranslation } from "@incursion/i18n";

type Props = { view: { key: string; i18n_label: string } };

/** What each built-in view lists, shown under its name so the choice is obvious at a glance. */
const ABOUT: Record<string, { icon: LucideIcon; text: string }> = {
  "all-issues": { icon: Layers, text: "Every work item in the projects you belong to." },
  assigned: { icon: UserCheck, text: "Work items assigned to you, across projects." },
  created: { icon: PenLine, text: "Work items you created, wherever they are now." },
  subscribed: { icon: Bell, text: "Work items you follow for updates." },
};

export const GlobalDefaultViewListItem = observer(function GlobalDefaultViewListItem(props: Props) {
  const { view } = props;
  const { workspaceSlug } = useParams();
  const { t } = useTranslation();
  const about = ABOUT[view.key] ?? { icon: Layers, text: "" };

  return (
    <Link
      href={`/${workspaceSlug}/workspace-views/${view.key}`}
      className="group flex flex-col gap-3 rounded-lg border border-subtle bg-layer-1 p-4 transition-colors hover:border-strong hover:bg-layer-1-hover"
    >
      <span className="grid size-8 place-items-center rounded-md bg-accent-subtle text-accent-primary">
        <about.icon className="size-4" />
      </span>
      <span className="flex flex-col gap-1">
        <span className="text-14 font-bold text-primary">{t(view.i18n_label)}</span>
        <span className="text-12 leading-5 text-secondary">{about.text}</span>
      </span>
    </Link>
  );
});
