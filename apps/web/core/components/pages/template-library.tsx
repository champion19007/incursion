import { useTranslation } from "@incursion/i18n";
import { useState } from "react";
import { observer } from "mobx-react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import { EPageAccess, EUserPermissionsLevel } from "@incursion/constants";
import { EUserProjectRoles } from "@incursion/types";
import { pageTemplates, renderPageTemplate } from "@/helpers/page-templates";
import type { EPageStoreType } from "@/hooks/store";
import { usePageStore } from "@/hooks/store";
import { useUserPermissions } from "@/hooks/store/user";

type Props = {
  workspaceSlug: string;
  projectId: string;
  storeType: EPageStoreType;
  privatePage: boolean;
};

export const PageTemplateLibrary = observer(function PageTemplateLibrary({
  workspaceSlug,
  projectId,
  storeType,
  privatePage,
}: Props) {
  const { t } = useTranslation();
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { createPage } = usePageStore(storeType);
  const { allowPermissions } = useUserPermissions();
  const router = useRouter();
  const canCreate = allowPermissions(
    [EUserProjectRoles.ADMIN, EUserProjectRoles.MEMBER],
    EUserPermissionsLevel.PROJECT,
    workspaceSlug,
    projectId
  );

  // One click: the page is created from the template (named after it, visible like the current
  // tab) and opens, ready to rename and fill in.
  async function create(template: (typeof pageTemplates)[number]) {
    setCreatingId(template.id);
    setError(null);
    try {
      const { convertBinaryDataToBase64String, getBinaryDataFromDocumentEditorHTMLString } =
        await import("@incursion/editor");
      const html = renderPageTemplate(template);
      // A separate object, as before: description_binary is sent but is not part of TPage.
      const payload = {
        name: template.name,
        access: privatePage ? EPageAccess.PRIVATE : EPageAccess.PUBLIC,
        description_html: html,
        description_binary: convertBinaryDataToBase64String(
          getBinaryDataFromDocumentEditorHTMLString(html, template.name)
        ),
      };
      const page = await createPage(payload);
      if (!page?.id) throw new Error("No page returned");
      router.push(`/${workspaceSlug}/projects/${projectId}/pages/${page.id}`);
    } catch {
      setError(t("agile.templates.create_failed"));
    } finally {
      setCreatingId(null);
    }
  }

  if (!canCreate) return null;

  return (
    <section aria-label={t("agile.templates.label")} className="shrink-0 border-b border-subtle px-4 py-4 md:px-[26px]">
      <div className="mb-3">
        <h2 className="text-14 font-bold text-primary">Start from a template</h2>
        <p className="text-12 text-secondary">Each one opens a new page with headings and prompts to fill in.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {pageTemplates.map((template) => (
          <button
            key={template.id}
            type="button"
            disabled={creatingId !== null}
            onClick={() => void create(template)}
            className="flex flex-col gap-2 rounded-lg border border-subtle bg-layer-1 p-3 text-left transition-colors hover:border-strong hover:bg-layer-1-hover disabled:opacity-60"
          >
            <span className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-accent-subtle text-accent-primary">
                <FileText className="size-3.5" />
              </span>
              <span className="truncate text-13 font-bold text-primary">
                {creatingId === template.id ? t("agile.templates.creating") : template.name}
              </span>
            </span>
            <span className="line-clamp-2 text-12 leading-5 text-secondary">{template.purpose}</span>
            <span className="text-11 text-tertiary">{template.sections.length} sections</span>
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-13 text-danger-primary">
          {error}
        </p>
      )}
    </section>
  );
});
