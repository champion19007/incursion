// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import { useTranslation } from "@incursion/i18n";
import { Button, getButtonStyling } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { StateDropdown } from "@/components/dropdowns/state/dropdown";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileItem, AgileKind } from "@/services/agile.service";
import { AgileHistory } from "./history";
import { AgileItemEditor } from "./item-editor";
import { useAgileLabels } from "./labels";
import type { useAgileAction } from "./planning-actions";
import { AgileDialog, agileField, agileHint, agileInput, agileTextarea } from "./primitives";
import { AgileTransfer } from "./transfer";
import { AgileVote } from "./vote";

type Shared = {
  workspaceSlug: string;
  projectId: string;
  action: ReturnType<typeof useAgileAction>;
  onClose: () => void;
};

/** A work item's planning details: state, points, swimlane, epics and the project's own fields. */
export const EditItemDialog = observer(function EditItemDialog({
  workspaceSlug,
  projectId,
  action,
  onClose,
  item: opened,
  config,
}: Shared & { item: AgileItem; config: AgileConfiguration }) {
  const { t } = useTranslation();
  // A new state gives the item a new version; the form below saves against it.
  const [item, setItem] = useState(opened);
  const allowed = config.workflows[item.kind];
  const done = (message: string) => {
    onClose();
    void action.run(async () => undefined, message);
  };
  return (
    <AgileDialog title={`${item.identifier} ${item.name}`} onClose={onClose}>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="h-8">
          <StateDropdown
            projectId={projectId}
            stateIds={allowed?.length ? allowed : config.states.map((state) => state.id)}
            value={item.state_id}
            disabled={action.busy}
            buttonVariant="border-with-text"
            buttonClassName="h-8 px-2.5 text-13"
            onChange={(state_id) =>
              void action.run(async () => {
                await agileService.move(workspaceSlug, projectId, item, { state_id });
                setItem(await agileService.item(workspaceSlug, projectId, item.id));
              })
            }
          />
        </div>
        <AgileVote workspaceSlug={workspaceSlug} projectId={projectId} issueId={item.id} />
        <Link
          className={`${getButtonStyling("ghost", "xl")} ml-auto`}
          to={`/${workspaceSlug}/browse/${item.identifier}/`}
        >
          {t("agile.workbench.open_full")}
        </Link>
      </div>
      <AgileItemEditor
        key={item.version}
        workspaceSlug={workspaceSlug}
        projectId={projectId}
        item={item}
        config={config}
        onSaved={() => done(t("agile.workbench.item_saved"))}
        onCancel={onClose}
      />
      <div className="mt-6 border-t border-subtle pt-3">
        <AgileHistory workspaceSlug={workspaceSlug} projectId={projectId} issueId={item.id} />
      </div>
      {config.can_configure && (
        <AgileTransfer workspaceSlug={workspaceSlug} projectId={projectId} item={item} onDone={done} />
      )}
    </AgileDialog>
  );
});

/** Up to 50 work items at once, one title per line; under a story they become its tasks. */
export function CreateItemsDialog({
  workspaceSlug,
  projectId,
  action,
  onClose,
  parent,
}: Shared & { parent?: AgileItem }) {
  const { t } = useTranslation();
  const { kinds } = useAgileLabels();
  const create = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const names = String(data.get("names"))
      .split("\n")
      .map((name) => name.trim())
      .filter(Boolean);
    if (!names.length || names.length > 50) {
      setToast({ type: TOAST_TYPE.ERROR, title: t("agile.workbench.titles_range") });
      return;
    }
    const kind = parent ? "task" : (String(data.get("kind")) as AgileKind);
    const saved = await action.run(
      () => agileService.create(workspaceSlug, projectId, names, kind, parent?.id),
      t("agile.workbench.created_count", { count: names.length })
    );
    if (saved) onClose();
  };
  return (
    <AgileDialog
      title={
        parent
          ? t("agile.workbench.add_tasks_to", { identifier: parent.identifier })
          : t("agile.workbench.create_items")
      }
      onClose={() => !action.busy && onClose()}
    >
      <form onSubmit={create} className="flex flex-col gap-4">
        {parent && <p className="text-13 text-secondary">{parent.name}</p>}
        {!parent && (
          <label className={`${agileField} max-w-56`}>
            {t("agile.workbench.classification")}
            <select className={agileInput} name="kind">
              {Object.entries(kinds).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={agileField}>
          {t("agile.workbench.titles")}
          <textarea
            required
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens because someone asked to type
            autoFocus
            className={agileTextarea}
            name="names"
            rows={6}
            placeholder={t("agile.workbench.titles_placeholder")}
          />
          <span className={agileHint}>{t("agile.workbench.bulk_hint")}</span>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="xl" disabled={action.busy} onClick={onClose}>
            {t("agile.workbench.cancel")}
          </Button>
          <Button type="submit" variant="primary" size="xl" loading={action.busy}>
            {t("agile.workbench.create_items")}
          </Button>
        </div>
      </form>
    </AgileDialog>
  );
}
