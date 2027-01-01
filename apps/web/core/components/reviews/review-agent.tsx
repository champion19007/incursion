// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { Button } from "@incursion/propel/button";
import { Checkbox, Input } from "@incursion/ui";
import { CHORES, choresTask, reviewTask, type TChore } from "@/components/agent/tasks";
import { workbenchFor, type TTask } from "@/components/agent/workbench";
import { useUser } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { checksOf, type TReview } from "./reviews";

/** Hands a GitHub pull request to the agent: to review it, or to do the chores that keep it from merging. */
export const ReviewAgent = observer(function ReviewAgent({
  workspaceSlug,
  review,
}: {
  workspaceSlug: string;
  review: TReview;
}) {
  const router = useAppRouter();
  const { data: user } = useUser();
  const [chosen, setChosen] = useState<TChore[]>([]);
  const [reviewers, setReviewers] = useState("");
  const pr = { repository: review.repository, number: Number(review.number) };
  const hand = (task: TTask) => {
    workbenchFor(workspaceSlug, user?.id ?? "").hand(task);
    router.push(`/${workspaceSlug}/agent/`);
  };
  // Only what makes sense for this pull request now.
  const offered = (Object.keys(CHORES) as TChore[]).filter(
    (chore) => (chore !== "checks" || checksOf(review) === "failed") && (chore !== "ready" || review.draft)
  );
  const picked = offered.filter((chore) => chosen.includes(chore));

  return (
    <section aria-label="Agent" className="mt-4 grid rounded-xl border border-subtle bg-layer-2 md:grid-cols-2">
      <div className="border-subtle p-4 max-md:border-b md:border-r">
        <h2 className="text-13 font-semibold text-primary">Review against the plan</h2>
        <p className="mt-1.5 mb-4 text-13 leading-5 text-secondary">
          The agent reads the change and its work items, and tells you what is missing or wrong. Nothing is posted.
        </p>
        <Button variant="secondary" size="lg" onClick={() => hand(reviewTask(pr))}>
          Review it
        </Button>
      </div>
      {review.status === "open" && (
        <form
          className="p-4"
          onSubmit={(event) => {
            event.preventDefault();
            hand(choresTask(pr, picked, reviewers.trim()));
          }}
        >
          <h2 className="text-13 font-semibold text-primary">Autopilot</h2>
          <ul className="mt-2.5 mb-4 space-y-2">
            {offered.map((chore) => (
              <li key={chore}>
                <label className="flex w-fit cursor-pointer items-center gap-2 text-13 text-primary">
                  <Checkbox
                    checked={chosen.includes(chore)}
                    onChange={(event) =>
                      setChosen(event.target.checked ? [...chosen, chore] : chosen.filter((one) => one !== chore))
                    }
                  />
                  {CHORES[chore].label}
                </label>
                {chore === "reviewers" && chosen.includes(chore) && (
                  <Input
                    value={reviewers}
                    onChange={(event) => setReviewers(event.target.value)}
                    required
                    aria-label="GitHub usernames to ask"
                    placeholder="GitHub usernames, with commas"
                    className="mt-2 ml-6 w-64 max-w-[calc(100%-1.5rem)] text-13"
                  />
                )}
              </li>
            ))}
          </ul>
          <Button type="submit" variant="secondary" size="lg" disabled={picked.length === 0}>
            Start
          </Button>
          <p className="mt-2.5 text-12 leading-4 text-tertiary">You approve each change before it is made.</p>
        </form>
      )}
    </section>
  );
});
