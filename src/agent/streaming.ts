import type { WebClient } from "@slack/web-api";

/**
 * Best-effort text streaming for agent thread replies: posts an initial
 * placeholder then edits it in growing chunks. Slack's assistant streaming
 * API (native token-level streaming) can replace the setInterval/chat.update
 * loop here once available on this app's Bolt version without changing callers.
 */
export async function streamReply(
  client: WebClient,
  channel: string,
  threadTs: string,
  fullText: string,
  chunkSize = 40,
  intervalMs = 250,
): Promise<void> {
  const posted = await client.chat.postMessage({ channel, thread_ts: threadTs, text: fullText.slice(0, chunkSize) || "…" });
  let cursor = chunkSize;
  while (cursor < fullText.length) {
    await new Promise((r) => setTimeout(r, intervalMs));
    cursor += chunkSize;
    await client.chat.update({
      channel,
      ts: posted.ts as string,
      text: fullText.slice(0, cursor),
    });
  }
}
