/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type React from "react";
import {
  Building2,
  ChartLine,
  CircleHelp,
  Download,
  KeyRound,
  LayoutTemplate,
  Link2,
  Lock,
  Mail,
  Megaphone,
  ScrollText,
  SearchX,
  ServerCrash,
  StickyNote,
  Timer,
  Unlink,
  Webhook,
} from "lucide-react";
import {
  ArchiveIcon,
  CycleIcon,
  DashboardIcon,
  DraftIcon,
  EpicIcon,
  EstimatePropertyIcon,
  InboxIcon,
  IntakeIcon,
  LabelPropertyIcon,
  MembersPropertyIcon,
  ModuleIcon,
  ObjectivesIcon,
  PageIcon,
  PriorityPropertyIcon,
  ProjectIcon,
  SearchIcon,
  SettingsGlyphIcon,
  StatePropertyIcon,
  ViewsIcon,
  WorkItemsIcon,
} from "../../icons/incursion-set";
import type {
  CompactAssetType,
  DetailedAssetType,
  HorizontalStackAssetType,
  IllustrationAssetType,
  VerticalStackAssetType,
} from "./asset-types";

type AssetIcon = React.ComponentType<{ className?: string }>;

// Empty states show the subject's icon in a small tile, like the rest of the app's chrome; the keys
// are the ones the old illustrations used, so every caller keeps working.
export const HORIZONTAL_STACK_ASSETS: Record<HorizontalStackAssetType, AssetIcon> = {
  chart: ChartLine,
  customer: Building2,
  epic: EpicIcon,
  estimate: EstimatePropertyIcon,
  export: Download,
  intake: IntakeIcon,
  label: LabelPropertyIcon,
  link: Link2,
  members: MembersPropertyIcon,
  note: StickyNote,
  priority: PriorityPropertyIcon,
  project: ProjectIcon,
  settings: SettingsGlyphIcon,
  state: StatePropertyIcon,
  template: LayoutTemplate,
  token: KeyRound,
  unknown: CircleHelp,
  update: Megaphone,
  webhook: Webhook,
  "work-item": WorkItemsIcon,
  worklog: Timer,
};

export const VERTICAL_STACK_ASSETS: Record<VerticalStackAssetType, AssetIcon> = {
  "archived-cycle": ArchiveIcon,
  "archived-module": ArchiveIcon,
  "archived-work-item": ArchiveIcon,
  changelog: ScrollText,
  customer: Building2,
  cycle: CycleIcon,
  dashboard: DashboardIcon,
  draft: DraftIcon,
  epic: EpicIcon,
  "error-404": SearchX,
  initiative: ObjectivesIcon,
  intake: IntakeIcon,
  "invalid-link": Unlink,
  invitation: Mail,
  module: ModuleIcon,
  "no-access": Lock,
  page: PageIcon,
  project: ProjectIcon,
  "server-error": ServerCrash,
  teamspace: MembersPropertyIcon,
  view: ViewsIcon,
  "work-item": WorkItemsIcon,
};

export const ILLUSTRATION_ASSETS: Record<IllustrationAssetType, AssetIcon> = {
  inbox: InboxIcon,
  search: SearchIcon,
};

/** The subject's icon in a bordered tile, the picture at the top of an empty state. */
export function EmptyStateIcon({ icon: Icon }: { icon: AssetIcon }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-subtle bg-layer-2 text-tertiary">
      <Icon className="size-5" />
    </span>
  );
}

const render = (Icon: AssetIcon | undefined) => (Icon ? <EmptyStateIcon icon={Icon} /> : null);

/** A small picture for an empty list, by name. */
export const getCompactAsset = (assetKey: CompactAssetType): React.ReactNode =>
  render(
    HORIZONTAL_STACK_ASSETS[assetKey as HorizontalStackAssetType] ??
      ILLUSTRATION_ASSETS[assetKey as IllustrationAssetType]
  );

/** A large picture for an empty page, by name. */
export const getDetailedAsset = (assetKey: DetailedAssetType): React.ReactNode =>
  render(
    VERTICAL_STACK_ASSETS[assetKey as VerticalStackAssetType] ?? ILLUSTRATION_ASSETS[assetKey as IllustrationAssetType]
  );
