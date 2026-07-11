import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// Regression test for the fresh-DB bug: decisions table was created without
// thread_ts/full_context, but every INSERT wrote to those columns. Fails
// loudly if schema.sql and the insertDecision() column list ever drift apart
// again.

const schemaSql = readFileSync(path.join(__dirname, "../../src/db/schema.sql"), "utf8");
const queriesTs = readFileSync(path.join(__dirname, "../../src/db/queries.ts"), "utf8");

function columnsInCreateTable(sql: string, table: string): Set<string> {
  const match = sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\(([\\s\\S]*?)\\);`));
  if (!match) throw new Error(`table ${table} not found in schema.sql`);
  const body = match[1];
  const columns = new Set<string>();
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("--")) continue;
    const colMatch = trimmed.match(/^([a-z_]+)\s+\S/);
    if (colMatch) columns.add(colMatch[1]);
  }
  return columns;
}

function insertedColumns(ts: string): string[] {
  const match = ts.match(/INSERT INTO decisions\s*\n\s*\(([\s\S]*?)\)/);
  if (!match) throw new Error("insertDecision INSERT statement not found");
  return match[1]
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
}

describe("decisions schema/insert consistency", () => {
  it("every column written by insertDecision exists in the decisions table", () => {
    const tableColumns = columnsInCreateTable(schemaSql, "decisions");
    const columns = insertedColumns(queriesTs);
    expect(columns.length).toBeGreaterThan(0);
    for (const col of columns) {
      expect(tableColumns.has(col)).toBe(true);
    }
  });

  it("thread_ts and full_context are present in both schema and insert (the original bug)", () => {
    const tableColumns = columnsInCreateTable(schemaSql, "decisions");
    const columns = insertedColumns(queriesTs);
    expect(tableColumns.has("thread_ts")).toBe(true);
    expect(tableColumns.has("full_context")).toBe(true);
    expect(columns).toContain("thread_ts");
    expect(columns).toContain("full_context");
  });

  it("decision_links table exists for external ticket linking", () => {
    expect(schemaSql).toMatch(/CREATE TABLE IF NOT EXISTS decision_links/);
  });
});
