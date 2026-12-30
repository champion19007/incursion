// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { planningError } from "./styles";

/** Runs a save and holds what the form shows meanwhile. */
export function useSave(onSaved: () => unknown) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (work: () => Promise<unknown>) => {
    setSaving(true);
    setError(null);
    try {
      await work();
      await onSaved();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, save };
}
