// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useParams } from "next/navigation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { CustomersPage } from "@/components/customers/customers-page";

export default function WorkspaceCustomersPage() {
  const { workspaceSlug } = useParams();
  return (
    <>
      <WorkspacePageHead title="Customers" />
      <CustomersPage workspaceSlug={workspaceSlug?.toString() ?? ""} />
    </>
  );
}
