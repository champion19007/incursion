/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams, usePathname } from "next/navigation";
import { PROFILE_VIEWER_TAB, PROFILE_ADMINS_TAB } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { TabLinks } from "@/components/common/tab-links";

/** With or without a trailing slash, an address names the same tab. */
const trim = (path: string) => path.replace(/\/+$/, "");

type Props = {
  isAuthorized: boolean;
};

export function ProfileNavbar(props: Props) {
  const { isAuthorized } = props;
  const { t } = useTranslation();
  const { workspaceSlug, userId } = useParams();
  const pathname = usePathname();

  const tabsList = isAuthorized ? [...PROFILE_VIEWER_TAB, ...PROFILE_ADMINS_TAB] : PROFILE_VIEWER_TAB;

  return (
    <div className="border-b border-subtle px-5 max-md:hidden">
      <TabLinks
        label={t("profile.page_label")}
        tabs={tabsList.map((tab) => ({
          href: `/${workspaceSlug}/profile/${userId}/${tab.route}`,
          label: "label" in tab && t(tab.i18n_label) === tab.i18n_label ? String(tab.label) : t(tab.i18n_label),
          isActive: trim(pathname) === trim(`/${workspaceSlug}/profile/${userId}${tab.selected}`),
        }))}
      />
    </div>
  );
}
