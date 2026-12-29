/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";

/** The time now, updated every second. */
export const useCurrentTime = () => {
  const [currentTime, setCurrentTime] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setCurrentTime(new Date());
    const intervalId = setInterval(refresh, 1000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return {
    currentTime,
  };
};
