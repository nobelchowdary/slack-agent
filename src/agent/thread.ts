import type { WebClient } from "@slack/web-api";
import { getDecisionStats, getRecentDecisions } from "../db/queries.js";
import { scoreRelevantDecisions } from "../engine/scorer.js";
import { streamReply } from "./streaming.js";

function isTopDecisionMakersQuery(text: string): boolean {
  return /who (made|decided)|most decisions|top decision/i.test(text);
}

function isConflictingDecisionsQuery(text: string): boolean {
  return /conflicting|contradict|disagree/i.test(text);
}

function isRecentInChannelQuery(text: string): { channel: string } | null {
  const match = text.match(/recent decisions? in #?([\w-]+)/i);
  return match ? { channel: match[1] } : null;
}

/**
 * Answers a question posted in the DecisionIQ agent thread (assistant_thread_started
 * surface), covering the suggested prompts from the plan: recall, per-channel
 * recent decisions, top decision-makers, and a naive conflicting-decisions scan.
 */
export async function answerAssistantThreadMessage(
  client: WebClient,
  teamId: string,
  channel: string,
  threadTs: string,
  text: string,
): Promise<void> {
  if (isTopDecisionMakersQuery(text)) {
    const stats = await getDecisionStats(teamId);
    const lines = stats.topDecisionMakers.map((p, i) => `${i + 1}. <@${p.participant}> — ${p.count} decisions`);
    await streamReply(client, channel, threadTs, lines.length ? lines.join("\n") : "No decisions logged yet.");
    return;
  }

  if (isConflictingDecisionsQuery(text)) {
    const recent = await getRecentDecisions({ teamId, limit: 50 });
    const conflicts: string[] = [];
    for (let i = 0; i < recent.length; i++) {
      for (let j = i + 1; j < recent.length; j++) {
        const a = recent[i];
        const b = recent[j];
        if (a.category === b.category && a.channel_id === b.channel_id) {
          const overlap = sharedWords(a.summary, b.summary);
          if (overlap >= 3) {
            conflicts.push(`• "${a.summary}" (${new Date(a.created_at).toLocaleDateString()}) vs "${b.summary}" (${new Date(b.created_at).toLocaleDateString()})`);
          }
        }
      }
    }
    await streamReply(
      client,
      channel,
      threadTs,
      conflicts.length
        ? `Possible conflicting decisions (same category/channel, overlapping wording):\n${conflicts.slice(0, 5).join("\n")}`
        : "No obviously conflicting decisions found.",
    );
    return;
  }

  const channelQuery = isRecentInChannelQuery(text);
  if (channelQuery) {
    const channelId = await resolveChannelId(client, channelQuery.channel);
    const recent = await getRecentDecisions({ teamId, channelId: channelId ?? undefined, limit: 10 });
    const lines = recent.map((d) => `• ${d.summary} (${new Date(d.created_at).toLocaleDateString()})`);
    await streamReply(client, channel, threadTs, lines.length ? lines.join("\n") : "No decisions found in that channel.");
    return;
  }

  const topic = text.replace(/^what did we decide about\s*/i, "").trim() || text;
  const results = await scoreRelevantDecisions(teamId, topic, 5);
  const lines = results.map((d) => `• ${d.summary} — <#${d.channel_id}>`);
  await streamReply(client, channel, threadTs, lines.length ? lines.join("\n") : `I couldn't find a decision about "${topic}".`);
}

function sharedWords(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  const setB = new Set(b.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  return [...setA].filter((w) => setB.has(w)).length;
}

async function resolveChannelId(client: WebClient, nameOrId: string): Promise<string | null> {
  if (nameOrId.startsWith("C")) return nameOrId;
  const list = await client.conversations.list({ limit: 1000 });
  const found = list.channels?.find((c) => c.name === nameOrId);
  return found?.id ?? null;
}
