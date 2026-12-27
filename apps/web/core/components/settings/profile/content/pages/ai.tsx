/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { AiKeys } from "@/components/agent/ai-keys";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsSection } from "@/components/settings/section";

export function AiProfileSettings() {
  return (
    <>
      <SettingsHeading
        title="AI agent"
        description="Use the agent on your own accounts. Only you can use what you add here."
      />
      <SettingsSection title="AI companies" card={false}>
        <AiKeys only="ai" />
      </SettingsSection>
      <SettingsSection title="Code" card={false}>
        <AiKeys only="github" />
      </SettingsSection>
    </>
  );
}
