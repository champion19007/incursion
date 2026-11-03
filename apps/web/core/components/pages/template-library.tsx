import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { observer } from "mobx-react";
import { useRouter } from "next/navigation";
import { EPageAccess, EUserPermissionsLevel } from "@plane/constants";
import { EUserProjectRoles } from "@plane/types";
import { pageTemplates, renderPageTemplate } from "@/helpers/page-templates";
import type { EPageStoreType } from "@/hooks/store";
import { usePageStore } from "@/hooks/store";
import { useUserPermissions } from "@/hooks/store/user";
import { planningButton, planningInput } from "@/components/planning/styles";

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
  const [templateId, setTemplateId] = useState(pageTemplates[0].id);
  const [title, setTitle] = useState("");
  const [access, setAccess] = useState(privatePage ? EPageAccess.PRIVATE : EPageAccess.PUBLIC);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { createPage } = usePageStore(storeType);
  const { allowPermissions } = useUserPermissions();
  const router = useRouter();
  const template = pageTemplates.find((value) => value.id === templateId) ?? pageTemplates[0];
  const canCreate = allowPermissions(
    [EUserProjectRoles.ADMIN, EUserProjectRoles.MEMBER],
    EUserPermissionsLevel.PROJECT,
    workspaceSlug,
    projectId
  );

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { convertBinaryDataToBase64String, getBinaryDataFromDocumentEditorHTMLString } =
        await import("@plane/editor");
      const name = title.trim() || template.name;
      const html = renderPageTemplate(template);
      const binary = getBinaryDataFromDocumentEditorHTMLString(html, name);
      const payload = {
        name,
        access,
        description_html: html,
        description_binary: convertBinaryDataToBase64String(binary),
      };
      const page = await createPage(payload);
      if (!page?.id) throw new Error("No page returned");
      router.push(`/${workspaceSlug}/projects/${projectId}/pages/${page.id}`);
    } catch {
      setError(t("agile.templates.create_failed"));
    } finally {
      setSaving(false);
    }
  }

  if (!canCreate) return null;

  return (
    <details className="max-h-[65vh] shrink-0 overflow-y-auto border-b border-strong px-4 py-3 sm:px-6">
      <summary className="text-sm cursor-pointer font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2">
        {t("agile.templates.title")}
      </summary>
      <form onSubmit={create} className="mx-auto mt-4 max-w-3xl space-y-4" aria-label={t("agile.templates.label")}>
        <fieldset disabled={saving} className="space-y-4">
          <label className="text-sm block space-y-1 text-primary">
            {t("agile.templates.template")}
            <select
              value={templateId}
              onChange={(event) => {
                setTemplateId(event.target.value);
                setError(null);
              }}
              className={planningInput}
            >
              {pageTemplates.map((value) => (
                <option key={value.id} value={value.id}>
                  {value.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-secondary">
            {template.purpose} The new page contains editable prompts, ready for your team's notes.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm block space-y-1 text-primary">
              Page title (optional)
              <input
                value={title}
                maxLength={255}
                placeholder={template.name}
                onChange={(event) => setTitle(event.target.value)}
                className={planningInput}
              />
            </label>
            <label className="text-sm block space-y-1 text-primary">
              {t("agile.templates.visibility")}
              <select
                value={access}
                onChange={(event) => setAccess(Number(event.target.value) as EPageAccess)}
                className={planningInput}
              >
                <option value={EPageAccess.PUBLIC}>{t("agile.templates.visibility_members")}</option>
                <option value={EPageAccess.PRIVATE}>{t("agile.templates.visibility_private")}</option>
              </select>
            </label>
          </div>
          <details className="text-sm text-primary">
            <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2">
              {t("agile.templates.preview")}
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {template.sections.map((section) => (
                <li key={section.heading}>{section.heading}</li>
              ))}
            </ul>
          </details>
          {error && (
            <p role="alert" className="text-sm text-primary">
              {error}
            </p>
          )}
          <button type="submit" className={planningButton}>
            {saving ? t("agile.templates.creating") : t("agile.templates.create")}
          </button>
        </fieldset>
      </form>
    </details>
  );
});
