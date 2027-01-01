// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { cn } from "@incursion/utils";
import { SettingsHeading } from "./heading";

/** The card that groups setting rows (SettingsControlItem), with a line between them. */
export const SETTINGS_CARD = "divide-y divide-subtle rounded-xl border border-subtle bg-layer-2";

type Props = {
  title?: string;
  description?: React.ReactNode;
  /** Set to false when the content brings its own cards. */
  card?: boolean;
  className?: string;
  children: React.ReactNode;
};

/** One group of related settings: a small title over a card of rows. */
export function SettingsSection({ title, description, card = true, className, children }: Props) {
  return (
    <section aria-label={title} className={cn("mt-10", className)}>
      {title && <SettingsHeading variant="section" title={title} description={description} className="mb-3" />}
      {card ? <div className={SETTINGS_CARD}>{children}</div> : children}
    </section>
  );
}
