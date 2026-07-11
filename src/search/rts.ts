import type { WebClient } from "@slack/web-api";
import { withFallback, withRetry } from "../utils/retry.js";

export interface RtsMatch {
  channelId: string;
  messageTs: string;
  threadTs?: string;
  text: string;
  score?: number;
  permalink?: string;
}

export interface RtsSearchParams {
  client: WebClient;
  query: string;
  actionToken: string;
  channelTypes?: ("public_channel" | "private_channel" | "im" | "mpim")[];
  contextChannelId?: string;
  includeContextMessages?: boolean;
  cursor?: string;
}

/**
 * Wraps Slack's Real-Time Search API (`assistant.search.context`). Requires
 * the `action_token` handed to the app on the triggering event/app_mention —
 * RTS calls are only valid when scoped to that token. Combines keyword +
 * semantic query per plan guidance; falls back to [] (caller then falls
 * back further to the local Postgres index) if RTS errors or times out.
 */
export async function searchContext(params: RtsSearchParams): Promise<RtsMatch[]> {
  return withFallback(
    async () => {
      const response = await withRetry(
        () =>
          params.client.apiCall("assistant.search.context", {
            query: params.query,
            action_token: params.actionToken,
            context_channel_id: params.contextChannelId,
            channel_types: (params.channelTypes ?? ["public_channel", "private_channel", "im", "mpim"]).join(","),
            include_context_messages: params.includeContextMessages ?? true,
            cursor: params.cursor,
          }),
        { label: "rts.search", attempts: 3 },
      );

      const results = (response as any).results ?? [];
      return results.map((r: any) => ({
        channelId: r.channel_id ?? r.channel?.id,
        messageTs: r.message_ts ?? r.ts,
        threadTs: r.thread_ts,
        text: r.text ?? r.message?.text ?? "",
        score: r.score,
        permalink: r.permalink,
      })) as RtsMatch[];
    },
    (err) => {
      console.warn("[rts] assistant.search.context failed, caller should fall back to local search:", (err as Error)?.message);
      return [];
    },
    8_000,
  );
}
