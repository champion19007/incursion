import { useTranslation } from "@incursion/i18n";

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
  const translate = <T extends Record<string, string>>(obj: T, ns: string): Labels<T> =>
    Object.fromEntries(Object.keys(obj).map((k) => [k, t(`agile.${ns}.${k}`)])) as Labels<T>;
  return { kinds: translate(agileKinds, "kinds"), severities: translate(agileSeverities, "severities") };
}
