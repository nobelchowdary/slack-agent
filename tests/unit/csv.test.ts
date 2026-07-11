import { describe, expect, it } from "vitest";
import { toCsv } from "../../src/utils/csv.js";

describe("toCsv", () => {
  it("returns an empty string for no rows", () => {
    expect(toCsv([])).toBe("");
  });

  it("renders headers from the first row and joins array values", () => {
    const csv = toCsv([
      { summary: "Use Postgres", tags: ["db", "backend"] },
      { summary: "Ship v2", tags: [] },
    ]);
    const lines = csv.split("\n");
    expect(lines[0]).toBe("summary,tags");
    expect(lines[1]).toBe("Use Postgres,db; backend");
    expect(lines[2]).toBe("Ship v2,");
  });

  it("quotes and escapes values containing commas or quotes", () => {
    const csv = toCsv([{ summary: 'We said "go with X", not Y' }]);
    expect(csv.split("\n")[1]).toBe('"We said ""go with X"", not Y"');
  });
});
