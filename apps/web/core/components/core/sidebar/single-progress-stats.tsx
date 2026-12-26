/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";

type TSingleProgressStatsProps = {
  title: React.ReactNode;
  completed: number;
  total: number;
  onClick?: () => void;
  selected?: boolean;
};

export function SingleProgressStats({ title, completed, total, onClick, selected = false }: TSingleProgressStatsProps) {
  const Row = onClick ? "button" : "div";
  return (
    <Row
      type={onClick && "button"}
      className={`flex w-full items-center justify-between gap-4 rounded-xs p-1 text-left text-11 ${
        onClick ? "cursor-pointer hover:bg-surface-2" : ""
      } ${selected ? "bg-layer-1" : ""}`}
      onClick={onClick}
    >
      <div className="min-w-0 flex-1">{title}</div>
      <div className="shrink-0 px-2 leading-5 tabular-nums">
        {completed} of {total} done
      </div>
    </Row>
  );
}
