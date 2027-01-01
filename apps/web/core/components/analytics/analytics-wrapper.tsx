/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@incursion/i18n";
import { PageIntro } from "@/components/common/page-intro";

type Props = {
  i18nTitle: string;
  description: string;
  children: React.ReactNode;
};

function AnalyticsWrapper({ i18nTitle, description, children }: Props) {
  const { t } = useTranslation();
  return (
    <div className="pb-8">
      <PageIntro title={t(i18nTitle)} description={description} />
      <div className="flex flex-col gap-4 px-5">{children}</div>
    </div>
  );
}

export default AnalyticsWrapper;
