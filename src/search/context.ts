import type { WebClient } from "@slack/web-api";
import { withRetry } from "../utils/retry.js";

/** Pulls the full thread around a detected decision, for full_context storage. */
export async function pullThreadContext(
  client: WebClient,
  channelId: string,
  threadTs: string,
): Promise<{ user: string; text: string; ts: string }[]> {
  const result = await withRetry(
    () => client.conversations.replies({ channel: channelId, ts: threadTs, limit: 50 }),
    { label: "conversations.replies" },
  );
  return (result.messages ?? []).map((m) => ({
    user: m.user ?? m.bot_id ?? "unknown",
    text: m.text ?? "",
    ts: m.ts ?? "",
  }));
}

/** Grabs the last N messages in a channel for ambient (non-thread) detection context. */
export async function pullRecentChannelMessages(
  client: WebClient,
  channelId: string,
  limit = 10,
): Promise<{ user: string; text: string; ts: string }[]> {
  const result = await withRetry(
    () => client.conversations.history({ channel: channelId, limit }),
    { label: "conversations.history" },
  );
  return (result.messages ?? [])
    .reverse()
    .map((m) => ({ user: m.user ?? m.bot_id ?? "unknown", text: m.text ?? "", ts: m.ts ?? "" }));
}
