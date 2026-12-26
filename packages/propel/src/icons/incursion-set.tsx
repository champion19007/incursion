/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Incursion's own icon set: one 16px grid, a 1.5px stroke with round caps and joins, soft corners and
// as few strokes as each idea needs. The older icon files re-export these under their original names,
// so every screen picks them up without import changes.

import * as React from "react";

import type { ISvgIcons } from "./type";

function Glyph({
  color = "currentColor",
  width = "16",
  height = "16",
  className = "text-current",
  children,
  ...rest
}: ISvgIcons) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 16 16"
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  );
}

/** A small filled dot, for the details that read better solid at 16px. */
function Dot({ cx, cy, r = 0.75 }: { cx: number; cy: number; r?: number }) {
  return <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;
}

// ---------- Places (sidebar and rail) ----------

export function HomeIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M2.5 7.1 8 2.6l5.5 4.5v5.15a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5Z" />
      <path d="M6.25 13.75v-2.5a1.75 1.75 0 0 1 3.5 0v2.5" />
    </Glyph>
  );
}

export function InboxIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="2.75" />
      <path d="M2.25 8.75h2.9l.85 1.5h4l.85-1.5h2.9" />
    </Glyph>
  );
}

/** Two branches joining: a pull request. */
export function ReviewsIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="4.25" cy="3.75" r="1.6" />
      <circle cx="4.25" cy="12.25" r="1.6" />
      <circle cx="11.75" cy="12.25" r="1.6" />
      <path d="M4.25 5.35v5.3M11.75 10.65V6a2 2 0 0 0-2-2H7.75M9.25 2.25 7.5 4l1.75 1.75" />
    </Glyph>
  );
}

export function DocsIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="3" y="1.75" width="10" height="12.5" rx="2.5" />
      <path d="M5.75 5.75h4.5M5.75 8.5h4.5M5.75 11.25h2.25" />
    </Glyph>
  );
}

/** A robot's head: the AI agent. */
export function AgentIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M8 4.75V2.5M1.25 8.25v2.5M14.75 8.25v2.5M6.25 11.25h3.5" />
      <rect x="3" y="4.75" width="10" height="9" rx="2.5" />
      <Dot cx={8} cy={1.9} r={1} />
      <Dot cx={6} cy={8.4} r={1} />
      <Dot cx={10} cy={8.4} r={1} />
    </Glyph>
  );
}

export function SearchIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="7.25" cy="7.25" r="4.5" />
      <path d="m10.6 10.6 2.9 2.9" />
    </Glyph>
  );
}

export function YourWorkIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="6.5" cy="5" r="2.5" />
      <path d="M2.25 13.25c.55-2.2 2.15-3.5 4.25-3.5.75 0 1.45.15 2.05.5" />
      <path d="m10.25 11.75 1.4 1.4 2.6-2.9" />
    </Glyph>
  );
}

export function ObjectivesIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="8" cy="8" r="5.75" />
      <circle cx="8" cy="8" r="2.75" />
      <Dot cx={8} cy={8} />
    </Glyph>
  );
}

export function ReportsIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M3 13.25v-4M6.35 13.25v-8M9.65 13.25v-5.5M13 13.25V2.75" />
    </Glyph>
  );
}

export function AnalyticsIcon(props: ISvgIcons) {
  return <ReportsIcon {...props} />;
}

export function AutomationsIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M2.75 7a5.25 5.25 0 0 1 9.3-2.6" />
      <path d="M12.5 1.9v2.75H9.75" />
      <path d="M13.25 9a5.25 5.25 0 0 1-9.3 2.6" />
      <path d="M3.5 14.1v-2.75h2.75" />
    </Glyph>
  );
}

export function ArchiveIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="1.75" y="2.5" width="12.5" height="3.25" rx="1.4" />
      <path d="M2.75 5.75v5.75a2.25 2.25 0 0 0 2.25 2.25h6a2.25 2.25 0 0 0 2.25-2.25V5.75" />
      <path d="M6.5 8.75h3" />
    </Glyph>
  );
}

export function ProjectIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M1.75 4.75a2 2 0 0 1 2-2h2.4c.4 0 .78.18 1.04.48l.86 1.02h4.2a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2h-8.5a2 2 0 0 1-2-2Z" />
    </Glyph>
  );
}

