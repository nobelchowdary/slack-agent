import type { App } from "@slack/bolt";
import { buildHomeView, summarizeCatchMeUp } from "../ui/home.js";
import { buildSettingsModal } from "../ui/modals.js";
import { getRecentDecisions, getUserSettings, upsertUserSettings } from "../db/queries.js";

export function registerAppHomeHandlers(app: App) {
  app.event("app_home_opened", async ({ event, client, context }) => {
    if (event.tab !== "home") return;
    const teamId = context.teamId ?? "unknown";
    const view = await buildHomeView(teamId, event.user);
    await client.views.publish({ user_id: event.user, view });
  });

  app.action("filter_channel", async ({ ack, body, client, context }) => {
    await ack();
    const teamId = context.teamId ?? "unknown";
    const channelId = (body as any).actions[0].selected_channel;
    const view = await buildHomeView(teamId, (body as any).user.id, { channelId });
    await client.views.publish({ user_id: (body as any).user.id, view });
  });

  app.action("filter_category", async ({ ack, body, client, context }) => {
    await ack();
    const teamId = context.teamId ?? "unknown";
    const category = (body as any).actions[0].selected_option.value;
    const view = await buildHomeView(teamId, (body as any).user.id, { category });
    await client.views.publish({ user_id: (body as any).user.id, view });
  });

  app.action("filter_participant", async ({ ack, body, client, context }) => {
    await ack();
    const teamId = context.teamId ?? "unknown";
    const participant = (body as any).actions[0].selected_user;
    const view = await buildHomeView(teamId, (body as any).user.id, { participant });
    await client.views.publish({ user_id: (body as any).user.id, view });
  });

  app.action("catch_me_up", async ({ ack, body, client, context }) => {
    await ack();
    const teamId = context.teamId ?? "unknown";
    const userId = (body as any).user.id;
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const decisions = await getRecentDecisions({ teamId, since, limit: 50 });
    await client.chat.postMessage({
      channel: userId,
      text: summarizeCatchMeUp(decisions),
    });
  });

  app.action("open_settings", async ({ ack, body, client }) => {
    await ack();
    const userId = (body as any).user.id;
    const settings = await getUserSettings(userId);
    await client.views.open({
      trigger_id: (body as any).trigger_id,
      view: buildSettingsModal(settings ?? {}),
    });
  });

  app.view("settings_submit", async ({ ack, body, view, context }) => {
    await ack();
    const teamId = context.teamId ?? "unknown";
    const userId = body.user.id;
    const values = view.state.values;
    await upsertUserSettings(userId, teamId, {
      digest_frequency: values.digest_frequency.value.selected_option?.value ?? "daily",
      digest_hour_local: Number(values.digest_hour_local.value.value ?? 8),
      timezone: values.timezone.value.value ?? "UTC",
      watched_channels: values.watched_channels?.value?.selected_channels ?? [],
      notify_on_proactive: (values.notify_on_proactive.value.selected_options ?? []).length > 0,
    });
  });
}
