/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import Link from "next/link";
// ui
import { getButtonStyling } from "@incursion/propel/button";
import { StatusPage } from "@/components/common/status-page";
// types
import type { Route } from "./+types/not-found";

export const meta: Route.MetaFunction = () => [
  { title: "Page not found - Incursion" },
  { name: "robots", content: "noindex, nofollow" },
];

function PageNotFound() {
  return (
    <main className="h-screen w-full">
      <StatusPage
        scene="missing"
        title="Page not found"
        description="The link may be wrong, or the page was moved or deleted."
      >
        <Link href="/" className={getButtonStyling("primary", "lg")}>
          Go to home
        </Link>
      </StatusPage>
    </main>
  );
}

export default PageNotFound;
