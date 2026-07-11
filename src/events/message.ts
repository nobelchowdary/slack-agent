import type { App } from "@slack/bolt";
import { config } from "../utils/config.js";
import { ThreadDebouncer } from "../utils/debounce.js";
import { detectDecision } from "../engine/detector.js";
import { pullThreadContext, pullRecentChannelMessages } from "../search/context.js";
import { maybeSurfaceRelatedDecision } from "../search/proactive.js";
import { buildDecisionDetectedBlocks } from "../ui/blocks.js";

const debouncer = new ThreadDebouncer(config.detectionDebounceMs);

// In-memory pending candidate store (channel:ts -> detection). A real deployment
// would put this behind Redis/Postgres for multi-instance deploys; kept simple here.
export const pendingCandidates = new Map<string, {
  teamId: string;
  channelId: string;
  threadTs: string | null;
  summary: string;
  reason: string | null;
  participants: string[];
  category: string;
  fullContext: string;
}>();

export function registerMessageHandler(app: App) {
  app.message(async ({ message, client, context }) => {
    if (message.subtype || !("text" in message) || !message.text) return;
    // DMs go to the assistant thread handler instead (agent surface), not decision detection.
    if ((message as any).channel_type === "im") return;
    const channelId = (message as any).channel;
    const threadTs = (message as any).thread_ts ?? null;
    const teamId = context.teamId ?? "unknown";
    const debounceKey = threadTs ?? `${channelId}:${(message as any).ts}`;

    // Debounce: wait for the thread to settle so a burst of messages triggers one LLM call, not N.
    debouncer.schedule(debounceKey, async () => {
      try {
        const messages = threadTs
          ? await pullThreadContext(client, channelId, threadTs)
          : await pullRecentChannelMessages(client, channelId, 6);

        const detection = await detectDecision({ messages });

        if (detection.isDecision && detection.confidence >= 0.55) {
          const candidateId = `${channelId}:${(message as any).ts}`;
          pendingCandidates.set(candidateId, {
            teamId,
            channelId,
            threadTs,
            summary: detection.summary,
            reason: detection.reason,
            participants: detection.participants,
            category: detection.category,
            fullContext: messages.map((m) => `${m.user}: ${m.text}`).join("\n"),
          });

          await client.chat.postMessage({
            channel: channelId,
            thread_ts: threadTs ?? undefined,
            blocks: buildDecisionDetectedBlocks(candidateId, detection.summary, channelId, detection.participants),
            text: `Decision detected: ${detection.summary}`,
          });
        } else {
          // No new decision — check whether this message touches a topic with prior decisions.
          await maybeSurfaceRelatedDecision({
            client,
            teamId,
            channelId,
            text: (message as any).text,
            actionToken: (message as any).action_token,
          });
        }
      } catch (err) {
        console.error("[message] detection pipeline failed", err);
      }
    });
  });
}
