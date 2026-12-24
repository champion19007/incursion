/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { AiKeys } from "@/components/agent/ai-keys";
import { SettingsHeading } from "@/components/settings/heading";

export function AiProfileSettings() {
  return (
    <>
      <SettingsHeading
        title="AI agent"
        description="Use the agent on your own accounts. Only you can use what you add here."
      />
      <h2 className="mt-7 mb-3 text-14 font-medium text-primary">AI companies</h2>
      <AiKeys only="ai" />
      <h2 className="mt-9 mb-3 text-14 font-medium text-primary">Code</h2>
      <AiKeys only="github" />
    </>
  );
}
