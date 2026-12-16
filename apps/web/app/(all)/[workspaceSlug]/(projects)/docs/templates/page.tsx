/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "next/navigation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { DocsTemplates } from "@/components/docs/docs-templates";

export default function WorkspaceDocsTemplatesPage() {
  const { workspaceSlug } = useParams();
  return (
    <>
      <WorkspacePageHead title="Doc templates" />
      <DocsTemplates workspaceSlug={workspaceSlug?.toString() ?? ""} />
    </>
  );
}
