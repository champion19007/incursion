// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef } from "react";
import { observer } from "mobx-react";
import { mutate } from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import type { TButtonVariant } from "@incursion/propel/button";
import { useCommandPalette } from "@/hooks/store/use-command-palette";

/** Opens the app's own "create cycle" dialog and shows the new sprint once it closes. */
export const NewSprintButton = observer(function NewSprintButton({
  projectId,
  variant = "secondary",
}: {
  projectId: string;
  variant?: TButtonVariant;
}) {
  const { t } = useTranslation();
  const { isCreateCycleModalOpen, toggleCreateCycleModal } = useCommandPalette();
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !isCreateCycleModalOpen)
      void mutate((key) => Array.isArray(key) && key[0] === "agile-cycles" && key[2] === projectId);
    wasOpen.current = isCreateCycleModalOpen;
  }, [isCreateCycleModalOpen, projectId]);
  return (
    <Button variant={variant} size="xl" onClick={() => toggleCreateCycleModal(true)}>
      {t("agile.backlog.new_sprint")}
    </Button>
  );
});
