/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { FormProvider, useForm } from "react-hook-form";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { getIconButtonStyling } from "@incursion/propel/icon-button";
import { CloseIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { TProject } from "@incursion/types";
import { useProject } from "@/hooks/store/use-project";
import { useLayoutMode } from "@/lib/layout-choice";
import { newProjectFeatures } from "@/lib/workspace-mode";
import { ProjectFields } from "./fields";
import { getProjectFormValues } from "./utils";

export type TCreateProjectFormProps = {
  setToFavorite?: boolean;
  workspaceSlug: string;
  onClose: () => void;
  handleNextStep: (projectId: string) => void;
  data?: Partial<TProject>;
};

export const CreateProjectForm = observer(function CreateProjectForm(props: TCreateProjectFormProps) {
  const { setToFavorite, workspaceSlug, data, onClose, handleNextStep } = props;
  const { t } = useTranslation();
  const { addProjectToFavorites, createProject } = useProject();
  const layoutMode = useLayoutMode();
  const form = useForm<TProject>({ defaultValues: { ...getProjectFormValues(), ...data } });
  const { isSubmitting } = form.formState;

  const create = async (values: Partial<TProject>) => {
    try {
      // A project made in the Simple layout starts lean; its Features page turns the rest on.
      const project = await createProject(workspaceSlug, {
        ...newProjectFeatures(layoutMode),
        ...values,
        identifier: values.identifier?.toUpperCase(),
      });
      if (setToFavorite)
        addProjectToFavorites(workspaceSlug, project.id).catch(() =>
          setToast({
            type: TOAST_TYPE.ERROR,
            title: t("toast.error"),
            message: t("failed_to_add_project_to_favorites"),
          })
        );
      handleNextStep(project.id);
    } catch (error: any) {
      if (error?.data?.identifier?.includes?.("PROJECT_IDENTIFIER_ALREADY_EXIST"))
        form.setError("identifier", { message: t("project_identifier_already_taken") }, { shouldFocus: true });
      else
        setToast({
          type: TOAST_TYPE.ERROR,
          title: t("toast.error"),
          message: error?.data?.error ?? t("something_went_wrong"),
        });
    }
  };

  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit(create)}>
        <div className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <h2 className="text-18 font-semibold text-primary">{t("new_project")}</h2>
            <p className="mt-1 text-13 text-secondary">{t("new_project_purpose")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className={getIconButtonStyling("ghost", "lg")}
          >
            <CloseIcon className="size-4" />
          </button>
        </div>
        <div className="p-6">
          <ProjectFields />
        </div>
        <div className="flex justify-end gap-2 border-t border-subtle px-6 py-4">
          <Button variant="secondary" size="lg" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" size="lg" type="submit" loading={isSubmitting}>
            {isSubmitting ? t("creating") : t("create_project")}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
});
