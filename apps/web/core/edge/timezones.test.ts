import { describe, expect, it } from "vitest";
import { timezoneList } from "./timezones";

describe("timezoneList", () => {
  const { timezones } = timezoneList(new Date("2026-01-15T12:00:00Z"));
  const zone = (value: string) => timezones.find((entry) => entry.value === value);

  it("formats offsets like the Django answer", () => {
    expect(zone("Asia/Tokyo")).toEqual({
      utc_offset: "UTC+09:00",
      gmt_offset: "GMT+09:00",
      value: "Asia/Tokyo",
      label: "Asia/Tokyo",
    });
    expect(zone("America/St_Johns")?.utc_offset).toBe("UTC-03:30");
    expect(zone("America/New_York")?.label).toBe("America/New York");
    expect(zone("UTC")?.utc_offset).toBe("UTC+00:00");
  });

  it("sorts west to east", () => {
    const index = (value: string) => timezones.findIndex((entry) => entry.value === value);
    expect(index("America/New_York")).toBeLessThan(index("UTC"));
    expect(index("UTC")).toBeLessThan(index("Asia/Tokyo"));
  });
});
