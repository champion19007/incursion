import { isAxiosError } from "axios";

function collectMessages(value: unknown, depth = 0): string[] {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object" || depth > 5) return [];
  return Object.values(value).flatMap((nested) => collectMessages(nested, depth + 1));
}

/** What to tell someone when a planning change is refused. */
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

export const GOAL_STATUSES = ["planned", "active", "achieved", "archived"] as const;
export const IDEA_STATUSES = ["inbox", "exploring", "accepted", "archived"] as const;
