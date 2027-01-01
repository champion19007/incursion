// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { copyTextToClipboard } from "@incursion/utils";

/** What Datadog sends, in its own variables. The server reads these names (edge: inbound-message.ts). */
const DATADOG_PAYLOAD = `{
  "title": "$EVENT_TITLE",
  "description": "$TEXT_ONLY_MSG\\n$LINK",
  "priority": "$ALERT_PRIORITY",
  "alert_transition": "$ALERT_TRANSITION"
}`;

/** The steps to take in each tool that sends to a project's secret address. The ids are the server's (routes/inbound.ts). */
export const GUIDES = {
  zapier: {
    steps: [
      "In Zapier, create a Zap and choose what starts it, such as a new form answer.",
      "Add an action, choose Webhooks by Zapier, and pick POST. Zapier may ask for a paid plan here.",
      "Paste the address into URL, and set Payload Type to json.",
      "Under Data, type title on the left and pick the text for it on the right. Add description the same way if you want one.",
      "Test the step. A work item appears in this project.",
    ],
  },
  make: {
    steps: [
      "In Make, create a scenario and choose what starts it, such as a new form answer.",
      "Add the HTTP module and choose Make a request.",
      "Paste the address into URL, and set Method to POST.",
      "Set the body content type to application/json and the input method to Data structure. Add two text items to it, title and description, and pick what goes in each.",
      "Run the scenario once. A work item appears in this project.",
    ],
  },
  n8n: {
    steps: [
      "In n8n, create a workflow and choose what starts it.",
      "Add an HTTP Request node. Set Method to POST and paste the address into URL.",
      "Turn on Send Body, and keep JSON and Using Fields Below.",
      "Add a field named title and pick the text for it. Add description the same way if you want one.",
      "Execute the workflow. A work item appears in this project.",
    ],
  },
  sentry: {
    steps: [
      "In Sentry, open Settings, then Integrations and Custom Integrations.",
      "Choose Create New Integration, then Internal Integration, and name it Incursion.",
      "Paste the address into Webhook URL, turn on Alert Action (Alert Rule Action in older versions), and save.",
      "Open Alerts and create an alert, or edit one. Add the action Send a notification via an integration, and choose Incursion.",
      "The next error that sets off the alert becomes a work item, with a link back to Sentry.",
    ],
  },
  pagerduty: {
    steps: [
      "In PagerDuty, open Integrations, then Generic Webhooks (v3), and choose New Webhook.",
      "Paste the address into Webhook URL.",
      "Choose the service or team whose incidents you want here.",
      "Under Event Subscription, keep only incident.triggered. Anything else is ignored.",
      "Choose Add Webhook. Each new incident becomes a work item with its priority and a link. PagerDuty's own test event does not make one.",
    ],
  },
  datadog: {
    steps: [
      "In Datadog, open Integrations, find Webhooks, and add a new webhook named incursion.",
      "Paste the address into URL.",
      "Replace what is in Payload with the text below, and save.",
      "Open a monitor and add @webhook-incursion to its message.",
      "Each new alert becomes a work item with its priority and a link. Reminders and recoveries do not.",
    ],
    payload: DATADOG_PAYLOAD,
  },
} satisfies Record<string, { steps: string[]; payload?: string }>;
export type TGuided = keyof typeof GUIDES;

/** What to do in the tool itself, once its address is made. */
export function SetupSteps({ tool }: { tool: TGuided }) {
  const guide: { steps: string[]; payload?: string } = GUIDES[tool];
  return (
    <section>
      <h3 className="text-13 font-medium">Then, step by step</h3>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-13 leading-5 text-secondary">
        {guide.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {guide.payload && (
        <div className="mt-3 flex items-start gap-2">
          <pre className="font-mono min-w-0 flex-1 overflow-x-auto rounded-md bg-layer-1 p-3 text-12">
            {guide.payload}
          </pre>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void copyTextToClipboard(guide.payload ?? "").then(() =>
                setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied" })
              )
            }
          >
            Copy
          </Button>
        </div>
      )}
    </section>
  );
}
