// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { AgileDialog, agileField, agileHint, agileInput, agileTextarea } from "@/components/agile/primitives";
import { type TSkill, useAgentGuide } from "@/components/agent/use-agent-guide";
import { askFirst } from "@/components/common/confirm";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SETTINGS_CARD, SettingsSection } from "@/components/settings/section";
import { useUser, useUserPermissions } from "@/hooks/store/user";

type TDraft = Pick<TSkill, "name" | "prompt"> & { id?: string };

/** Shown while there are no skills: each opens the form filled in. */
const EXAMPLES: TDraft[] = [
  {
    name: "Split into smaller items",
    prompt:
      "Split this work item into sub-items that one person can finish in a day or two. Keep the order they have to be done in.",
  },
  {
    name: "Write acceptance criteria",
    prompt:
      "Write acceptance criteria for this work item as a short list, each one something a person can check. Add them to the description, and ask me about anything that is unclear.",
  },
  {
    name: "Find duplicates",
    prompt:
      "Look for work items that describe the same problem as this one, open and closed. List them with the reason.",
  },
];

type TSkillFormProps = { draft: TDraft; onSave: (draft: TDraft) => Promise<boolean>; onClose: () => void };

function SkillForm({ draft, onSave, onClose }: TSkillFormProps) {
  const [name, setName] = useState(draft.name);
  const [prompt, setPrompt] = useState(draft.prompt);
  const [isSaving, setIsSaving] = useState(false);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setIsSaving(true);
        if (await onSave({ id: draft.id, name: name.trim(), prompt: prompt.trim() })) onClose();
        else setIsSaving(false);
      }}
    >
      <label className={agileField}>
        Name
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
          autoFocus
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="For example, Split into smaller items"
          className={agileInput}
        />
      </label>
      <label className={agileField}>
        What to ask the agent
        <textarea
          required
          rows={6}
          maxLength={8000}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="Write it as you would say it to the agent."
          className={agileTextarea}
        />
        <span className={agileHint}>It goes in the message box when someone picks it. They can change it there.</span>
      </label>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="xl" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="xl" loading={isSaving} disabled={!name.trim() || !prompt.trim()}>
          {draft.id ? "Save skill" : "Add skill"}
        </Button>
      </div>
    </form>
  );
}

type TInstructionsProps = { saved: string; canEdit: boolean; onSave: (text: string) => Promise<boolean> };

function Instructions({ saved, canEdit, onSave }: TInstructionsProps) {
  const [text, setText] = useState(saved);
  const [isSaving, setIsSaving] = useState(false);
  if (!canEdit)
    return (
      <p className={`${SETTINGS_CARD} px-4 py-3 text-13 leading-5 break-words whitespace-pre-wrap text-primary`}>
        {saved || <span className="text-secondary">None yet. A workspace admin can write them.</span>}
      </p>
    );
  return (
    <form
      className="flex flex-col items-end gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setIsSaving(true);
        if (await onSave(text.trim())) setToast({ type: TOAST_TYPE.SUCCESS, title: "Instructions saved" });
        setIsSaving(false);
      }}
    >
      <textarea
        aria-label="Instructions for the agent"
        rows={7}
        maxLength={8000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={
          "For example:\nWrite in British English.\nA bug needs steps to reproduce before it gets a priority.\nAsk before you move anything out of the current cycle."
        }
        className={agileTextarea}
      />
      <Button type="submit" variant="primary" size="lg" loading={isSaving} disabled={isSaving || text.trim() === saved}>
        Save instructions
      </Button>
    </form>
  );
}

/** Workspace settings > AI agent instructions: what every chat starts from, and the messages people reuse. */
function AgentGuidePage() {
  const { workspaceSlug } = useParams();
  const { guide, error, reload, setInstructions, saveSkill, deleteSkill } = useAgentGuide(
    workspaceSlug?.toString() ?? ""
  );
  const { data: user } = useUser();
  const { allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const canAdd = allowPermissions([EUserPermissions.ADMIN, EUserPermissions.MEMBER], EUserPermissionsLevel.WORKSPACE);
  const [draft, setDraft] = useState<TDraft | null>(null);
  const skills = guide?.skills ?? [];

  return (
    <SettingsContentWrapper>
      <WorkspacePageHead title="AI agent instructions" />
      <SettingsHeading
        title="AI agent instructions"
        description="Tell the AI agent once how your team works, instead of in every chat. Everyone in the workspace can read this page."
      />
      {!guide ? (
        <SettingsLoading error={error} onRetry={reload} />
      ) : (
        <>
          <SettingsSection
            title="Instructions"
            description="The agent follows these in every chat in this workspace. It still asks each person before it changes anything."
            card={false}
          >
            <Instructions
              key={guide.instructions}
              saved={guide.instructions}
              canEdit={isAdmin}
              onSave={setInstructions}
            />
          </SettingsSection>
          <section aria-label="Skills" className="mt-10">
            <SettingsHeading
              variant="section"
              title="Skills"
              description="Messages to reuse. Pick one from Skills next to the message box, in any chat with the agent."
              className="mb-3"
              control={
                canAdd && (
                  <Button variant="secondary" size="lg" onClick={() => setDraft({ name: "", prompt: "" })}>
                    Add skill
                  </Button>
                )
              }
            />
            {skills.length === 0 && !canAdd && (
              <p className={`${SETTINGS_CARD} px-4 py-3 text-13 text-secondary`}>None yet. Members can add them.</p>
            )}
            {skills.length === 0 && canAdd && (
              <div className={SETTINGS_CARD}>
                <p className="px-4 py-3 text-13 text-secondary">
                  No skills yet. Start from one of these, or write your own.
                </p>
                {EXAMPLES.map((example) => (
                  <div key={example.name} className="flex items-center gap-4 px-4 py-3">
                    <div className="min-w-0 grow">
                      <h3 className="text-13 font-medium text-primary">{example.name}</h3>
                      <p className="mt-0.5 text-13 leading-5 text-secondary">{example.prompt}</p>
                    </div>
                    <Button variant="secondary" size="lg" onClick={() => setDraft(example)}>
                      Use this
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {skills.length > 0 && (
              <ul className={SETTINGS_CARD}>
                {skills.map((skill) => (
                  <li key={skill.id} className="flex items-center gap-4 px-4 py-3">
                    <div className="min-w-0 grow">
                      <h3 className="truncate text-13 font-medium text-primary">{skill.name}</h3>
                      <p className="mt-0.5 line-clamp-2 text-13 leading-5 break-words text-secondary">{skill.prompt}</p>
                    </div>
                    {(isAdmin || (canAdd && skill.created_by === user?.id)) && (
                      <div className="flex shrink-0 gap-2">
                        <Button
                          variant="secondary"
                          size="lg"
                          aria-label={`Edit ${skill.name}`}
                          onClick={() => setDraft(skill)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="secondary"
                          size="lg"
                          aria-label={`Delete ${skill.name}`}
                          onClick={async () => {
                            const isSure = await askFirst({
                              title: `Delete ${skill.name}`,
                              content:
                                "Nobody in the workspace can pick this skill any more. Past chats stay as they are.",
                              action: "Delete skill",
                            });
                            if (isSure) await deleteSkill(skill.id);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {draft && (
        <AgileDialog title={draft.id ? "Edit skill" : "Add a skill"} onClose={() => setDraft(null)}>
          <SkillForm draft={draft} onSave={saveSkill} onClose={() => setDraft(null)} />
        </AgileDialog>
      )}
    </SettingsContentWrapper>
  );
}

export default observer(AgentGuidePage);
