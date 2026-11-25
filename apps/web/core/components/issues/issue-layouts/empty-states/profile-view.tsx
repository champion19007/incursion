/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// components
import { useTranslation } from "@plane/i18n";
import { EmptyStateDetailed } from "@plane/propel/empty-state";

const FALLBACK: Record<string, { title: string; description: string }> = {
  voted: {
    title: "No votes yet",
    description: "Work items this person voted for show up here.",
  },
};

// TODO: If projectViewId changes, everything breaks. Figure out a better way to handle this.
export const ProfileViewEmptyState = observer(function ProfileViewEmptyState() {
  // plane hooks
  const { t } = useTranslation();
  // store hooks
  const { profileViewId } = useParams();

  if (!profileViewId) return null;
  // A view without translations (Voted) falls back to English rather than showing the key.
  const text = (part: "title" | "description") => {
    const key = `profile.empty_state.${profileViewId.toString()}.${part}`;
    const translated = t(key);
    return translated === key ? (FALLBACK[profileViewId.toString()]?.[part] ?? "") : translated;
  };

  return <EmptyStateDetailed assetKey="work-item" title={text("title")} description={text("description")} />;
});
