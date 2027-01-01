/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useLocalStorage } from "@incursion/hooks";
import type { TEffort } from "./agent-chat";
import { useAiProviders } from "./ai-keys";

/**
 * The model and effort this person last chose, or the first model they have a key for. A chat stays with
 * the `company` it began with, which alone can read its history.
 */
export const useAgentModel = (company?: string) => {
  const { data: providers, error, mutate } = useAiProviders();
  const saved = useLocalStorage<string>("agent_model", "");
  const savedEffort = useLocalStorage<TEffort>("agent_effort", "medium");

  const usable = (providers ?? []).filter(({ hint, models }) => hint && models.length > 0);
  const provider = company
    ? usable.find(({ id }) => id === company)
    : (usable.find(({ models }) => models.some(({ id }) => id === saved.storedValue)) ?? usable[0]);
  const model = provider?.models.find(({ id }) => id === saved.storedValue) ?? provider?.models[0];
  const wanted = savedEffort.storedValue ?? "medium";
  const effort: TEffort = model?.efforts.includes(wanted) ? wanted : (model?.efforts.at(-1) ?? "medium");

  return {
    providers,
    error,
    mutate,
    provider,
    model,
    effort,
    setModel: saved.setValue,
    setEffort: savedEffort.setValue,
  };
};
