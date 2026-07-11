import { describe, expect, it } from "vitest";
import { normalizeCategory, normalizeTags, PRESET_CATEGORIES } from "../../src/engine/categorizer.js";

describe("normalizeCategory", () => {
  it("matches a preset category case-insensitively", () => {
    expect(normalizeCategory("architecture")).toBe("Architecture");
    expect(normalizeCategory("BUDGET")).toBe("Budget");
  });

  it("falls back to Uncategorized when empty", () => {
    expect(normalizeCategory(undefined)).toBe("Uncategorized");
    expect(normalizeCategory(null)).toBe("Uncategorized");
    expect(normalizeCategory("")).toBe("Uncategorized");
  });

  it("preserves free-form categories outside the preset list", () => {
    expect(normalizeCategory("Hiring Plan")).toBe("Hiring Plan");
  });

  it("exposes exactly the five preset categories from the plan", () => {
    expect(PRESET_CATEGORIES).toEqual(["Architecture", "Product", "Process", "People", "Budget"]);
  });
});

describe("normalizeTags", () => {
  it("splits comma-separated free-form tags, lowercases, and dedupes", () => {
    expect(normalizeTags("Q3-Planning, q3-planning, Backend ")).toEqual(["q3-planning", "backend"]);
  });

  it("accepts an array input directly", () => {
    expect(normalizeTags(["Foo Bar", "baz"])).toEqual(["foo-bar", "baz"]);
  });

  it("returns [] for empty input", () => {
    expect(normalizeTags(undefined)).toEqual([]);
    expect(normalizeTags("")).toEqual([]);
  });
});
