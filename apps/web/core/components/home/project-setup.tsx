// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Home of a workspace with no projects: three short questions, then a project with the first work
// in it. Everything after the name can be left as it is, and nothing is created until the end.

import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react";
import { ArrowLeft } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { BoardLayoutIcon, ListLayoutIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { EIssueLayoutTypes, EIssuesStoreType } from "@incursion/types";
import { cn } from "@incursion/utils";
import { AppPreview } from "@/components/common/app-preview";
import { ChoiceList } from "@/components/common/choice-list";
import { getProjectFormValues } from "@/components/projects/create/utils";
import { startPractice } from "@/components/tutorials/tutorial-host";
import { EmailsInput } from "@/components/workspace/invite/emails-input";
import { useInvitePeople } from "@/components/workspace/invite/invite-people";
import { useIssues } from "@/hooks/store/use-issues";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { NO_EMAILS, takeDraft } from "@/lib/email-list";
import { useLayoutMode } from "@/lib/layout-choice";
import { identifierFrom, kindFeatures, kindTools, PROJECT_KINDS, type TProjectKind } from "@/lib/project-kinds";
import { modeKind } from "@/lib/workspace-mode";
import { ProjectService } from "@/services/project";

const VIEWS = [
  { key: "kanban", name: "Board", about: "Cards in columns", icon: BoardLayoutIcon },
  { key: "list", name: "List", about: "Rows, top to bottom", icon: ListLayoutIcon },
] as const;

const FIELD =
  "h-10 w-full rounded-lg border border-subtle-1 bg-layer-1 px-3 text-14 text-primary placeholder:text-placeholder focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong max-md:text-16";

const projectService = new ProjectService();

export const ProjectSetup = observer(function ProjectSetup({
  workspaceSlug,
  onWorking,
}: {
  workspaceSlug: string;
  /** While the project is being made: Home must keep showing this, though a project now exists. */
  onWorking: (isWorking: boolean) => void;
}) {
  const router = useAppRouter();
  const { currentWorkspace } = useWorkspace();
  const { createProject } = useProject();
  const { fetchProjectStates } = useProjectState();
  const {
    issues: { createIssue },
  } = useIssues(EIssuesStoreType.PROJECT);
  const { allowPermissions } = useUserPermissions();
  const invite = useInvitePeople();
  const isPlanner = modeKind(useLayoutMode()) === "agile";

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [chosenKind, setKind] = useState<TProjectKind>();
  const [work, setWork] = useState(["", "", ""]);
  const [view, setView] = useState<"list" | "kanban">("kanban");
  const [people, setPeople] = useState(NO_EMAILS);
  const [isWorking, setIsWorking] = useState(false);

  // The welcome question can still change the layout while this is on screen.
  const kind = chosenKind ?? (isPlanner ? "all" : "product");
  const { examples } = PROJECT_KINDS.find(({ key }) => key === kind)!;
  const identifier = identifierFrom(name);
  const items = work.map((title) => title.trim()).filter(Boolean);
  const canInvite = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const canCreate = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.WORKSPACE
  );
  const lastStep = canInvite ? 2 : 1;

  // Each question starts at its first field, except the first one: Home may have a tour or a dialog open.
  const fields = useRef<HTMLDivElement>(null);
  const isFirstDraw = useRef(true);
  useEffect(() => {
    if (!isFirstDraw.current) fields.current?.querySelector("input")?.focus();
    isFirstDraw.current = false;
  }, [step]);

  const create = async (emails: string[]) => {
    setIsWorking(true);
    onWorking(true);
    let projectId: string;
    try {
      const project = await createProject(workspaceSlug, {
        ...getProjectFormValues(),
        ...kindFeatures(kind),
        name: name.trim(),
        identifier,
      });
      projectId = project.id;
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not create the project", message: "Please try again." });
      setIsWorking(false);
      onWorking(false);
      return;
    }
    // The project exists from here on: whatever else fails is said, but never stops them going in.
    const problems: string[] = [];
    try {
      // "What needs doing first" is to do, not the backlog new work otherwise starts in.
      const toDo = (await fetchProjectStates(workspaceSlug, projectId)).find(({ group }) => group === "unstarted");
      for (const title of items) {
        // oxlint-disable-next-line no-await-in-loop -- one at a time keeps them in the order typed
        await createIssue(workspaceSlug, projectId, { name: title, state_id: toDo?.id });
      }
    } catch {
      problems.push("Some of the work items were not added.");
    }
    try {
      await projectService.updateProjectUserProperties(workspaceSlug, projectId, {
        display_filters: {
          layout: view === "kanban" ? EIssueLayoutTypes.KANBAN : EIssueLayoutTypes.LIST,
          group_by: "state",
          // A board of one column would not show what a board is for.
          show_empty_groups: view === "kanban",
        },
      });
    } catch {
      // It opens as a list, one click away from a board.
    }
    const waiting = (await invite(emails)).filter(({ problem, link, isEmailed }) => problem || (link && !isEmailed));
    if (waiting.length > 0)
      problems.push(`No email went to ${waiting.map(({ email }) => email).join(", ")}. See Settings › Members.`);
    if (problems.length > 0)
      setToast({ type: TOAST_TYPE.WARNING, title: `${name.trim()} is ready`, message: problems.join(" ") });
    router.push(`/${workspaceSlug}/projects/${projectId}/issues/`);
  };

  const next = () => {
    if (step < lastStep) return setStep(step + 1);
    const ready = takeDraft(people);
    setPeople(ready);
    if (!ready.draft) void create(ready.emails);
  };

  if (!canCreate)
    return (
      <section className="m-auto max-w-md py-16 text-center">
        <h2 className="text-20 font-semibold text-primary">Nothing has been shared with you yet</h2>
        <p className="mt-2 text-14 leading-6 text-secondary">
          Guests see the projects they are added to. Ask whoever invited you to add you to one.
        </p>
      </section>
    );

  return (
    <section
      data-tour="project-setup"
      aria-label="Set up your first project"
      className="my-auto grid shrink-0 overflow-hidden rounded-xl border border-subtle bg-surface-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]"
    >
      <form
        className="flex min-h-[33rem] flex-col p-5 sm:p-8"
        onSubmit={(event) => {
          event.preventDefault();
          next();
        }}
      >
        <p className="text-13 text-tertiary" aria-live="polite">
          Set up your first project, step {step + 1} of {lastStep + 1}
        </p>
        <div ref={fields} className="mt-2 flex-1">
          {step === 0 && (
            <>
              <h2 className="text-24 font-semibold tracking-tight text-balance text-primary">
                What are you working on?
              </h2>
              <label htmlFor="setup-name" className="mt-6 block text-14 font-semibold text-primary">
                Project name
              </label>
              <input
                id="setup-name"
                value={name}
                maxLength={255}
                autoComplete="off"
                placeholder="Mobile app"
                onChange={(event) => setName(event.target.value)}
                className={cn(FIELD, "mt-2 mb-5")}
              />
              <ChoiceList name="kind" legend="What it is for" options={PROJECT_KINDS} value={kind} onChange={setKind} />
            </>
          )}
          {step === 1 && (
            <>
              <h2 className="text-24 font-semibold tracking-tight text-balance text-primary">
                What needs doing first?
              </h2>
              <p className="mt-1.5 text-14 leading-6 text-secondary">
                Each line becomes a work item. Leave them empty to start with a blank project.
              </p>
              <div className="mt-6 space-y-2.5">
                {work.map((title, index) => (
                  <input
                    // oxlint-disable-next-line react/no-array-index-key -- three fixed fields that never move
                    key={index}
                    value={title}
                    maxLength={255}
                    autoComplete="off"
                    aria-label={`Work item ${index + 1}`}
                    placeholder={examples[index]}
                    onChange={(event) => setWork(work.map((old, at) => (at === index ? event.target.value : old)))}
                    className={FIELD}
                  />
                ))}
              </div>
              <fieldset className="mt-6">
                <legend className="text-14 font-semibold text-primary">Show it as</legend>
                <div className="mt-2 grid grid-cols-2 gap-2.5">
                  {VIEWS.map(({ key, name: title, about, icon: Icon }) => (
                    <label
                      key={key}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-strong",
                        view === key
                          ? "border-accent-strong bg-layer-1"
                          : "border-subtle-1 hover:bg-layer-transparent-hover"
                      )}
                    >
                      <input
                        type="radio"
                        name="view"
                        checked={view === key}
                        onChange={() => setView(key)}
                        className="sr-only"
                      />
                      <Icon className="size-5 shrink-0 text-primary" />
                      <span className="min-w-0">
                        <span className="block text-14 font-medium text-primary">{title}</span>
                        <span className="block text-12 text-secondary">{about}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-13 leading-5 text-tertiary">
                  Switch any time at the top of the page. There is a calendar, a table and a timeline too.
                </p>
              </fieldset>
            </>
          )}
          {step === 2 && (
            <>
              <h2 className="text-24 font-semibold tracking-tight text-balance text-primary">
                Who is doing it with you?
              </h2>
              <p className="mt-1.5 mb-6 text-14 leading-6 text-secondary">
                They join {currentWorkspace?.name ?? "this workspace"} as members. You can also do this later from the
                menu under your name.
              </p>
              <EmailsInput
                label="Email addresses"
                hint="Type or paste as many as you like."
                value={people}
                onChange={setPeople}
                disabled={isWorking}
              />
            </>
          )}
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          {step > 0 && (
            <Button
              variant="secondary"
              size="xl"
              prependIcon={<ArrowLeft />}
              disabled={isWorking}
              onClick={() => setStep(step - 1)}
            >
              Back
            </Button>
          )}
          <Button type="submit" size="xl" loading={isWorking} disabled={isWorking || name.trim() === ""}>
            {isWorking
              ? "Setting up…"
              : step < lastStep
                ? "Continue"
                : people.emails.length > 0
                  ? "Invite and create project"
                  : "Create project"}
          </Button>
          {step === 0 && (
            <button
              type="button"
              onClick={() => startPractice()}
              className="ml-auto text-13 text-secondary underline underline-offset-4 hover:text-primary"
            >
              Look around a sample project instead
            </button>
          )}
        </div>
      </form>
      <div className="hidden items-center overflow-hidden border-l border-subtle bg-layer-1 py-8 pl-8 lg:flex">
        <AppPreview
          className="h-[28rem] w-[36rem] shrink-0"
          workspace={currentWorkspace?.name ?? ""}
          project={name.trim() || "Your project"}
          identifier={identifier}
          tools={kindTools(kind)}
          items={items}
          view={view}
        />
      </div>
    </section>
  );
});
