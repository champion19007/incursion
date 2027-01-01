/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";

import { useTranslation } from "@incursion/i18n";
import { PlusIcon } from "@incursion/propel/icons";
import { Row } from "@incursion/ui";
import type { TQuickAddIssueButton } from "../root";

export const ListQuickAddIssueButton = observer(function ListQuickAddIssueButton(props: TQuickAddIssueButton) {
  const { onClick, isEpic = false } = props;
  const { t } = useTranslation();
  return (
    <Row
      className="flex h-9 w-full cursor-pointer items-center gap-2 bg-layer-transparent text-tertiary transition-colors hover:bg-layer-transparent-hover hover:text-secondary"
      onClick={onClick}
    >
      <PlusIcon className="h-3.5 w-3.5 stroke-2" />
      <span className="text-13">{isEpic ? t("epic.new") : t("issue.new")}</span>
    </Row>
  );
});
