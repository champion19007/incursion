/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useRef } from "react";
import { AGENT_ACTOR } from "@incursion/edge-sync";
import type { TMentionSection, TMentionSuggestion } from "@incursion/editor";
import type {
  TSearchEntities,
  TSearchEntityRequestPayload,
  TSearchResponse,
  TUserSearchResponse,
} from "@incursion/types";
import { AgentIcon } from "@incursion/propel/icons";
import { Avatar } from "@incursion/ui";
// helpers
import { getFileURL } from "@incursion/utils";

type TArgs = {
  searchEntity: (payload: TSearchEntityRequestPayload) => Promise<TSearchResponse>;
  /** Also suggests the AI agent: only where mentioning it does something. */
  withAgent?: boolean;
};

/** The people suggested after typing @ in the editor. */
export const useEditorMention = (args: TArgs) => {
  const { searchEntity, withAgent = false } = args;
  // The editor keeps the first fetchMentions it was given, from before the person's keys were loaded.
  const offersAgent = useRef(withAgent);
  useEffect(() => {
    offersAgent.current = withAgent;
  }, [withAgent]);
  // fetch mentions handler
  const fetchMentions = useCallback(
    async (query: string): Promise<TMentionSection[]> => {
      try {
        const res = await searchEntity({
          count: 5,
          query_type: ["user_mention"],
          query,
        });
        const suggestionSections: TMentionSection[] = [];
        if (!res) {
          throw new Error("No response found");
        }
        Object.keys(res).map((key) => {
          const responseKey = key as TSearchEntities;
          const response = res[responseKey];
          if (responseKey === "user_mention" && response && response.length > 0) {
            const items: TMentionSuggestion[] = (response as TUserSearchResponse[]).map((user) => ({
              icon: (
                <Avatar
                  className="flex-shrink-0"
                  src={getFileURL(user.member__avatar_url)}
                  name={user.member__display_name}
                />
              ),
              id: user.member__id,
              entity_identifier: user.member__id,
              entity_name: "user_mention",
              title: user.member__display_name,
            }));
            suggestionSections.push({
              key: "users",
              title: "Users",
              items,
            });
          }
        });
        // Last, so that Enter right after @ never picks it by accident.
        if (offersAgent.current && "agent".startsWith(query.toLowerCase())) {
          suggestionSections.push({
            key: "agent",
            title: "AI agent",
            items: [
              {
                icon: <AgentIcon className="size-4 flex-shrink-0" />,
                id: AGENT_ACTOR,
                entity_identifier: AGENT_ACTOR,
                entity_name: "user_mention",
                title: "Agent",
              },
            ],
          });
        }
        return suggestionSections;
      } catch (error) {
        console.error("Error in fetching mentions:", error);
        throw error;
      }
    },
    [searchEntity]
  );

  return {
    fetchMentions,
  };
};
