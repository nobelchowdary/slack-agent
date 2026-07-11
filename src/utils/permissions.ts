import type { WebClient } from "@slack/web-api";

const membershipCache = new Map<string, { value: boolean; expires: number }>();
const CACHE_TTL_MS = 60_000;

/** Confirms the requesting user is actually a member of the channel before returning cross-channel data. */
export async function userCanAccessChannel(client: WebClient, userId: string, channelId: string): Promise<boolean> {
  const cacheKey = `${userId}:${channelId}`;
  const cached = membershipCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;

  try {
    const result = await client.conversations.members({ channel: channelId, limit: 200 });
    const members = new Set(result.members ?? []);
    const value = members.has(userId);
    membershipCache.set(cacheKey, { value, expires: Date.now() + CACHE_TTL_MS });
    return value;
  } catch {
    // Private channel the bot itself can't see into, or a lookup failure — fail closed.
    return false;
  }
}

/** Filters decisions down to channels the requesting user can see, respecting Slack's own permission boundaries. */
export async function filterVisibleChannels<T extends { channel_id: string }>(
  client: WebClient,
  userId: string,
  items: T[],
): Promise<T[]> {
  const uniqueChannels = [...new Set(items.map((i) => i.channel_id))];
  const visibility = await Promise.all(
    uniqueChannels.map(async (c) => [c, await userCanAccessChannel(client, userId, c)] as const),
  );
  const visible = new Set(visibility.filter(([, ok]) => ok).map(([c]) => c));
  return items.filter((i) => visible.has(i.channel_id));
}
