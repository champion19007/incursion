/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import { EUserPermissions } from "@incursion/constants";
import { AgileConnections } from "@/components/agile/connections";
import { AgileDialog, agileField, agileInput } from "@/components/agile/primitives";
import { ChannelApproval } from "@/components/integrations/channel-approval";
import { ProjectInboundWebhook } from "@/components/project/settings/inbound-webhook";
import { useProject } from "@/hooks/store/use-project";

/** `inbound` is the project's secret address for Zapier, Sentry and forms; the rest are connection providers. */
export type TSetup = "github" | "gitlab" | "bitbucket" | "gogs" | "slack" | "inbound";

type Props = { workspaceSlug: string; name: string; setup: TSetup; onClose: () => void };

/** Sets up an integration that belongs to a project, without leaving the Integrations page. */
export const ConnectDialog = observer(function ConnectDialog({ workspaceSlug, name, setup, onClose }: Props) {
  const { joinedProjectIds, getProjectById } = useProject();
  const projects = joinedProjectIds
    .map((id) => getProjectById(id))
    .filter((project) => project?.member_role === EUserPermissions.ADMIN)
    .filter((project) => project !== undefined);
  const [chosen, setChosen] = useState("");
  const projectId = chosen || projects[0]?.id;

  return (
    <AgileDialog title={`Connect ${name}`} onClose={onClose}>
      {!projectId ? (
        <p className="text-13 text-secondary">
          Only a project&apos;s admins can connect it, and you are not an admin of any project here. Ask one of them, or{" "}
          <Link to={`/${workspaceSlug}/projects/`} className="text-accent-primary underline">
            create a project
          </Link>
          .
        </p>
      ) : (
        <div className="space-y-6">
          <label className={agileField}>
            Project
            <select className={agileInput} value={projectId} onChange={(event) => setChosen(event.target.value)}>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          {setup === "inbound" ? (
            <ProjectInboundWebhook key={projectId} workspaceSlug={workspaceSlug} projectId={projectId} />
          ) : (
            <>
              <ChannelApproval
                key={`${projectId}-approval`}
                name={name}
                workspaceSlug={workspaceSlug}
                projectId={projectId}
              />
              <AgileConnections
                key={projectId}
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                provider={setup}
                name={name}
              />
            </>
          )}
        </div>
      )}
    </AgileDialog>
  );
});
