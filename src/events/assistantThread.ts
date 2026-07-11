import type { App } from "@slack/bolt";
import { SUGGESTED_PROMPTS } from "../agent/prompts.js";
import { answerAssistantThreadMessage } from "../agent/thread.js";

/**
 * Slack AI / Agent Builder surface: greets the user in the split-view agent
 * thread and sets suggested prompts. Uses the raw event API rather than the
 * Assistant class helper so it works across Bolt versions.
 */
export function registerAssistantThreadHandlers(app: App) {
  app.event("assistant_thread_started", async ({ event, client, context }) => {
    const thread = (event as any).assistant_thread;
    const channel = thread.channel_id;
    const threadTs = thread.thread_ts;

    await client.chat.postMessage({
      channel,
      thread_ts: threadTs,
      text: "Hi! I'm DecisionIQ. Ask me what your team decided, or browse your Agent Home for the full timeline.",
    });

    try {
      await client.apiCall("assistant.threads.setSuggestedPrompts", {
        channel_id: channel,
        thread_ts: threadTs,
        prompts: SUGGESTED_PROMPTS,
      });
    } catch (err) {
      console.warn("[assistantThread] setSuggestedPrompts failed (non-fatal)", (err as Error)?.message);
    }
  });

  app.event("assistant_thread_context_changed", async ({ event }) => {
    // Context (active channel) changed while the user stays in the agent thread.
    // No-op today; scorer/recall calls already take the posting channel as context.
    void event;
  });

  app.message(async ({ message, client, context, next }) => {
    const channelType = (message as any).channel_type;
    if (channelType !== "im" || (message as any).subtype) return;
    if (!("text" in message) || !message.text) return;

    const teamId = context.teamId ?? "unknown";
    try {
      await client.apiCall("assistant.threads.setStatus", {
        channel_id: (message as any).channel,
        thread_ts: (message as any).thread_ts ?? (message as any).ts,
        status: "is thinking...",
      }).catch(() => undefined);

      await answerAssistantThreadMessage(
        client,
        teamId,
        (message as any).channel,
        (message as any).thread_ts ?? (message as any).ts,
        message.text,
      );
    } catch (err) {
      console.error("[assistantThread] failed to answer", err);
    }
    await next?.();
  });
}
