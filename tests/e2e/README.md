# End-to-end tests

Full lifecycle test (detect → confirm → recall → export) requires a Slack developer sandbox workspace and real bot/app tokens — there is no way to drive Slack's actual event delivery from CI without one.

Planned approach: use `@slack/bolt`'s test harness against a sandbox workspace, seeded via `slack-cli` with scripted conversations, asserting on `chat.postMessage` calls and database rows.

Not runnable in this repo's CI until sandbox credentials are provisioned (see README "Required Accounts & Access").
