import { useTranslation } from "@plane/i18n";

export const agileKinds = { story: "User story", task: "Task", issue: "Issue", epic: "Epic" } as const;
export const agileSeverities = {
  wishlist: "Wishlist",
  minor: "Minor",
  normal: "Normal",
  important: "Important",
  critical: "Critical",
} as const;

type Labels<T> = { [K in keyof T]: string };

/** Translated classification and severity names; keys match the API values. */
export function useAgileLabels(): { kinds: Labels<typeof agileKinds>; severities: Labels<typeof agileSeverities> } {
  const { t } = useTranslation();
  // TODO(human): return the maps translated via t("agile.kinds.<key>") and t("agile.severities.<key>").
  void t;
  return { kinds: agileKinds, severities: agileSeverities };
}
