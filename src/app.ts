import pkg from "@slack/bolt";
const { App } = pkg;
import { config } from "./utils/config.js";
import { registerMessageHandler } from "./events/message.js";
import { registerAppMentionHandler } from "./events/appMention.js";
import { registerAppHomeHandlers } from "./events/appHome.js";
import { registerAssistantThreadHandlers } from "./events/assistantThread.js";
import { registerDecisionActionHandlers } from "./events/actions.js";
import { registerDecideCommand } from "./commands/decide.js";
import { startMcpServer } from "./mcp/server.js";
import { startDigestScheduler } from "./digest/scheduler.js";

const app = new App({
  token: config.slackBotToken,
  signingSecret: config.slackSigningSecret,
  appToken: config.slackAppToken,
  socketMode: true,
});

registerMessageHandler(app);
registerAppMentionHandler(app);
registerAppHomeHandlers(app);
registerAssistantThreadHandlers(app);
registerDecisionActionHandlers(app);
registerDecideCommand(app);

app.error(async (err) => {
  console.error("[app] unhandled Bolt error", err);
});

async function main() {
  await app.start();
  console.log("[app] DecisionIQ Slack app running (socket mode)");

  startMcpServer();
  startDigestScheduler(app);
}

main().catch((err) => {
  console.error("[app] failed to start", err);
  process.exit(1);
});
