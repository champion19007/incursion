/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

type Props = {
  title: string;
  value: string | number;
  note?: string;
  /** A small icon or colour mark before the title. */
  mark?: React.ReactNode;
};

/** One headline number: its name, the number, then a short note, each on its own line. */
export function StatTile({ title, value, note, mark }: Props) {
  return (
    <div className="flex h-full min-w-0 flex-col rounded-xl border border-subtle bg-layer-2 p-4">
      <span className="flex items-center gap-2 text-13 text-secondary">
        {mark}
        <span className="truncate" title={title}>
          {title}
        </span>
      </span>
      <span className="mt-2 text-24 font-semibold whitespace-nowrap text-primary tabular-nums">{value}</span>
      {note && <span className="mt-1 text-12 text-tertiary">{note}</span>}
    </div>
  );
}
