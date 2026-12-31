/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@incursion/utils";

type Props = {
  title?: string;
  children: React.ReactNode;
  className?: string;
  subtitle?: string | null;
  actions?: React.ReactNode;
  headerClassName?: string;
};

function AnalyticsSectionWrapper(props: Props) {
  const { title, children, className, actions, headerClassName } = props;
  return (
    <section className={cn("min-w-0 rounded-xl border border-subtle p-4", className)}>
      <div className={cn("mb-4 flex items-center gap-2 text-nowrap", headerClassName)}>
        {title && <h2 className="text-14 font-semibold text-primary">{title}</h2>}
        {actions}
      </div>
      {children}
    </section>
  );
}

export default AnalyticsSectionWrapper;
