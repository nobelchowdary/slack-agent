import type { WebClient } from "@slack/web-api";
import { config } from "../utils/config.js";
import { canSendProactive, markProactiveSent, getDecisionLinks } from "../db/queries.js";
import { scoreRelevantDecisions } from "../engine/scorer.js";
import { searchContext } from "./rts.js";
import { buildRelatedDecisionBlocks } from "../ui/blocks.js";

export interface ProactiveCheckInput {
  client: WebClient;
  teamId: string;
  channelId: string;
  text: string;
  actionToken?: string;
}

/**
 * When a topic with prior decisions comes up, surface the most relevant one —
 * throttled to 1 message per channel per 30 minutes, and only above the
 * relevance threshold, so the bot doesn't spam channels.
 */
export async function maybeSurfaceRelatedDecision(input: ProactiveCheckInput): Promise<boolean> {
  const allowed = await canSendProactive(input.channelId, config.proactiveThrottleMs);
  if (!allowed) return false;

  // RTS first (semantic, respects Slack's own ACLs); local pgvector/trigram scorer as fallback/supplement.
  if (input.actionToken) {
    await searchContext({
      client: input.client,
      query: input.text,
      actionToken: input.actionToken,
      contextChannelId: input.channelId,
    });
  }

  const candidates = await scoreRelevantDecisions(input.teamId, input.text, 3);
  const best = candidates.find((c) => c.score >= config.proactiveRelevanceThreshold);
  if (!best) return false;

  const links = await getDecisionLinks(best.id);
  await input.client.chat.postMessage({
    channel: input.channelId,
    blocks: buildRelatedDecisionBlocks(best, links as any),
    text: `Related decision found: ${best.summary}`,
  });

  await markProactiveSent(input.channelId);
  return true;
}
