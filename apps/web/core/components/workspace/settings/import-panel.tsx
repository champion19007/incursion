// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { Link, useParams } from "react-router";
import { FileUp } from "lucide-react";
import { EUserPermissions } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Button, getButtonStyling } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { CustomSelect } from "@plane/ui";
import { saveFile } from "@/components/agile/download-csv";
import { agileField, agileHint, agileInput } from "@/components/agile/primitives";
import { RepositoryField } from "@/components/agile/repository-field";
import { planningError } from "@/components/planning/styles";
import { SettingsBoxedControlItem } from "@/components/settings/boxed-control-item";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsSection } from "@/components/settings/section";
import { useProject } from "@/hooks/store/use-project";
import { agileService } from "@/services/agile.service";
import type { AgileImportSummary } from "@/services/agile.service";

type Source = { file: File } | { repository: string; token: string };

/** Choose a project, choose where the work is, look at what would come in, then bring it in. */
export const ImportPanel = observer(function ImportPanel() {
  const { workspaceSlug = "" } = useParams();
  const { joinedProjectIds, getProjectById } = useProject();
  const [chosen, setChosen] = useState("");
  const projects = joinedProjectIds.flatMap((id) => {
    const project = getProjectById(id);
    return project?.member_role === EUserPermissions.ADMIN ? [project] : [];
  });
  const project = projects.find((entry) => entry.id === chosen) ?? projects[0];
  if (!project)
    return (
      <SettingsBoxedControlItem
        className="mt-6"
        title="You need a project first"
        description="Work comes into a project you are an admin of. Create one, then come back here."
        control={
          <Link to={`/${workspaceSlug}/projects/`} className={getButtonStyling("primary", "xl")}>
            Go to projects
          </Link>
        }
      />
    );
  return (
    <>
      <SettingsBoxedControlItem
        className="mt-6"
        title="Project"
        description="Where imported work goes. Only projects you are an admin of are listed."
        control={
          <CustomSelect
            value={project.id}
            label={<span className="truncate">{project.name}</span>}
            onChange={setChosen}
            buttonClassName="h-8 w-56 rounded-md border border-subtle px-2.5 text-13 text-primary"
          >
            {projects.map((entry) => (
              <CustomSelect.Option key={entry.id} value={entry.id}>
                {entry.name}
              </CustomSelect.Option>
            ))}
          </CustomSelect>
        }
      />
      <Sources key={project.id} workspaceSlug={workspaceSlug} projectId={project.id} projectName={project.name} />
    </>
  );
});

function Sources({
  workspaceSlug,
  projectId,
  projectName,
}: {
  workspaceSlug: string;
  projectId: string;
  projectName: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  /** What the last look found, and where; "Import" brings in exactly that. */
  const [found, setFound] = useState<{ source: Source; summary: AgileImportSummary } | null>(null);
  const [repository, setRepository] = useState("");
  const [token, setToken] = useState("");

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: "That did not work", message: planningError(cause) });
    } finally {
      setBusy(false);
    }
  };
  const send = (source: Source, apply: boolean) =>
    "file" in source
      ? agileService.importPack(workspaceSlug, projectId, source.file, apply)
      : agileService.importGithub(workspaceSlug, projectId, source.repository, source.token, apply);
  const look = (source: Source) =>
    attempt(async () => {
      setFound(null);
      setFound({ source, summary: await send(source, false) });
    });
  const bringIn = (source: Source) =>
    attempt(async () => {
      const done = await send(source, true);
      setFound(null);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: t("agile.admin.imported", { items: done.items, sprints: done.sprints, pages: done.pages }),
      });
    });
  const download = (template: boolean) =>
    attempt(async () =>
      saveFile(
        await agileService.exportPack(workspaceSlug, projectId, template),
        template ? "project-template.json" : "project-planning.json"
      )
    );

  return (
    <>
      <SettingsSection
        title="From a file"
        description="A Trello board export (JSON), a CSV export from Jira, Asana or Pivotal Tracker, a Taiga export (JSON), or a planning file saved from another project here."
      >
        <label className="flex cursor-pointer items-center gap-4 px-4 py-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-strong">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-layer-3">
            <FileUp className="size-4 text-secondary" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-14 font-medium text-primary">
              {found && "file" in found.source ? found.source.file.name : "Choose a JSON or CSV file"}
            </span>
            <span className="text-13 text-secondary">
              Up to 10 MB and 5,000 work items. You see what is in it before anything is added.
            </span>
          </span>
          <span className={getButtonStyling("secondary", "xl")}>Browse</span>
          <input
            type="file"
            accept=".json,.csv,application/json,text/csv"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Choosing the same file again has to count as a choice.
              event.target.value = "";
              if (file) void look({ file });
            }}
          />
        </label>
        {found && "file" in found.source && <Preview found={found} busy={busy} into={projectName} onApply={bringIn} />}
      </SettingsSection>

      <SettingsSection title="From GitHub" description="Bring a repository's issues in as work items.">
        <form
          className="flex flex-col gap-4 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void look({ repository: repository.trim(), token: token.trim() });
          }}
        >
          <RepositoryField
            provider="github"
            label="Repository"
            value={repository}
            disabled={busy}
            onChange={setRepository}
          />
          <label className={agileField}>
            Personal access token
            <input
              className={agileInput}
              type="password"
              autoComplete="off"
              required
              value={token}
              disabled={busy}
              onChange={(event) => setToken(event.target.value)}
            />
            <span className={agileHint}>
              It needs read access to issues. It goes only to GitHub, from this browser, for this import, and is not
              saved.
            </span>
          </label>
          <Button
            type="submit"
            variant="secondary"
            size="xl"
            className="self-start"
            loading={busy}
            disabled={!repository.trim() || !token.trim()}
          >
            Look at the issues
          </Button>
        </form>
        {found && "repository" in found.source && (
          <Preview found={found} busy={busy} into={projectName} onApply={bringIn} />
        )}
      </SettingsSection>

      <SettingsSection title="Copy this project" description={t("agile.admin.export_hint")}>
        <SettingsControlItem
          title="Planning file"
          description="Its work items, comments, sprints and shared wiki pages, to import into another project."
          control={
            <Button variant="secondary" size="xl" disabled={busy} onClick={() => void download(false)}>
              Download
            </Button>
          }
        />
        <SettingsControlItem
          title="Template file"
          description="Only its states and planning settings, to start new projects the same way."
          control={
            <Button variant="secondary" size="xl" disabled={busy} onClick={() => void download(true)}>
              Download
            </Button>
          }
        />
      </SettingsSection>
    </>
  );
}

/** What a file or repository would add, and the button that adds it. */
function Preview({
  found: { source, summary },
  busy,
  into,
  onApply,
}: {
  found: { source: Source; summary: AgileImportSummary };
  busy: boolean;
  into: string;
  onApply: (source: Source) => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
    <div role="status" className="flex flex-col gap-3 p-4 text-13">
      <p className="font-medium text-primary">
        {t("agile.admin.preview_summary", {
          items: summary.items,
          sprints: summary.sprints,
          pages: summary.pages,
          states: summary.states,
        })}
      </p>
      {summary.warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-secondary">
          {[...new Set(summary.warnings)].map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      <Button variant="primary" size="xl" className="self-start" loading={busy} onClick={() => void onApply(source)}>
        Import into {into}
      </Button>
    </div>
  );
}
