import pg from "pg";
import { config } from "../utils/config.js";
import { withRetry } from "../utils/retry.js";

const { Pool } = pg;

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
});

pool.on("error", (err) => {
  console.error("[db] idle client error", err);
});

/** Runs a query with retry/backoff for transient connection failures. */
export async function query<T extends pg.QueryResultRow = any>(
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  return withRetry(() => pool.query<T>(text, params as any[]), {
    label: "db.query",
    isRetryable: (err: any) =>
      ["ECONNRESET", "ETIMEDOUT", "57P03", "53300"].includes(err?.code),
  });
}
