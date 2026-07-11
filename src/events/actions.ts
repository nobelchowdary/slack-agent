import type { App } from "@slack/bolt";
import { insertDecision, updateDecision, getDecision } from "../db/queries.js";
import { pendingCandidates } from "./message.js";
import { buildEditDecisionModal } from "../ui/modals.js";
import { normalizeCategory, normalizeTags } from "../engine/categorizer.js";

export function registerDecisionActionHandlers(app: App) {
  app.action("log_decision", async ({ ack, body, client }) => {
    await ack();
    const candidateId = (body as any).actions[0].value;
    const candidate = pendingCandidates.get(candidateId);
    if (!candidate) return;

    await insertDecision({
      teamId: candidate.teamId,
      channelId: candidate.channelId,
      threadTs: candidate.threadTs,
      summary: candidate.summary,
      fullContext: candidate.fullContext,
      reason: candidate.reason,
      participants: candidate.participants,
      category: normalizeCategory(candidate.category),
      tags: [],
      status: "confirmed",
    });
    pendingCandidates.delete(candidateId);

    await client.chat.postMessage({
      channel: candidate.channelId,
      thread_ts: candidate.threadTs ?? undefined,
      text: `Logged: ${candidate.summary}`,
    });
  });

  app.action("dismiss_decision", async ({ ack, body }) => {
    await ack();
    const candidateId = (body as any).actions[0].value;
    // Dropping the false positive without storing it is itself signal — kept
    // in-memory only; wire to a feedback table if the model needs retraining data.
    pendingCandidates.delete(candidateId);
  });

  app.action("edit_decision", async ({ ack, body, client }) => {
    await ack();
    const candidateId = (body as any).actions[0].value;
    const candidate = pendingCandidates.get(candidateId);
    if (!candidate) return;
    await client.views.open({
      trigger_id: (body as any).trigger_id,
      view: buildEditDecisionModal(candidateId, {
        summary: candidate.summary,
        reason: candidate.reason ?? undefined,
        category: candidate.category,
        tags: [],
      } as any),
    });
  });

  app.view("edit_decision_submit", async ({ ack, view, body, client }) => {
    await ack();
    const candidateId = view.private_metadata;
    const values = view.state.values;
    const summary = values.summary.value.value ?? "";
    const reason = values.reason?.value?.value ?? null;
    const category = normalizeCategory(values.category.value.selected_option?.value);
    const tags = normalizeTags(values.tags?.value?.value ?? "");

    const existing = await getDecision(candidateId);
    if (existing) {
      await updateDecision(candidateId, { summary, full_context: existing.full_context, reason, category, tags, status: "edited" });
      return;
    }

    const candidate = pendingCandidates.get(candidateId);
    if (!candidate) return;
    await insertDecision({
      teamId: candidate.teamId,
      channelId: candidate.channelId,
      threadTs: candidate.threadTs,
      summary,
      fullContext: candidate.fullContext,
      reason,
      participants: candidate.participants,
      category,
      tags,
      status: "edited",
    });
    pendingCandidates.delete(candidateId);

    await client.chat.postMessage({
      channel: candidate.channelId,
      thread_ts: candidate.threadTs ?? undefined,
      text: `Logged (edited): ${summary}`,
    });
  });

  app.action("view_decision", async ({ ack, body, client }) => {
    await ack();
    const id = (body as any).actions[0].value;
    const decision = await getDecision(id);
    if (!decision) return;
    await client.chat.postEphemeral({
      channel: (body as any).channel?.id ?? (body as any).user.id,
      user: (body as any).user.id,
      text: `*${decision.summary}*\n\n${decision.full_context ?? "_no additional context stored_"}`,
    });
  });

  app.action("view_thread", async ({ ack, body, client }) => {
    await ack();
    const [channelId, threadTs] = ((body as any).actions[0].value as string).split(":");
    const permalink = await client.chat.getPermalink({ channel: channelId, message_ts: threadTs });
    await client.chat.postEphemeral({
      channel: channelId,
      user: (body as any).user.id,
      text: `Thread: ${permalink.permalink}`,
    });
  });
}