export function DraftIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M10.1 2.9a1.6 1.6 0 0 1 2.25 0l.75.75a1.6 1.6 0 0 1 0 2.25L6.25 12.75l-3.5.5.5-3.5Z" />
      <path d="m9 4 3 3" />
    </Glyph>
  );
}

export function DashboardIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2.25" y="2.25" width="5" height="6.5" rx="1.5" />
      <rect x="8.75" y="2.25" width="5" height="3.75" rx="1.5" />
      <rect x="8.75" y="7.5" width="5" height="6.25" rx="1.5" />
      <rect x="2.25" y="10.25" width="5" height="3.5" rx="1.5" />
    </Glyph>
  );
}

export function SettingsGlyphIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M3 5h4.5M10.5 5H13M3 11h2.5M8.5 11H13" />
      <circle cx="9" cy="5" r="1.5" />
      <circle cx="7" cy="11" r="1.5" />
    </Glyph>
  );
}

export function ComposeIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M7.25 2.75H5a2.25 2.25 0 0 0-2.25 2.25v6A2.25 2.25 0 0 0 5 13.25h6A2.25 2.25 0 0 0 13.25 11V8.75" />
      <path d="M11.4 2.35a1.3 1.3 0 0 1 1.85 1.85L8.5 8.95l-2.25.4.4-2.25Z" />
    </Glyph>
  );
}

// ---------- Project tabs ----------

export function WorkItemsIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M5 2.25h6.25a2.5 2.5 0 0 1 2.5 2.5V11" />
      <rect x="2.25" y="4.75" width="9" height="9" rx="2.25" />
    </Glyph>
  );
}

export function CycleIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M13.25 8A5.25 5.25 0 1 1 11.7 4.3" />
      <path d="M12.25 2.25v2.5h-2.5" />
      <Dot cx={8} cy={8} r={1} />
    </Glyph>
  );
}

export function ModuleIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M7.25 2.2a1.5 1.5 0 0 1 1.5 0l3.75 2.15a1.5 1.5 0 0 1 .75 1.3v4.7a1.5 1.5 0 0 1-.75 1.3L8.75 13.8a1.5 1.5 0 0 1-1.5 0L3.5 11.65a1.5 1.5 0 0 1-.75-1.3v-4.7a1.5 1.5 0 0 1 .75-1.3Z" />
      <path d="M3 4.9 8 7.75l5-2.85M8 7.75V14" />
    </Glyph>
  );
}

export function IntakeIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M2.25 8.75v2.75a2.25 2.25 0 0 0 2.25 2.25h7a2.25 2.25 0 0 0 2.25-2.25V8.75" />
      <path d="M2.25 8.75h2.9l.85 1.5h4l.85-1.5h2.9" />
      <path d="M8 2.25v4.5M6 4.75l2 2 2-2" />
    </Glyph>
  );
}

export function ViewsIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M1.75 8c1.35-2.8 3.55-4.25 6.25-4.25S12.9 5.2 14.25 8c-1.35 2.8-3.55 4.25-6.25 4.25S3.1 10.8 1.75 8Z" />
      <circle cx="8" cy="8" r="2" />
    </Glyph>
  );
}

export function PageIcon(props: ISvgIcons) {
  return <DocsIcon {...props} />;
}

export function EpicIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M8.9 1.75 3.6 8.9h4.15l-.65 5.35 5.3-7.15H8.25Z" />
    </Glyph>
  );
}

/** One item picked up, the rest waiting below it. */
export function BacklogIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2.25" y="2.5" width="11.5" height="4.25" rx="1.75" />
      <path d="M4 10h8M5.75 13.25h4.5" />
    </Glyph>
  );
}

export function GoalsIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M3.75 14V2.75" />
      <path d="M3.75 3h7.6a.75.75 0 0 1 .62 1.17L10.5 6.25l1.47 2.08a.75.75 0 0 1-.62 1.17h-7.6" />
    </Glyph>
  );
}

export function BudgetIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M3.5 4.75 9.9 2.6a1.25 1.25 0 0 1 1.65 1.18v.97" />
      <rect x="1.75" y="4.75" width="12.5" height="8.75" rx="2.25" />
      <path d="M14.25 7.75H11.5a1.4 1.4 0 0 0 0 2.8h2.75" />
    </Glyph>
  );
}

// ---------- Layouts ----------

