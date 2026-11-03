/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */
import { Dialog } from "@headlessui/react";
import { Button } from "@plane/propel/button";
import { ModalCore } from "@plane/ui";

export type PaidPlanUpgradeModalProps = { isOpen: boolean; handleClose: () => void };

export function PaidPlanUpgradeModal({ isOpen, handleClose }: PaidPlanUpgradeModalProps) {
  return (
    <ModalCore isOpen={isOpen} handleClose={handleClose}>
      <div className="space-y-4 p-6 text-primary">
        <Dialog.Title className="text-xl font-semibold">Qwertyqas plans</Dialog.Title>
        <p className="text-sm text-secondary">
          You are using Qwertyqas Community. Paid plans are not available in this preview.
        </p>
        <Button variant="primary" onClick={handleClose}>
          Continue with Community
        </Button>
      </div>
    </ModalCore>
  );
}
