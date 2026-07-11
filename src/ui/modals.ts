import { PRESET_CATEGORIES } from "../engine/categorizer.js";
import type { Decision } from "../db/queries.js";

export function buildEditDecisionModal(decisionId: string, decision: Partial<Decision>) {
  return {
    type: "modal" as const,
    callback_id: "edit_decision_submit",
    private_metadata: decisionId,
    title: { type: "plain_text" as const, text: "Edit Decision" },
    submit: { type: "plain_text" as const, text: "Save" },
    close: { type: "plain_text" as const, text: "Cancel" },
    blocks: [
      {
        type: "input",
        block_id: "summary",
        label: { type: "plain_text", text: "Summary" },
        element: {
          type: "plain_text_input",
          action_id: "value",
          multiline: true,
          initial_value: decision.summary ?? "",
        },
      },
      {
        type: "input",
        block_id: "reason",
        optional: true,
        label: { type: "plain_text", text: "Reason / alternatives considered" },
        element: {
          type: "plain_text_input",
          action_id: "value",
          multiline: true,
          initial_value: decision.reason ?? "",
        },
      },
      {
        type: "input",
        block_id: "category",
        label: { type: "plain_text", text: "Category" },
        element: {
          type: "static_select",
          action_id: "value",
          initial_option: {
            text: { type: "plain_text", text: decision.category ?? "Uncategorized" },
            value: decision.category ?? "Uncategorized",
          },
          options: [...PRESET_CATEGORIES, "Uncategorized"].map((c) => ({
            text: { type: "plain_text", text: c },
            value: c,
          })),
        },
      },
      {
        type: "input",
        block_id: "tags",
        optional: true,
        label: { type: "plain_text", text: "Tags (comma-separated, free-form)" },
        element: {
          type: "plain_text_input",
          action_id: "value",
          initial_value: (decision.tags ?? []).join(", "),
        },
      },
    ],
  };
}

export function buildSettingsModal(settings: {
  timezone?: string;
  digest_frequency?: string;
  digest_hour_local?: number;
  watched_channels?: string[];
  notify_on_proactive?: boolean;
}) {
  return {
    type: "modal" as const,
    callback_id: "settings_submit",
    title: { type: "plain_text" as const, text: "DecisionIQ Settings" },
    submit: { type: "plain_text" as const, text: "Save" },
    close: { type: "plain_text" as const, text: "Cancel" },
    blocks: [
      {
        type: "input",
        block_id: "digest_frequency",
        label: { type: "plain_text", text: "Digest frequency" },
        element: {
          type: "static_select",
          action_id: "value",
          initial_option: {
            text: { type: "plain_text", text: settings.digest_frequency ?? "daily" },
            value: settings.digest_frequency ?? "daily",
          },
          options: ["off", "daily", "weekly"].map((v) => ({ text: { type: "plain_text", text: v }, value: v })),
        },
      },
      {
        type: "input",
        block_id: "digest_hour_local",
        label: { type: "plain_text", text: "Digest hour (local, 0-23)" },
        element: {
          type: "plain_text_input",
          action_id: "value",
          initial_value: String(settings.digest_hour_local ?? 8),
        },
      },
      {
        type: "input",
        block_id: "timezone",
        label: { type: "plain_text", text: "Timezone (IANA, e.g. America/Chicago)" },
        element: {
          type: "plain_text_input",
          action_id: "value",
          initial_value: settings.timezone ?? "UTC",
        },
      },
      {
        type: "input",
        block_id: "watched_channels",
        optional: true,
        label: { type: "plain_text", text: "Channels to monitor (leave empty for all)" },
        element: {
          type: "multi_channels_select",
          action_id: "value",
        },
      },
      {
        type: "input",
        block_id: "notify_on_proactive",
        label: { type: "plain_text", text: "Notify me on proactive surfacing" },
        element: {
          type: "checkboxes",
          action_id: "value",
          initial_options: settings.notify_on_proactive !== false
            ? [{ text: { type: "plain_text", text: "Enabled" }, value: "enabled" }]
            : [],
          options: [{ text: { type: "plain_text", text: "Enabled" }, value: "enabled" }],
        },
      },
    ],
  };
}
