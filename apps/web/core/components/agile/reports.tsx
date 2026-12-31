// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { Link } from "react-router";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Avatar } from "@incursion/ui";
import { calculateTimeAgo, renderFormattedDate } from "@incursion/utils";
import { agileService } from "@/services/agile.service";
import type { AgileActivity, AgileConfiguration } from "@/services/agile.service";
import { useAgileLabels } from "./labels";
import { AgileHeading, AgilePage, EmptyState, ListLoading, LoadFailed, Pager } from "./primitives";
import { readableValue } from "./readable-value";

/** The stored names of fields that do not read as words. */
const FIELDS: Record<string, string> = {
  state: "status",
  state_id: "status",
  estimate_point: "estimate",
  cycles: "sprint",
  cycle: "sprint",
  cycle_id: "sprint",
  modules: "module",
  parent: "parent",
  parent_id: "parent",
  description_html: "description",
  assignees: "assignees",
  target_date: "due date",
  role_points: "points",
  is_iocaine: "team under pressure",
  lane: "swimlane",
  kind: "type",
  epic_ids: "epics",
  blocked_note: "blocked reason",
  attributes: "custom properties",
};
const LONG_TEXT = new Set(["description", "description_html", "comment"]);
const day = (event: AgileActivity) => renderFormattedDate(event.created_at) ?? "";

/** Everything that happened in the project, newest first, under the day it happened. */
export function AgileTimeline({
  workspaceSlug,
  projectId,
  config,
}: {
  workspaceSlug: string;
  projectId: string;
  config: AgileConfiguration;
}) {
  const { t } = useTranslation();
  const { kinds, severities } = useAgileLabels();
  // What the project calls the ids that are stored: its swimlanes, roles, types, fields and their choices.
  const named = [
    ...config.lanes,
    ...config.estimation_roles,
    ...config.issue_types,
    ...config.severities,
    ...config.custom_fields,
  ];
  const names = { ...kinds, ...severities, ...Object.fromEntries(named.map((entry) => [entry.id, entry.name])) };
  const [page, setPage] = useState(1);
  const timeline = useSWR(["agile-timeline", workspaceSlug, projectId, page], () =>
    agileService.timeline(workspaceSlug, projectId, page)
  );
  const events = timeline.data?.results ?? [];
  const days = [...new Set(events.map(day))];
  return (
    <AgilePage wide={false}>
      <AgileHeading title={t("agile.workbench.view_timeline")} description={t("agile.reports.purpose")} />
      {timeline.isLoading && <ListLoading />}
      {timeline.error && !timeline.data && (
        <LoadFailed message={t("agile.reports.activity_failed")} onRetry={() => void timeline.mutate()} />
      )}
      {timeline.data?.count === 0 && (
        <EmptyState title={t("agile.reports.no_activity_title")}>{t("agile.reports.no_activity_body")}</EmptyState>
      )}
      {days.map((date) => (
        <section key={date} className="mb-5">
          <h2 className="mb-1.5 text-12 font-medium text-secondary">{date}</h2>
          <ul className="divide-y divide-subtle rounded-lg border border-subtle">
            {events
              .filter((event) => day(event) === date)
              .map((event) => (
                <Event key={event.id} event={event} names={names} workspaceSlug={workspaceSlug} />
              ))}
          </ul>
        </section>
      ))}
      <Pager page={page} next={timeline.data?.next_page} onPage={setPage} />
    </AgilePage>
  );
}

function Event({
  event,
  names,
  workspaceSlug,
}: {
  event: AgileActivity;
  names: Record<string, string>;
  workspaceSlug: string;
}) {
  const { t } = useTranslation();
  const before = readableValue(event.old_value, names);
  const after = readableValue(event.new_value, names);
  const field = event.field ? (FIELDS[event.field] ?? event.field.replaceAll("_", " ")) : "";
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <Avatar name={event.actor} size={24} showTooltip={false} />
      <div className="min-w-0 flex-1 text-13 leading-5">
        <p className="text-secondary">
          <span className="font-medium text-primary">{event.actor}</span> {event.verb}
          {field && ` ${field}`}{" "}
          <Link
            className="font-medium text-primary hover:underline"
            to={`/${workspaceSlug}/browse/${event.identifier}/`}
          >
            {event.identifier} {event.name}
          </Link>
        </p>
        {(before || after) && !LONG_TEXT.has(event.field) && (
          <p className="line-clamp-2 text-12 break-words text-secondary">
            {before && `${before} → `}
            {after || t("agile.reports.removed")}
          </p>
        )}
      </div>
      <time
        className="shrink-0 text-12 leading-5 text-secondary"
        dateTime={event.created_at}
        title={new Date(event.created_at).toLocaleString()}
      >
        {calculateTimeAgo(event.created_at)}
      </time>
    </li>
  );
}
