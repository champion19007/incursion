import { describe, expect, it } from "vitest";
import { readableValue } from "./readable-value";

describe("readableValue", () => {
  it("keeps plain text and empty values", () => {
    expect(readableValue("frontend")).toBe("frontend");
    expect(readableValue("")).toBe("");
    expect(readableValue(null)).toBe("");
  });

  it("shows objects as key and value pairs", () => {
    expect(readableValue('{"dev":"5","ux":"3"}')).toBe("dev 5, ux 3");
    expect(readableValue("{}")).toBe("");
  });

  it("drops ids nobody can read", () => {
    expect(readableValue('["c2f2499a-3fbf-430c-8436-74f29f0134fc"]')).toBe("");
    expect(readableValue("c2f2499a-3fbf-430c-8436-74f29f0134fc")).toBe("");
    expect(readableValue('["S","c2f2499a-3fbf-430c-8436-74f29f0134fc","M"]')).toBe("S, M");
  });

  it("keeps numbers and booleans", () => {
    expect(readableValue("8")).toBe("8");
    expect(readableValue("true")).toBe("true");
  });

  it("uses the project's own names, and leaves out what is empty", () => {
    expect(readableValue('{"dev":"8","ux":null}', { dev: "Development" })).toBe("Development 8");
    expect(readableValue("backend", { backend: "Backend" })).toBe("Backend");
  });
});
