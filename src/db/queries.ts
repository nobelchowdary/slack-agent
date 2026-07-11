import { query } from "./client.js";

export interface Decision {
  id: string;
  team_id: string;
  channel_id: string;
  thread_ts: string | null;
  message_ts: string | null;
  summary: string;
  full_context: string | null;
  reason: string | null;
  participants: string[];
  decided_by: string | null;
  category: string;
  tags: string[];
  confidence: number | null;
  status: "confirmed" | "dismissed" | "edited";
  created_at: string;
  updated_at: string;
}

export interface NewDecisionInput {
  teamId: string;
  channelId: string;
  threadTs?: string | null;
  messageTs?: string | null;
  summary: string;
  fullContext?: string | null;
  reason?: string | null;
  participants?: string[];
  decidedBy?: string | null;
  category?: string;
  tags?: string[];
  confidence?: number | null;
  status?: Decision["status"];
  embedding?: number[] | null;
}

/**
 * Inserts a decision. Every column written here must exist in schema.sql —
 * this is the exact set that a fresh DB previously rejected because
 * thread_ts/full_context were missing from CREATE TABLE.
 */
export async function insertDecision(input: NewDecisionInput): Promise<Decision> {
  const result = await query<Decision>(
    `INSERT INTO decisions
       (team_id, channel_id, thread_ts, message_ts, summary, full_context, reason,
        participants, decided_by, category, tags, confidence, status, embedding)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING id, team_id, channel_id, thread_ts, message_ts, summary, full_context,
               reason, participants, decided_by, category, tags, confidence, status,
               created_at, updated_at`,
    [
      input.teamId,
      input.channelId,
      input.threadTs ?? null,
      input.messageTs ?? null,
      input.summary,
      input.fullContext ?? null,
      input.reason ?? null,
      input.participants ?? [],
      input.decidedBy ?? null,
      input.category ?? "Uncategorized",
      input.tags ?? [],
      input.confidence ?? null,
      input.status ?? "confirmed",
      input.embedding ? `[${input.embedding.join(",")}]` : null,
    ],
  );
  return result.rows[0];
}

