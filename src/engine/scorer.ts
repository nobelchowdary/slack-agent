import { embed } from "./embeddings.js";
import { searchDecisionsByEmbedding, searchDecisionsByKeyword, type Decision } from "../db/queries.js";

export interface ScoredDecision extends Decision {
  score: number;
}

/**
 * Relevance scoring for proactive surfacing and /decide recall. Prefers
 * pgvector cosine similarity when embeddings are configured and populated;
 * falls back to Postgres trigram/ILIKE similarity otherwise so the feature
 * still works without an embeddings provider — just less precisely.
 */
export async function scoreRelevantDecisions(
  teamId: string,
  queryText: string,
  limit = 5,
): Promise<ScoredDecision[]> {
  const vector = await embed(queryText);
  if (vector) {
    const semantic = await searchDecisionsByEmbedding(teamId, vector, limit);
    if (semantic.length > 0) return semantic;
  }

  const keyword = await searchDecisionsByKeyword(teamId, queryText, limit);
  return keyword.map((d) => ({ ...d, score: (d as any).score ?? 0.3 }));
}
