/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { API_BASE_URL } from "@incursion/constants";
import type { TOAuthConfigs, TOAuthOption } from "@incursion/types";
// assets
import giteaLogo from "@/app/assets/logos/gitea-logo.svg?url";
import GithubLightLogo from "@/app/assets/logos/github-black.png?url";
import GithubDarkLogo from "@/app/assets/logos/github-dark.svg?url";
import gitlabLogo from "@/app/assets/logos/gitlab-logo.svg?url";
import googleLogo from "@/app/assets/logos/google-logo.svg?url";
// hooks
import { isEdgeBackend } from "@/edge/config";
import { useInstance } from "@/hooks/store/use-instance";

/** The buttons for signing in with another account, such as Google, that this server has set up. */
export const useOAuthConfig = (oauthActionText = "Continue"): TOAuthConfigs => {
  //router
  const searchParams = useSearchParams();
  // query params
  const next_path = searchParams.get("next_path");
  // theme
  const { resolvedTheme } = useTheme();
  // store hooks
  const { config } = useInstance();
  // derived values
  const isOAuthEnabled =
    (config &&
      (config?.is_google_enabled ||
        config?.is_github_enabled ||
        config?.is_gitlab_enabled ||
        config?.is_gitea_enabled)) ||
    false;
  const oAuthOptions: TOAuthOption[] = [
    {
      id: "google",
      text: `${oauthActionText} with Google`,
      icon: <img src={googleLogo} height={18} width={18} alt="Google Logo" />,
      onClick: () => {
        // The edge Worker runs Google sign-in at its own address (apps/edge/src/auth/google.ts).
        const start = isEdgeBackend ? "/api/auth/google/start" : `${API_BASE_URL}/auth/google/`;
        window.location.assign(`${start}${next_path ? `?next_path=${encodeURIComponent(next_path)}` : ``}`);
      },
      enabled: config?.is_google_enabled,
    },
    {
      id: "github",
      text: `${oauthActionText} with GitHub`,
      icon: (
        <img
          src={resolvedTheme === "dark" ? GithubDarkLogo : GithubLightLogo}
          height={18}
          width={18}
          alt="GitHub Logo"
        />
      ),
      onClick: () => {
        // Like Google: the edge Worker runs GitHub sign-in itself (apps/edge/src/auth/github.ts).
        const start = isEdgeBackend ? "/api/auth/github/start" : `${API_BASE_URL}/auth/github/`;
        window.location.assign(`${start}${next_path ? `?next_path=${encodeURIComponent(next_path)}` : ``}`);
      },
      enabled: config?.is_github_enabled,
    },
    {
      id: "gitlab",
      text: `${oauthActionText} with GitLab`,
      icon: <img src={gitlabLogo} height={18} width={18} alt="GitLab Logo" />,
      onClick: () => {
        // Like GitHub: the edge Worker runs GitLab sign-in itself (apps/edge/src/auth/gitlab.ts).
        const start = isEdgeBackend ? "/api/auth/gitlab/start" : `${API_BASE_URL}/auth/gitlab/`;
        window.location.assign(`${start}${next_path ? `?next_path=${encodeURIComponent(next_path)}` : ``}`);
      },
      enabled: config?.is_gitlab_enabled,
    },
    {
      id: "gitea",
      text: `${oauthActionText} with Gitea`,
      icon: <img src={giteaLogo} height={18} width={18} alt="Gitea Logo" />,
      onClick: () => {
        window.location.assign(`${API_BASE_URL}/auth/gitea/${next_path ? `?next_path=${next_path}` : ``}`);
      },
      enabled: config?.is_gitea_enabled,
    },
  ];

  return {
    isOAuthEnabled,
    oAuthOptions,
  };
};
