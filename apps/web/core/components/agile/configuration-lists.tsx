// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import type { AgileField, AgileOption } from "@/services/agile.service";
import { agileField, agileHint, agileInput, agileTextarea } from "./primitives";

const newId = () => `p_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;

type ListProps<T> = { saved: T[]; items: T[]; disabled: boolean; onChange: (items: T[]) => void };

/** One name per row, renamed in place. Only rows that were never saved can be taken out: work may use the others. */
function Rows<T extends AgileOption>({
  saved,
  items,
  disabled,
  onChange,
  detail,
}: ListProps<T> & { detail?: (item: T) => string }) {
  const { t } = useTranslation();
  if (items.length === 0)
    return <p className="px-4 py-4 text-13 text-secondary">{t("agile.config.none_configured")}</p>;
  return items.map((item) => (
    <div key={item.id} className="flex items-center gap-3 px-4 py-2">
      <input
        aria-label={t("agile.config.name")}
        value={item.name}
        maxLength={80}
        disabled={disabled}
        onChange={(event) =>
          onChange(items.map((other) => (other.id === item.id ? { ...other, name: event.target.value } : other)))
        }
        className="-ml-2 h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-13 text-primary hover:border-subtle focus-visible:border-accent-strong focus-visible:outline-none disabled:hover:border-transparent"
      />
      {detail && <span className="max-w-1/2 truncate text-12 text-secondary">{detail(item)}</span>}
      {!saved.some((other) => other.id === item.id) && (
        <button
          type="button"
          disabled={disabled}
          aria-label={t("agile.config.remove", { name: item.name })}
          onClick={() => onChange(items.filter((other) => other.id !== item.id))}
          className="grid size-7 cursor-pointer place-items-center rounded-md text-secondary hover:bg-layer-transparent-hover hover:text-primary"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  ));
}

export function NamedList({
  addLabel,
  placeholder,
  ...list
}: ListProps<AgileOption> & { addLabel: string; placeholder: string }) {
  const { items, disabled, onChange } = list;
  const [name, setName] = useState("");
  return (
    <>
      <Rows {...list} />
      <form
        className="flex items-center gap-2 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          onChange([...items, { id: newId(), name: name.trim() }]);
          setName("");
        }}
      >
        <input
          aria-label={addLabel}
          value={name}
          maxLength={80}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => setName(event.target.value)}
          className={agileInput}
        />
        <Button type="submit" variant="secondary" size="xl" disabled={disabled || !name.trim()}>
          {addLabel}
        </Button>
      </form>
    </>
  );
}

const TYPES = ["text", "multiline", "richtext", "number", "date", "url", "checkbox", "select"] as const;

/** The project's own fields: a name, what goes in it, and the choices of a list. */
export function PropertyList(list: ListProps<AgileField>) {
  const { items, disabled, onChange } = list;
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [type, setType] = useState<AgileField["type"]>("text");
  const [options, setOptions] = useState("");
  const choices = [
    ...new Set(
      options
        .split("\n")
        .map((option) => option.trim())
        .filter(Boolean)
    ),
  ];
  return (
    <>
      <Rows
        {...list}
        detail={(item) => [t(`agile.config.types.${item.type}`), item.options?.join(", ")].filter(Boolean).join(": ")}
      />
      <form
        className="flex flex-col gap-3 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          onChange([
            ...items,
            { id: newId(), name: name.trim(), type, ...(type === "select" ? { options: choices } : {}) },
          ]);
          setName("");
          setType("text");
          setOptions("");
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label={t("agile.config.add_property")}
            value={name}
            maxLength={80}
            disabled={disabled}
            placeholder={t("agile.config.property_example")}
            onChange={(event) => setName(event.target.value)}
            className={`${agileInput} min-w-40 flex-1`}
          />
          <select
            aria-label={t("agile.config.property_type")}
            value={type}
            disabled={disabled}
            onChange={(event) => setType(event.target.value as AgileField["type"])}
            className={`${agileInput} !w-40`}
          >
            {TYPES.map((value) => (
              <option key={value} value={value}>
                {t(`agile.config.types.${value}`)}
              </option>
            ))}
          </select>
          <Button
            type="submit"
            variant="secondary"
            size="xl"
            disabled={disabled || !name.trim() || (type === "select" && choices.length === 0)}
          >
            {t("agile.config.add_property")}
          </Button>
        </div>
        {type === "select" && (
          <label className={agileField}>
            {t("agile.config.choice_options")}
            <textarea
              rows={3}
              value={options}
              onChange={(event) => setOptions(event.target.value)}
              className={agileTextarea}
            />
            <span className={agileHint}>{t("agile.config.options_hint")}</span>
          </label>
        )}
      </form>
    </>
  );
}
