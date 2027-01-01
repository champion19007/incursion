// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { ArrangeBox, ArrangeDialog, type TArea } from "@/components/common/arrange-box";
import { SettingsSection } from "@/components/settings/section";
import { REPORT_CHARTS, saveReportCharts, useReportCharts, type TReportChart } from "./report-charts";

const PAGE: TArea[] = [{ label: "On the page, two to a row", className: "md:col-span-3", row: true }];

/** The Reports charts as the arrange box wants them. */
const useArrangeCharts = () => ({
  parts: REPORT_CHARTS,
  areas: PAGE,
  value: [useReportCharts()],
  onChange: (next: TReportChart[][]) => saveReportCharts(next[0]!),
});

/** Reports' Customize button. */
export function CustomizeCharts() {
  const [isOpen, setIsOpen] = useState(false);
  const charts = useArrangeCharts();
  return (
    <>
      <Button variant="secondary" size="xl" prependIcon={<SlidersHorizontal />} onClick={() => setIsOpen(true)}>
        Customize
      </Button>
      <ArrangeDialog
        title="Customize Reports"
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onReset={() => saveReportCharts(null)}
        {...charts}
      />
    </>
  );
}

/** Settings › Preferences: which charts the Reports page shows. */
export function ReportChartsSetting() {
  return (
    <SettingsSection
      title="Reports charts"
      description="Which charts the Reports page shows, and in what order. Saved in this browser."
    >
      <div className="p-4">
        <ArrangeBox {...useArrangeCharts()} />
      </div>
    </SettingsSection>
  );
}
