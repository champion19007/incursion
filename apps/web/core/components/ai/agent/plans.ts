// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import type { TAiAgentPlan, TAiAgentResponse } from "@/edge/session";

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A two-week "Sprint 1" starting today. */
export const starterCycle = (): NonNullable<TAiAgentPlan["cycle"]> => ({
  name: "Sprint 1",
  start_date: isoDay(Date.now()),
  end_date: isoDay(Date.now() + 14 * DAY_MS),
});

const item = (
  ref: string,
  name: string,
  description: string,
  priority: "urgent" | "high" | "medium",
  label: string
) => ({
  ref,
  name,
  description,
  description_html: `<p>${description}</p>`,
  priority,
  labels: [label],
  target_date: null,
});

/** A ready-made plan to try when the AI is unavailable. */
export const samplePlanResponse = (): TAiAgentResponse => ({
  mode: "plan",
  summary: "Ready to create Customer Onboarding Fix (ONB) with Sprint 1, 3 problems, 2 links, and 1 risk.",
  stepsExplained: ["Change the project's visibility, the first cycle or the priorities before you apply."],
  plan: {
    project: {
      mode: "create",
      name: "Customer Onboarding Fix",
      identifier: "ONB",
      description: "Onboarding reliability fixes with linked dependencies and delivery risks.",
      network: 2,
    },
    cycle: starterCycle(),
    labels: [
      { name: "Reliability", color: "#ef4444" },
      { name: "UX", color: "#3b82f6" },
    ],
    items: [
      item(
        "p1",
        "Fix OAuth session drop during email confirmation",
        "Users returning from verification links lose their active session.",
        "urgent",
        "Reliability"
      ),
      item(
        "p2",
        "Preserve workspace draft after sign-up redirect",
        "Keep entered workspace name and settings across the OAuth handoff.",
        "high",
        "UX"
      ),
      item(
        "p3",
        "Add onboarding progress checklist fallback",
        "Show next steps if invite emails are delayed.",
        "medium",
        "UX"
      ),
    ],
    relations: [
      { itemRef: "p2", relatedRef: "p1", type: "blocked_by", note: "Needs the OAuth session fix first." },
      { itemRef: "p2", relatedRef: "p3", type: "relates_to", note: "Connected onboarding flow." },
    ],
    risks: [
      {
        title: "Drop-off during verification spike",
        description: "Delayed mail or lost OAuth cookies can cause users to abandon sign-up.",
        likelihood: "Medium",
        impact: "High",
        status: "Identified",
        linkedItemRef: "p1",
      },
    ],
  },
});
