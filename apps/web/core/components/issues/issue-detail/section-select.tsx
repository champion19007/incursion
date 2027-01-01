/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Copyright (c) 2026-present Incursion contributors
 */

import { observer } from "mobx-react";
import { Rows3 } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { CustomSelect } from "@incursion/ui";
import { SidebarPropertyListItem } from "@/components/common/layout/sidebar/property-list-item";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useSection } from "@/hooks/store/use-section";
import type { TIssueOperations } from "./root";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  issueOperations: TIssueOperations;
  disabled: boolean;
};

/** The section a work item is in. Left out while the project has no sections. */
export const IssueSectionSelect = observer(function IssueSectionSelect(props: Props) {
  const { workspaceSlug, projectId, issueId, issueOperations, disabled } = props;
  const { t } = useTranslation();
  const { getProjectSections } = useSection();
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  const sections = getProjectSections(projectId);
  if (!sections?.length) return null;
  const sectionId = getIssueById(issueId)?.section_id ?? null;
  const current = sections.find((section) => section.id === sectionId);

  return (
    <SidebarPropertyListItem icon={Rows3} label={t("common.section")}>
      <CustomSelect
        value={sectionId}
        onChange={(section_id: string | null) =>
          void issueOperations.update(workspaceSlug, projectId, issueId, { section_id })
        }
        disabled={disabled}
        noChevron
        className="w-full grow"
        buttonClassName={`h-7.5 rounded-sm border-none ${current ? "" : "text-placeholder"}`}
        label={<span className="truncate text-body-xs-medium">{current?.name ?? t("common.no_section")}</span>}
      >
        <CustomSelect.Option value={null}>{t("common.no_section")}</CustomSelect.Option>
        {sections.map((section) => (
          <CustomSelect.Option key={section.id} value={section.id}>
            <span className="truncate">{section.name}</span>
          </CustomSelect.Option>
        ))}
      </CustomSelect>
    </SidebarPropertyListItem>
  );
});
