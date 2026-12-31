// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { cn } from "@incursion/utils";

type Props<K extends string | number> = {
  name: string;
  legend: string;
  options: readonly { key: K; title: string; about: string }[];
  value: K;
  onChange: (key: K) => void;
  disabled?: boolean;
};

/** One answer from a few, each with a line saying what it means: joined rows, the chosen one tinted. */
export function ChoiceList<K extends string | number>({ name, legend, options, value, onChange, disabled }: Props<K>) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-14 font-semibold text-primary">{legend}</legend>
      <div className="mt-2 divide-y divide-subtle overflow-hidden rounded-lg border border-subtle-1">
        {options.map(({ key, title, about }) => (
          <label
            key={key}
            className={cn(
              "grid cursor-pointer grid-cols-[auto_1fr] items-start gap-x-3 px-3.5 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent-strong",
              value === key ? "bg-layer-1" : "hover:bg-layer-transparent-hover"
            )}
          >
            <input
              type="radio"
              name={name}
              checked={value === key}
              onChange={() => onChange(key)}
              className="mt-1 accent-(--bg-accent-primary) outline-none"
            />
            <span className="text-14 font-medium text-primary">{title}</span>
            <span className="col-start-2 text-13 leading-5 text-secondary">{about}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
