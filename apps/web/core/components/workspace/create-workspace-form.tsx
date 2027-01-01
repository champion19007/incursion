/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { Controller, useForm } from "react-hook-form";
import { RESTRICTED_URLS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { IWorkspace } from "@incursion/types";
import { cn, validateSlug, validateWorkspaceName } from "@incursion/utils";
import { AppDemo } from "@/components/common/app-demo";
import { ChoiceList } from "@/components/common/choice-list";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useAppRouter } from "@/hooks/use-app-router";
import { kindTools } from "@/lib/project-kinds";
import { AGILE_MODE, SIMPLE_MODE, modeKind } from "@/lib/workspace-mode";

const WAYS = [
  { key: SIMPLE_MODE, title: "Keep it simple", about: "New projects start with work items, pages and intake." },
  { key: AGILE_MODE, title: "Plan in sprints", about: "They also start with cycles, epics, goals and budget." },
];

const FIELD =
  "h-11 w-full rounded-lg border bg-layer-1 px-3.5 text-16 text-primary outline-none placeholder:text-placeholder focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong";

const slugFrom = (name: string) => name.toLocaleLowerCase().trim().replace(/\s+/g, "-").slice(0, 48);

/** What the server refused, on the address field; anything else is said in a toast. */
const ADDRESS_REFUSALS: Record<string, string> = {
  slug_taken: "workspace_creation.errors.validation.url_already_taken",
  slug_reserved: "workspace_creation.errors.validation.url_already_taken",
  invalid_slug: "workspace_creation.errors.validation.url_alphanumeric",
};