export async function updateDecision(
  id: string,
  patch: Partial<Pick<Decision, "summary" | "full_context" | "reason" | "category" | "tags" | "status">>,
): Promise<Decision> {
  const fields = Object.keys(patch);
  if (fields.length === 0) throw new Error("updateDecision: empty patch");
  const setClause = fields.map((f, i) => `${f} = $${i + 2}`).join(", ");
  const result = await query<Decision>(
    `UPDATE decisions SET ${setClause}, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, ...fields.map((f) => (patch as any)[f])],
  );
  return result.rows[0];
}

export async function getDecision(id: string): Promise<Decision | null> {
  const result = await query<Decision>(`SELECT * FROM decisions WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

export interface RecentDecisionsFilter {
  teamId: string;
  channelId?: string;
  participant?: string;
  category?: string;
  tag?: string;
  since?: Date;
  until?: Date;
  limit?: number;
}

export async function getRecentDecisions(filter: RecentDecisionsFilter): Promise<Decision[]> {
  const clauses = ["team_id = $1", "status != 'dismissed'"];
  const params: unknown[] = [filter.teamId];

  if (filter.channelId) {
    params.push(filter.channelId);
    clauses.push(`channel_id = $${params.length}`);
  }
  if (filter.participant) {
    params.push(filter.participant);
    clauses.push(`$${params.length} = ANY(participants)`);
  }
  if (filter.category) {
    params.push(filter.category);
    clauses.push(`category = $${params.length}`);
  }
  if (filter.tag) {
    params.push(filter.tag);
    clauses.push(`$${params.length} = ANY(tags)`);
  }
  if (filter.since) {
    params.push(filter.since);
    clauses.push(`created_at >= $${params.length}`);
  }
  if (filter.until) {
    params.push(filter.until);
    clauses.push(`created_at <= $${params.length}`);
  }

  params.push(filter.limit ?? 20);
  const result = await query<Decision>(
    `SELECT * FROM decisions WHERE ${clauses.join(" AND ")}
     ORDER BY created_at DESC LIMIT $${params.length}`,
    params,
  );
  return result.rows;
}

/** Keyword fallback search (used when embeddings are unavailable or empty). */
export async function searchDecisionsByKeyword(teamId: string, term: string, limit = 10): Promise<Decision[]> {
  const result = await query<Decision>(
    `SELECT *, similarity(summary, $2) AS score FROM decisions
     WHERE team_id = $1 AND status != 'dismissed'
       AND (summary ILIKE '%' || $2 || '%' OR full_context ILIKE '%' || $2 || '%' OR similarity(summary, $2) > 0.15)
     ORDER BY score DESC NULLS LAST, created_at DESC
     LIMIT $3`,
    [teamId, term, limit],
  );
  return result.rows;
}

/** Semantic search via pgvector cosine distance. Returns [] if no rows have embeddings. */
export async function searchDecisionsByEmbedding(
  teamId: string,
  embedding: number[],
  limit = 10,
): Promise<(Decision & { score: number })[]> {
  const vectorLiteral = `[${embedding.join(",")}]`;
  const result = await query<Decision & { score: number }>(
    `SELECT *, 1 - (embedding <=> $2::vector) AS score FROM decisions
     WHERE team_id = $1 AND status != 'dismissed' AND embedding IS NOT NULL
     ORDER BY embedding <=> $2::vector ASC
     LIMIT $3`,
    [teamId, vectorLiteral, limit],
  );
  return result.rows;
}

export async function getDecisionStats(teamId: string) {
  const [byCategory, byParticipant, total] = await Promise.all([
    query<{ category: string; count: string }>(
      `SELECT category, COUNT(*) AS count FROM decisions WHERE team_id = $1 GROUP BY category ORDER BY count DESC`,
      [teamId],
    ),
    query<{ participant: string; count: string }>(
      `SELECT unnest(participants) AS participant, COUNT(*) AS count FROM decisions
       WHERE team_id = $1 GROUP BY participant ORDER BY count DESC LIMIT 10`,
      [teamId],
    ),
    query<{ count: string }>(`SELECT COUNT(*) AS count FROM decisions WHERE team_id = $1`, [teamId]),
  ]);
  return {
    total: Number(total.rows[0]?.count ?? 0),
    byCategory: byCategory.rows.map((r) => ({ category: r.category, count: Number(r.count) })),
    topDecisionMakers: byParticipant.rows.map((r) => ({ participant: r.participant, count: Number(r.count) })),
  };
}

export async function insertDecisionLink(input: {
  decisionId: string;
  externalTool: string;
  externalId: string;
  url?: string | null;
  status?: string | null;
}) {
  const result = await query(
    `INSERT INTO decision_links (decision_id, external_tool, external_id, url, status)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [input.decisionId, input.externalTool, input.externalId, input.url ?? null, input.status ?? null],
  );
  return result.rows[0];
}

export async function getDecisionLinks(decisionId: string) {
  const result = await query(`SELECT * FROM decision_links WHERE decision_id = $1 ORDER BY created_at`, [
    decisionId,
  ]);
  return result.rows;
}

export async function upsertUserSettings(userId: string, teamId: string, patch: Record<string, unknown>) {
  const columns = Object.keys(patch);
  const result = await query(
    `INSERT INTO user_settings (user_id, team_id, ${columns.join(", ")})
     VALUES ($1, $2, ${columns.map((_, i) => `$${i + 3}`).join(", ")})
     ON CONFLICT (user_id) DO UPDATE SET
       ${columns.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}, updated_at = now()
     RETURNING *`,
    [userId, teamId, ...columns.map((c) => patch[c])],
  );
  return result.rows[0];
}

export async function getUserSettings(userId: string) {
  const result = await query(`SELECT * FROM user_settings WHERE user_id = $1`, [userId]);
  return result.rows[0] ?? null;
}

export async function getWatchersForChannel(teamId: string, channelId: string) {
  const result = await query(
    `SELECT * FROM user_settings WHERE team_id = $1 AND digest_frequency != 'off'
       AND (watched_channels = '{}' OR $2 = ANY(watched_channels))
       AND NOT ($2 = ANY(muted_channels))`,
    [teamId, channelId],
  );
  return result.rows;
}

export async function getDigestEligibleUsers(frequency?: "daily" | "weekly") {
  const result = await query<{ user_id: string; team_id: string; timezone: string; digest_hour_local: number; digest_frequency: string; watched_channels: string[]; muted_channels: string[] }>(
    `SELECT * FROM user_settings WHERE digest_frequency != 'off' ${frequency ? "AND digest_frequency = $1" : ""}`,
    frequency ? [frequency] : [],
  );
  return result.rows;
}

export async function getLastDigestSentAt(userId: string): Promise<Date | null> {
  const result = await query<{ sent_at: string }>(
    `SELECT sent_at FROM digest_log WHERE user_id = $1 ORDER BY sent_at DESC LIMIT 1`,
    [userId],
  );
  return result.rows[0] ? new Date(result.rows[0].sent_at) : null;
}

export async function logDigestSent(userId: string, decisionIds: string[]) {
  await query(`INSERT INTO digest_log (user_id, decision_ids) VALUES ($1, $2)`, [userId, decisionIds]);
}

export async function canSendProactive(channelId: string, throttleMs: number): Promise<boolean> {
  const result = await query<{ last_sent_at: string }>(
    `SELECT last_sent_at FROM proactive_throttle WHERE channel_id = $1`,
    [channelId],
  );
  const last = result.rows[0]?.last_sent_at;
  if (!last) return true;
  return Date.now() - new Date(last).getTime() > throttleMs;
}

export async function markProactiveSent(channelId: string) {
  await query(
    `INSERT INTO proactive_throttle (channel_id, last_sent_at) VALUES ($1, now())
     ON CONFLICT (channel_id) DO UPDATE SET last_sent_at = now()`,
    [channelId],
  );
}
