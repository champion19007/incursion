/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { lazy, Suspense } from "react";
import type {
  CompactAssetType,
  DetailedAssetType,
  HorizontalStackAssetType,
  IllustrationAssetType,
  VerticalStackAssetType,
} from "./asset-types";

type AssetComponent = React.ComponentType<{ className?: string }>;

// Each illustration is a large inline SVG. Loading them on demand keeps the ~40 of them out of
// every page that shows an empty state; only the one on screen is fetched.
const load = (importer: () => Promise<Record<string, unknown>>, name: string): AssetComponent =>
  lazy(() => importer().then((m) => ({ default: m[name] as AssetComponent })));

// Horizontal Stack Asset Registry
export const HORIZONTAL_STACK_ASSETS: Record<HorizontalStackAssetType, AssetComponent> = {
  customer: load(() => import("./horizontal-stack/customer"), "CustomerHorizontalStackIllustration"),
  epic: load(() => import("./horizontal-stack/epic"), "EpicHorizontalStackIllustration"),
  estimate: load(() => import("./horizontal-stack/estimate"), "EstimateHorizontalStackIllustration"),
  export: load(() => import("./horizontal-stack/export"), "ExportHorizontalStackIllustration"),
  intake: load(() => import("./horizontal-stack/intake"), "IntakeHorizontalStackIllustration"),
  label: load(() => import("./horizontal-stack/label"), "LabelHorizontalStackIllustration"),
  link: load(() => import("./horizontal-stack/link"), "LinkHorizontalStackIllustration"),
  members: load(() => import("./horizontal-stack/members"), "MembersHorizontalStackIllustration"),
  note: load(() => import("./horizontal-stack/note"), "NoteHorizontalStackIllustration"),
  priority: load(() => import("./horizontal-stack/priority"), "PriorityHorizontalStackIllustration"),
  project: load(() => import("./horizontal-stack/project"), "ProjectHorizontalStackIllustration"),
  settings: load(() => import("./horizontal-stack/settings"), "SettingsHorizontalStackIllustration"),
  state: load(() => import("./horizontal-stack/state"), "StateHorizontalStackIllustration"),
  template: load(() => import("./horizontal-stack/template"), "TemplateHorizontalStackIllustration"),
  token: load(() => import("./horizontal-stack/token"), "TokenHorizontalStackIllustration"),
  unknown: load(() => import("./horizontal-stack/unknown"), "UnknownHorizontalStackIllustration"),
  update: load(() => import("./horizontal-stack/update"), "UpdateHorizontalStackIllustration"),
  webhook: load(() => import("./horizontal-stack/webhook"), "WebhookHorizontalStackIllustration"),
  "work-item": load(() => import("./horizontal-stack/work-item"), "WorkItemHorizontalStackIllustration"),
  worklog: load(() => import("./horizontal-stack/worklog"), "WorklogHorizontalStackIllustration"),
};

// Vertical Stack Asset Registry
export const VERTICAL_STACK_ASSETS: Record<VerticalStackAssetType, AssetComponent> = {
  "archived-cycle": load(() => import("./vertical-stack/archived-cycle"), "ArchivedCycleVerticalStackIllustration"),
  "archived-module": load(() => import("./vertical-stack/archived-module"), "ArchivedModuleVerticalStackIllustration"),
  "archived-work-item": load(
    () => import("./vertical-stack/archived-work-item"),
    "ArchivedWorkItemVerticalStackIllustration"
  ),
  changelog: load(() => import("./vertical-stack/changelog"), "ChangelogVerticalStackIllustration"),
  customer: load(() => import("./vertical-stack/customer"), "CustomerVerticalStackIllustration"),
  cycle: load(() => import("./vertical-stack/cycle"), "CycleVerticalStackIllustration"),
  dashboard: load(() => import("./vertical-stack/dashboard"), "DashboardVerticalStackIllustration"),
  draft: load(() => import("./vertical-stack/draft"), "DraftVerticalStackIllustration"),
  epic: load(() => import("./vertical-stack/epic"), "EpicVerticalStackIllustration"),
  "error-404": load(() => import("./vertical-stack/404-error"), "Error404VerticalStackIllustration"),
  initiative: load(() => import("./vertical-stack/initiative"), "InitiativeVerticalStackIllustration"),
  "invalid-link": load(() => import("./vertical-stack/invalid-link"), "InvalidLinkVerticalStackIllustration"),
  module: load(() => import("./vertical-stack/module"), "ModuleVerticalStackIllustration"),
  "no-access": load(() => import("./vertical-stack/no-access"), "NoAccessVerticalStackIllustration"),
  page: load(() => import("./vertical-stack/page"), "PageVerticalStackIllustration"),
  project: load(() => import("./vertical-stack/project"), "ProjectVerticalStackIllustration"),
  "server-error": load(() => import("./vertical-stack/server-error"), "ServerErrorVerticalStackIllustration"),
  teamspace: load(() => import("./vertical-stack/teamspace"), "TeamspaceVerticalStackIllustration"),
  view: load(() => import("./vertical-stack/view"), "ViewVerticalStackIllustration"),
  "work-item": load(() => import("./vertical-stack/work-item"), "WorkItemVerticalStackIllustration"),
};

// Illustration Asset Registry
export const ILLUSTRATION_ASSETS: Record<IllustrationAssetType, AssetComponent> = {
  inbox: load(() => import("./illustration/inbox"), "InboxIllustration"),
  search: load(() => import("./illustration/search"), "SearchIllustration"),
};

const render = (AssetComponent: AssetComponent | undefined, assetKey: string, className?: string) => {
  if (!AssetComponent) {
    console.warn(`Asset "${assetKey}" not found in asset registry`);
    return null;
  }
  return (
    <Suspense fallback={null}>
      <AssetComponent className={className} />
    </Suspense>
  );
};

// Helper functions to get assets
export const getCompactAsset = (assetKey: CompactAssetType, className?: string): React.ReactNode =>
  render(
    HORIZONTAL_STACK_ASSETS[assetKey as HorizontalStackAssetType] ||
      ILLUSTRATION_ASSETS[assetKey as IllustrationAssetType],
    assetKey,
    className
  );

export const getDetailedAsset = (assetKey: DetailedAssetType, className?: string): React.ReactNode =>
  render(
    VERTICAL_STACK_ASSETS[assetKey as VerticalStackAssetType] || ILLUSTRATION_ASSETS[assetKey as IllustrationAssetType],
    assetKey,
    className
  );
