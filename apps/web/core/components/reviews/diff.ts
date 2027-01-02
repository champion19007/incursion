// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A file's patch, as GitHub sends it, as rows with their line numbers.

export type TDiffRow = {
  kind: "same" | "added" | "removed" | "gap";
  before?: number;
  after?: number;
  text: string;
};

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export const parsePatch = (patch: string): TDiffRow[] => {
  const rows: TDiffRow[] = [];
  let before = 1;
  let after = 1;
  for (const line of patch.split("\n")) {
    const hunk = HUNK.exec(line);
    if (hunk) {
      const skipped = Number(hunk[2]) - after;
      if (skipped > 0)
        rows.push({ kind: "gap", text: `${skipped.toLocaleString()} unchanged ${skipped === 1 ? "line" : "lines"}` });
      before = Number(hunk[1]);
      after = Number(hunk[2]);
    } else if (line.startsWith("+")) rows.push({ kind: "added", after: after++, text: line.slice(1) });
    else if (line.startsWith("-")) rows.push({ kind: "removed", before: before++, text: line.slice(1) });
    // "\ No newline at end of file" is about the file, not a line of it.
    else if (!line.startsWith("\\")) rows.push({ kind: "same", before: before++, after: after++, text: line.slice(1) });
  }
  return rows;
};
