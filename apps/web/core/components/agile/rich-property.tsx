import { observer } from "mobx-react";
import { useTranslation } from "@incursion/i18n";
import { EFileAssetType } from "@incursion/types";
import { RichTextEditor } from "@/components/editor/rich-text";
import { useEditorAsset } from "@/hooks/store/use-editor-asset";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { WorkspaceService } from "@/services/workspace.service";

const workspaceService = new WorkspaceService();

export const AgileRichProperty = observer(function AgileRichProperty({
  workspaceSlug,
  projectId,
  issueId,
  fieldId,
  value,
  onChange,
}: {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  fieldId: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const { getWorkspaceBySlug } = useWorkspace();
  const { uploadEditorAsset, duplicateEditorAsset } = useEditorAsset();
  const workspace = getWorkspaceBySlug(workspaceSlug);
  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
  if (!workspace) return <p role="status">{t("agile.common.loading_editor")}</p>;
  return (
    <div className="rounded border border-strong p-3">
      <RichTextEditor
        editable
        id={`agile-rich-${issueId}-${fieldId}`}
        initialValue={value}
        workspaceSlug={workspaceSlug}
        workspaceId={workspace.id}
        projectId={projectId}
        containerClassName="min-h-28"
        placeholder={t("agile.common.write_here")}
        onChange={(_json, html) => onChange(html)}
        searchMentionCallback={(payload) =>
          workspaceService.searchEntity(workspaceSlug, { ...payload, project_id: projectId })
        }
        uploadFile={async (blockId, file) =>
          (
            await uploadEditorAsset({
              blockId,
              data: { entity_identifier: issueId, entity_type: EFileAssetType.ISSUE_DESCRIPTION },
              file,
              projectId,
              workspaceSlug,
            })
          ).asset_id
        }
        duplicateFile={async (assetId) =>
          (
            await duplicateEditorAsset({
              assetId,
              entityType: EFileAssetType.ISSUE_DESCRIPTION,
              projectId,
              workspaceSlug,
            })
          ).asset_id
        }
      />
    </div>
  );
});
