// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Vite's "?raw" imports (a file's text), used by tests that read configuration files.
declare module "*?raw" {
  const text: string;
  export default text;
}
