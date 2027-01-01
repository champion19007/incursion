/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import { MoreHorizontal, Star } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import type { IFavorite } from "@incursion/types";
import { CustomMenu } from "@incursion/ui";
// helpers
import { cn } from "@incursion/utils";

type Props = {
  menuRef: React.RefObject<HTMLDivElement>;
  isMenuActive: boolean;
  favorite: IFavorite;
  onChange: (value: boolean) => void;
  handleRemoveFromFavorites: (favorite: IFavorite) => void;
};

export const FavoriteItemQuickAction = observer(function FavoriteItemQuickAction(props: Props) {
  const { menuRef, isMenuActive, onChange, handleRemoveFromFavorites, favorite } = props;
  // translation
  const { t } = useTranslation();

  return (
    <CustomMenu
      customButton={
        <span ref={menuRef} className="grid place-items-center rounded-sm p-0.5 text-placeholder hover:bg-layer-1">
          <MoreHorizontal className="size-4" />
        </span>
      }
      menuButtonOnClick={() => onChange(!isMenuActive)}
      className={cn(
        "pointer-events-none flex-shrink-0 opacity-0 group-hover/project-item:pointer-events-auto group-hover/project-item:opacity-100",
        {
          "pointer-events-auto opacity-100": isMenuActive,
        }
      )}
      customButtonClassName="grid place-items-center"
      placement="bottom-start"
      ariaLabel={t("aria_labels.projects_sidebar.toggle_quick_actions_menu")}
    >
      <CustomMenu.MenuItem onClick={() => handleRemoveFromFavorites(favorite)}>
        <span className="flex items-center justify-start gap-2">
          <Star className="h-3.5 w-3.5 flex-shrink-0 fill-(--bg-warning-primary) stroke-(--bg-warning-primary)" />
          <span>Remove from favorites</span>
        </span>
      </CustomMenu.MenuItem>
    </CustomMenu>
  );
});
