import { isAxiosError } from "axios";

export const planningInput =
  "min-h-8 w-full rounded-md border border-strong bg-surface-1 px-2.5 py-1 text-13 text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong";
export const planningButton =
  "min-h-8 rounded-md border border-subtle bg-surface-1 px-2.5 py-1 text-13 font-medium text-primary hover:bg-layer-2 aria-pressed:border-accent-strong aria-pressed:bg-layer-2 aria-pressed:font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong disabled:cursor-not-allowed disabled:opacity-50";

export const planningPrimaryButton =
  "min-h-8 rounded-md bg-accent-primary px-2.5 py-1 text-13 font-medium text-inverse hover:bg-accent-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong disabled:cursor-not-allowed disabled:opacity-50";

export const planningTab =
  "min-h-8 border-b-2 border-transparent px-1 py-2 text-13 text-secondary hover:text-primary aria-pressed:border-accent-strong aria-pressed:font-medium aria-pressed:text-accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong disabled:opacity-50";

function collectMessages(value: unknown, depth = 0): string[] {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object" || depth > 5) return [];
  return Object.values(value).flatMap((nested) => collectMessages(nested, depth + 1));
}

export function planningError(error: unknown): string {
  if (isAxiosError(error)) {
    const data: unknown = error.response?.data;
    if (data && typeof data === "object") {
      const messages = collectMessages(data);
      if (messages.length) return messages.join(" ");
    }
  }
  return "Could not save this change. Check your connection and try again.";
}

export const goalStatuses = {
  planned: "Planned",
  active: "Active",
  achieved: "Achieved",
  archived: "Archived",
} as const;
export const ideaStatuses = {
  inbox: "Inbox",
  exploring: "Exploring",
  accepted: "Accepted",
  archived: "Archived",
} as const;
