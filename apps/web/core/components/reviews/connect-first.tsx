// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { ArrowRight } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { BrandLogo } from "@/components/common/brand-logo";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { HOSTS, type TReviewHost } from "./reviews";

const HOW: Record<TReviewHost, string> = {
  github: "Pick a repository and approve it on GitHub",
  gitlab: "Paste one address into the project's webhooks",
  bitbucket: "Paste one address into the repository's webhooks",
  gogs: "For a server you run yourself",
};

/** Reviews before any repository is connected: choose a host and connect it here. */
export const ConnectFirst = observer(function ConnectFirst({ onConnect }: { onConnect: (host: TReviewHost) => void }) {
  const { joinedProjectIds, getProjectById } = useProject();
  const { allowPermissions } = useUserPermissions();
  const { toggleCreateProjectModal } = useCommandPalette();
  // The connect dialog offers the same projects.
  const canConnect = joinedProjectIds.some((id) => getProjectById(id)?.member_role === EUserPermissions.ADMIN);
  const canCreate = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.WORKSPACE
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-xl px-6 py-12 max-md:pb-24 md:py-20">
        <h1 className="text-24 font-semibold tracking-tight text-balance text-primary">
          See pull requests next to the work
        </h1>
        <p className="mt-2 max-w-[58ch] text-14 leading-6 text-pretty text-secondary">
          Connect a repository and each pull request shows here with its reviewers, its checks and the work items it
          mentions. Merging one can move its work item to done.
        </p>
        {canConnect ? (
          <>
            <h2 className="mt-9 text-14 font-semibold text-primary">Where is your code?</h2>
            <ul className="mt-3 divide-y divide-subtle overflow-hidden rounded-xl border border-subtle-1">
              {(Object.keys(HOSTS) as TReviewHost[]).map((host) => (
                <li key={host}>
                  <button
                    type="button"
                    onClick={() => onConnect(host)}
                    className="group flex w-full items-center gap-4 px-4 py-3.5 text-left hover:bg-layer-transparent-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-strong"
                  >
                    {/* One logo a row, so the names line up. */}
                    <BrandLogo brand={HOSTS[host].logos[0]} className="size-9 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-14 font-semibold text-primary">Connect {HOSTS[host].name}</span>
                      <span className="block text-13 leading-5 text-secondary">{HOW[host]}</span>
                    </span>
                    <ArrowRight
                      className="size-4 shrink-0 text-tertiary transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                      aria-hidden
                    />
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-13 leading-5 text-tertiary">
              Only pull requests that change after you connect show up, starting with the next one.
            </p>
          </>
        ) : canCreate ? (
          <div className="mt-8 rounded-xl border border-subtle-1 p-5">
            <h2 className="text-14 font-semibold text-primary">First, a project to connect it to</h2>
            <p className="mt-1 text-14 leading-6 text-secondary">
              A repository belongs to a project, and you do not run one here yet. Create one, then choose GitHub,
              GitLab, Bitbucket or your own server on this page.
            </p>
            <Button size="xl" className="mt-4" onClick={() => toggleCreateProjectModal(true)}>
              Create a project
            </Button>
          </div>
        ) : (
          <p className="mt-8 text-14 leading-6 text-secondary">
            Repositories are connected by a project&apos;s admins. Ask one of yours to open this page and connect it.
          </p>
        )}
      </div>
    </div>
  );
});
