// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useParams } from "next/navigation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { ReviewsPage } from "@/components/reviews/reviews-page";

export default function WorkspaceReviewsPage() {
  const { workspaceSlug, reviewId } = useParams();
  return (
    <>
      <WorkspacePageHead title="Reviews" />
      <ReviewsPage workspaceSlug={workspaceSlug?.toString() ?? ""} reviewId={reviewId?.toString()} />
    </>
  );
}