/** Names a workspace, beside the app at work under the name they type. */
export const CreateWorkspaceForm = observer(function CreateWorkspaceForm({
  onCreated,
}: {
  onCreated: (workspace: IWorkspace) => void;
}) {
  const { t } = useTranslation();
  const router = useAppRouter();
  const { createWorkspace, workspaces } = useWorkspace();
  // Stays set once the workspace exists: the page is on its way out, so the button must not come back.
  const [isCreated, setIsCreated] = useState(false);
  // An address they typed themselves is not replaced when the name changes.
  const [isOwnAddress, setIsOwnAddress] = useState(false);
  const {
    handleSubmit,
    control,
    setValue,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<Pick<IWorkspace, "name" | "slug" | "mode">>({
    defaultValues: { name: "", slug: "", mode: SIMPLE_MODE },
    mode: "onTouched",
  });
  const [name, slug, mode] = watch(["name", "slug", "mode"]);
  const isBusy = isSubmitting || isCreated;
  // A brand-new account has nowhere to go back to, so Go back shows only to people already in a workspace.
  const canGoBack = Object.keys(workspaces).length > 0;
  const host = window.location.host;

  const create = handleSubmit(async (values) => {
    try {
      const workspace = await createWorkspace(values);
      setIsCreated(true);
      onCreated(workspace);
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code ?? "";
      const refusal = ADDRESS_REFUSALS[code];
      if (refusal) return setError("slug", { message: t(refusal) }, { shouldFocus: true });
      setToast({
        type: TOAST_TYPE.ERROR,
        title: t("workspace_creation.toast.error.title"),
        message:
          code === "workspace_creation_admins_only"
            ? "Only instance admins can create workspaces on this server. Ask one to create it for you."
            : t("workspace_creation.toast.error.message"),
      });
    }
  });

  return (
    <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex overflow-y-auto px-6 pt-4 pb-10 sm:px-10">
        <form
          className="m-auto w-full max-w-[27rem]"
          noValidate
          onSubmit={(event) => {
            void create(event);
          }}
        >
          <h1 className="text-32 leading-10 font-semibold tracking-tight text-balance text-primary">
            {t("workspace_creation.heading")}
          </h1>
          <p className="mt-2 text-16 leading-7 text-pretty text-secondary">
            One place for your team&apos;s projects, work and documents.
          </p>

          <label htmlFor="workspaceName" className="mt-9 block text-14 font-semibold text-primary">
            {t("workspace_creation.form.name.label")}
          </label>
          <Controller
            control={control}
            name="name"
            rules={{ validate: (value) => validateWorkspaceName(value, true) }}
            render={({ field }) => (
              <input
                {...field}
                id="workspaceName"
                type="text"
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the page's one question
                autoFocus
                autoComplete="organization"
                maxLength={80}
                placeholder="Acme"
                disabled={isBusy}
                aria-invalid={Boolean(errors.name)}
                aria-describedby="workspaceName-error"
                onChange={(event) => {
                  field.onChange(event);
                  if (!isOwnAddress)
                    setValue("slug", slugFrom(event.target.value), { shouldValidate: Boolean(errors.slug) });
                }}
                className={cn(FIELD, "mt-2", errors.name ? "border-danger-strong" : "border-subtle-1")}
              />
            )}
          />
          <p id="workspaceName-error" className="mt-1.5 min-h-5 text-13 text-danger-primary">
            {errors.name?.message}
          </p>

          <label htmlFor="workspaceUrl" className="mt-2 block text-14 font-semibold text-primary">
            {t("workspace_creation.form.url.label")}
          </label>
          <div
            className={cn(
              FIELD,
              "mt-2 flex items-center",
              errors.slug ? "border-danger-strong" : "border-subtle-1",
              isBusy && "opacity-60"
            )}
          >
            <span className="max-w-[55%] shrink-0 truncate text-14 text-tertiary">{host}/</span>
            <Controller
              control={control}
              name="slug"
              rules={{
                validate: (value) =>
                  RESTRICTED_URLS.includes(value)
                    ? t("workspace_creation.errors.validation.url_already_taken")
                    : validateSlug(value) === true ||
                      (value.length > 48
                        ? t("workspace_creation.errors.validation.url_length")
                        : t("workspace_creation.errors.validation.url_alphanumeric")),
              }}
              render={({ field }) => (
                <input
                  {...field}
                  id="workspaceUrl"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="acme"
                  disabled={isBusy}
                  aria-invalid={Boolean(errors.slug)}
                  aria-describedby="workspaceUrl-error"
                  onChange={(event) => {
                    setIsOwnAddress(event.target.value !== "");
                    field.onChange(event.target.value.toLowerCase().replace(/\s/g, "-"));
                  }}
                  className="h-full min-w-0 flex-1 bg-transparent text-14 font-medium text-primary outline-none placeholder:font-regular placeholder:text-placeholder max-md:text-16"
                />
              )}
            />
          </div>
          <p id="workspaceUrl-error" className="mt-1.5 mb-3 min-h-5 text-13 text-danger-primary">
            {errors.slug?.message}
          </p>

          <Controller
            name="mode"
            control={control}
            render={({ field }) => (
              <ChoiceList
                name="workspace-mode"
                legend="How does your team work?"
                options={WAYS}
                value={modeKind(field.value) === "simple" ? SIMPLE_MODE : AGILE_MODE}
                onChange={field.onChange}
                disabled={isBusy}
              />
            )}
          />
          <p className="mt-2 text-13 text-tertiary">Not sure? Keep it simple. You can change it in Settings.</p>

          <div className="mt-8 flex items-center gap-3">
            <Button
              variant="primary"
              type="submit"
              size="xl"
              className="h-11 flex-1 text-14"
              disabled={isBusy || name.trim() === ""}
              loading={isBusy}
            >
              {isBusy ? t("workspace_creation.button.loading") : t("workspace_creation.button.default")}
            </Button>
            {canGoBack && !isCreated && (
              <Button variant="secondary" size="xl" className="h-11 px-5 text-14" onClick={() => router.back()}>
                {t("common.go_back")}
              </Button>
            )}
          </div>
        </form>
      </div>
      <div className="hidden min-w-0 items-center border-l border-subtle bg-layer-1 px-6 lg:flex xl:px-10">
        <AppDemo
          className="mx-auto max-w-[56rem]"
          workspace={name.trim() || "Your workspace"}
          address={`${host}/${slug}`}
          project="Your first project"
          tools={kindTools(modeKind(mode) === "simple" ? "list" : "all")}
        />
      </div>
    </div>
  );
});