export function ListLayoutIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <Dot cx={3} cy={4} />
      <Dot cx={3} cy={8} />
      <Dot cx={3} cy={12} />
      <path d="M6 4h7.5M6 8h7.5M6 12h5" />
    </Glyph>
  );
}

export function BoardLayoutIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2" y="2.5" width="3" height="11" rx="1.5" />
      <rect x="6.5" y="2.5" width="3" height="7" rx="1.5" />
      <rect x="11" y="2.5" width="3" height="9" rx="1.5" />
    </Glyph>
  );
}

export function CalendarLayoutIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2.25" y="3.25" width="11.5" height="10.5" rx="2.5" />
      <path d="M2.25 6.75h11.5M5.5 2v2.5M10.5 2v2.5" />
      <Dot cx={8} cy={10.25} />
    </Glyph>
  );
}

export function SheetLayoutIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.5" />
      <path d="M2.25 6.25h11.5M6.25 6.25v7.5" />
    </Glyph>
  );
}

export function TimelineLayoutIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M2.5 4h6M5.5 8h8M3.5 12h5" />
    </Glyph>
  );
}

export function CardLayoutIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2.25" y="2.5" width="11.5" height="5" rx="2" />
      <rect x="2.25" y="9.5" width="11.5" height="4" rx="2" />
    </Glyph>
  );
}

export function GridLayoutIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <rect x="2.25" y="2.25" width="4.75" height="4.75" rx="1.5" />
      <rect x="9" y="2.25" width="4.75" height="4.75" rx="1.5" />
      <rect x="2.25" y="9" width="4.75" height="4.75" rx="1.5" />
      <rect x="9" y="9" width="4.75" height="4.75" rx="1.5" />
    </Glyph>
  );
}

// ---------- Work item properties ----------

export function StatePropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 4.75a3.25 3.25 0 0 1 0 6.5Z" fill="currentColor" stroke="none" />
    </Glyph>
  );
}

export function PriorityPropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M3.5 12.5v-2M8 12.5v-5M12.5 12.5v-8" />
    </Glyph>
  );
}

export function LabelPropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M2.25 3.6v3.55c0 .4.16.78.44 1.06l4.85 4.85a1.5 1.5 0 0 0 2.12 0l3.3-3.3a1.5 1.5 0 0 0 0-2.12L8.1 2.79a1.5 1.5 0 0 0-1.06-.44H3.5a1.25 1.25 0 0 0-1.25 1.25Z" />
      <Dot cx={5.25} cy={5.25} />
    </Glyph>
  );
}

export function MembersPropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="6" cy="5.25" r="2.25" />
      <path d="M1.75 13.25c.5-2 2.1-3.25 4.25-3.25s3.75 1.25 4.25 3.25" />
      <path d="M10.5 3.2a2.25 2.25 0 0 1 0 4.1M12 10.25c1.1.45 1.9 1.5 2.25 3" />
    </Glyph>
  );
}

export function UserPropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="8" cy="5.25" r="2.75" />
      <path d="M2.75 13.75c.7-2.4 2.7-3.75 5.25-3.75s4.55 1.35 5.25 3.75" />
    </Glyph>
  );
}

function CalendarBase() {
  return (
    <>
      <rect x="2.25" y="3.25" width="11.5" height="10.5" rx="2.5" />
      <path d="M2.25 6.75h11.5M5.5 2v2.5M10.5 2v2.5" />
    </>
  );
}

export function StartDatePropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <CalendarBase />
      <path d="M5.75 10.25h4.25M8.5 8.75l1.5 1.5-1.5 1.5" />
    </Glyph>
  );
}

export function DueDatePropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <CalendarBase />
      <path d="m5.75 10.25 1.5 1.4 3-2.9" />
    </Glyph>
  );
}

export function EstimatePropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <path d="M2.75 11.75a5.25 5.25 0 1 1 10.5 0" />
      <path d="m8 11.75 2.5-3.75" />
    </Glyph>
  );
}

export function ParentPropertyIcon(props: ISvgIcons) {
  return (
    <Glyph {...props}>
      <circle cx="4.25" cy="3.75" r="1.5" />
      <circle cx="11.75" cy="12.25" r="1.5" />
      <path d="M4.25 5.25v4.5a2.5 2.5 0 0 0 2.5 2.5h3.5" />
    </Glyph>
  );
}
