/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { Controller, useForm } from "react-hook-form";
import { CircleUserRound } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setPromiseToast, setToast } from "@incursion/propel/toast";
import { EFileAssetType } from "@incursion/types";
import type { IUser, TUserProfile } from "@incursion/types";
import { Input } from "@incursion/ui";
import { cn, getFileURL } from "@incursion/utils";
// components
import { DeactivateAccountModal } from "@/components/account/deactivate-account-modal";
import { ImagePickerPopover } from "@/components/core/image-picker-popover";
import { UserImageUploadModal } from "@/components/core/modals/user-image-upload-modal";
import { CoverImage } from "@/components/common/cover-image";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SETTINGS_CARD, SettingsSection } from "@/components/settings/section";
// helpers
import { handleCoverImageChange } from "@/helpers/cover-image.helper";
// hooks
import { useUser, useUserProfile } from "@/hooks/store/user";
// utils
import { validateDisplayName } from "@incursion/utils";

type TUserProfileForm = {
  avatar_url: string;
  cover_image: string;
  cover_image_asset: any;
  cover_image_url: string;
  display_name: string;
  email: string;
  role: string;
  language: string;
  user_timezone: string;
};

type Props = {
  user: IUser;
  profile: TUserProfile;
};

export const GeneralProfileSettingsForm = observer(function GeneralProfileSettingsForm(props: Props) {
  const { user, profile } = props;
  // states
  const [isLoading, setIsLoading] = useState(false);
  const [isImageUploadModalOpen, setIsImageUploadModalOpen] = useState(false);
  const [deactivateAccountModal, setDeactivateAccountModal] = useState(false);
  // language support
  const { t } = useTranslation();
  // form info
  const {
    handleSubmit,
    watch,
    control,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<TUserProfileForm>({
    defaultValues: {
      avatar_url: user.avatar_url || "",
      cover_image_asset: null,
      cover_image_url: user.cover_image_url || "",
      display_name: user.display_name || "",
      email: user.email || "",
      role: profile.role || "Product / Project Manager",
      language: profile.language || "en",
      user_timezone: user.user_timezone || "Asia/Kolkata",
    },
  });
  // derived values
  const userAvatar = watch("avatar_url");
  const userCover = watch("cover_image_url");
  // store hooks
  const { data: currentUser, updateCurrentUser } = useUser();
  const { updateUserProfile } = useUserProfile();

  const handleProfilePictureDelete = async (url: string | null | undefined) => {
    if (!url) return;
    await updateCurrentUser({
      avatar_url: "",
    })
      .then(() => {
        setToast({
          type: TOAST_TYPE.SUCCESS,
          title: "Success!",
          message: "Profile picture deleted successfully.",
        });
        setValue("avatar_url", "");
        return;
      })
      .catch(() => {
        setToast({
          type: TOAST_TYPE.ERROR,
          title: "Error!",
          message: "There was some error in deleting your profile picture. Please try again.",
        });
      })
      .finally(() => {
        setIsImageUploadModalOpen(false);
      });
  };

  const onSubmit = async (formData: TUserProfileForm) => {
    setIsLoading(true);
    const userPayload: Partial<IUser> = {
      avatar_url: formData.avatar_url,
      display_name: formData?.display_name,
    };

    try {
      const coverImagePayload = await handleCoverImageChange(user.cover_image_url, formData.cover_image_url, {
        entityIdentifier: "",
        entityType: EFileAssetType.USER_COVER,
        isUserAsset: true,
      });

      if (coverImagePayload) {
        Object.assign(userPayload, coverImagePayload);
      }
    } catch (error) {
      console.error("Error handling cover image:", error);
      setToast({
        type: TOAST_TYPE.ERROR,
        title: t("toast.error"),
        message: error instanceof Error ? error.message : "Failed to process cover image",
      });
      setIsLoading(false);
      return;
    }

    const profilePayload: Partial<TUserProfile> = {
      role: formData.role,
    };

    const updateCurrentUserDetail = updateCurrentUser(userPayload);
    const promises: Promise<IUser | TUserProfile | undefined>[] = [updateCurrentUserDetail];
    if (profilePayload.role !== profile.role) {
      const updateCurrentUserProfile = updateUserProfile(profilePayload);
      promises.push(updateCurrentUserProfile);
    }

    const updatePromise = Promise.allSettled(promises)
      .then((results) => {
        const rejectedResult = results.find((result) => result.status === "rejected") as
          | PromiseRejectedResult
          | undefined;
        if (rejectedResult) {
          throw rejectedResult.reason ?? new Error("Failed to update profile");
        }
        const values = results.map(
          (result) => (result as PromiseFulfilledResult<IUser | TUserProfile | undefined>).value
        );
        if (values.some((v) => v === undefined)) {
          throw new Error("Failed to update profile");
        }
        // What is on screen is what is saved now, so there is nothing left to save.
        reset(formData);
        return values;
      })
      .finally(() => setIsLoading(false));

    setPromiseToast(updatePromise, {
      loading: "Updating...",
      success: {
        title: "Success!",
        message: () => `Profile updated successfully.`,
      },
      error: {
        title: "Error!",
        message: () => `There was some error in updating your profile. Please try again.`,
      },
    });
  };

  return (
    <>
      <DeactivateAccountModal isOpen={deactivateAccountModal} onClose={() => setDeactivateAccountModal(false)} />
      <Controller
        control={control}
        name="avatar_url"
        render={({ field: { onChange, value } }) => (
          <UserImageUploadModal
            isOpen={isImageUploadModalOpen}
            onClose={() => setIsImageUploadModalOpen(false)}
            handleRemove={async () => await handleProfilePictureDelete(currentUser?.avatar_url)}
            onSuccess={(url) => {
              onChange(url);
              handleSubmit(onSubmit)();
              setIsImageUploadModalOpen(false);
            }}
            value={value && value.trim() !== "" ? value : null}
          />
        )}
      />
      <form onSubmit={handleSubmit(onSubmit)} className={cn(SETTINGS_CARD, "w-full")}>
        <div className="relative h-36 w-full">
          <CoverImage
            src={userCover}
            className="h-36 w-full rounded-t-xl"
            alt={currentUser?.display_name ?? "Cover image"}
          />
          <div className="absolute -bottom-8 left-4 rounded-lg bg-layer-2 p-0.5">
            <button
              type="button"
              aria-label="Change profile picture"
              className="block rounded-lg"
              onClick={() => setIsImageUploadModalOpen(true)}
            >
              {!userAvatar || userAvatar === "" ? (
                <div className="h-16 w-16 rounded-md bg-layer-1 p-2">
                  <CircleUserRound className="h-full w-full text-secondary" />
                </div>
              ) : (
                <div className="relative h-16 w-16 overflow-hidden">
                  <img
                    src={getFileURL(userAvatar)}
                    className="absolute top-0 left-0 h-full w-full rounded-lg object-cover"
                    alt={currentUser?.display_name}
                  />
                </div>
              )}
            </button>
          </div>
          <div className="absolute right-3 bottom-3 flex">
            <Controller
              control={control}
              name="cover_image_url"
              render={({ field: { value, onChange } }) => (
                <ImagePickerPopover
                  label={t("change_cover")}
                  onChange={(imageUrl) => onChange(imageUrl)}
                  value={value}
                  isProfileCover
                />
              )}
            />
          </div>
        </div>
        <div className="flex flex-col gap-4 border-t-0 px-4 pt-12 pb-4">
          <div className="flex flex-col">
            <span className="text-16 font-semibold text-primary">{watch("display_name")}</span>
            <span className="text-13 text-secondary">{watch("email")}</span>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="display_name" className="text-13 font-medium text-primary">
                {t("display_name")}
              </label>
              <Controller
                control={control}
                name="display_name"
                rules={{
                  required: "Display name is required.",
                  validate: validateDisplayName,
                }}
                render={({ field: { value, onChange, ref } }) => (
                  <Input
                    id="display_name"
                    name="display_name"
                    type="text"
                    value={value}
                    onChange={onChange}
                    ref={ref}
                    hasError={Boolean(errors?.display_name)}
                    placeholder="Enter your display name"
                    className={`w-full ${errors?.display_name ? "border-danger-strong" : ""}`}
                    maxLength={50}
                  />
                )}
              />
              {errors?.display_name && (
                <span className="text-11 text-danger-primary">{errors?.display_name?.message}</span>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="email" className="text-13 font-medium text-primary">
                {t("auth.common.email.label")}
              </label>
              <Controller
                control={control}
                name="email"
                rules={{
                  required: "Email is required.",
                }}
                render={({ field: { value, ref } }) => (
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    value={value}
                    ref={ref}
                    hasError={Boolean(errors.email)}
                    placeholder="Enter your email"
                    className={`w-full cursor-not-allowed rounded-md !bg-surface-2 ${
                      errors.email ? "border-danger-strong" : ""
                    }`}
                    autoComplete="on"
                    disabled
                  />
                )}
              />
            </div>
          </div>
        </div>
        <div className="flex justify-end px-4 py-3">
          <Button variant="primary" size="lg" type="submit" loading={isLoading} disabled={!isDirty}>
            {isLoading ? t("saving") : t("save_changes")}
          </Button>
        </div>
      </form>
      <SettingsSection title="Danger zone">
        <SettingsControlItem
          title={t("deactivate_account")}
          description={t("deactivate_account_description")}
          control={
            <Button variant="error-outline" onClick={() => setDeactivateAccountModal(true)}>
              {t("deactivate_account")}
            </Button>
          }
        />
      </SettingsSection>
    </>
  );
});
