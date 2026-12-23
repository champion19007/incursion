// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";

// React Router keeps an entry's state under "usr".
const onPanelEntry = () => Boolean(window.history.state?.usr?.phonePanel);

/**
 * Makes the phone's back button (or back swipe) close a full-screen panel instead of leaving the page
 * under it: adds a history entry while the panel is open. The arguments are read once, when it opens.
 */
export const usePhoneBackCloses = (enabled: boolean, close: () => void) => {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!enabled) return;
    navigate(location, { state: { phonePanel: true } });
    // The browser's own event: the router's location can reach a busy page seconds late, or not at all.
    const onBack = () => !onPanelEntry() && close();
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      // Closed from inside the page: take the extra entry away again.
      if (onPanelEntry()) navigate(-1);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies -- once per opening
  }, []);
};
