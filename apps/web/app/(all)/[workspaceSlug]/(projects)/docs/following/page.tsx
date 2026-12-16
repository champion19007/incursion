/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "next/navigation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { DocsFollowing } from "@/components/docs/docs-pages";

export default function WorkspaceDocsFollowingPage() {
  const { workspaceSlug } = useParams();
  return (
    <>
      <WorkspacePageHead title="Following" />
      <DocsFollowing workspaceSlug={workspaceSlug?.toString() ?? ""} />
    </>
  );
}
