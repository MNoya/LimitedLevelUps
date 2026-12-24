import { DISCORD_CLICK_INVITES, DISCORD_CLICK_PAGES } from "../../frontend/src/data/discordClickPages";

interface Env {
  CARD_STATS?: KVNamespace;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const body = (await request.json().catch(() => null)) as { page?: unknown; invite?: unknown } | null;
  const page = DISCORD_CLICK_PAGES.find((candidate) => candidate === body?.page);
  const invite = DISCORD_CLICK_INVITES.find((candidate) => candidate === body?.invite);
  if (!page || !invite) {
    return new Response("Bad request", { status: 400 });
  }
  const kv = env.CARD_STATS;
  if (kv) {
    const day = new Date().toISOString().slice(0, 10);
    const key = `discord-clicks:${day}:${page}:${invite}`;
    const { metadata } = await kv.getWithMetadata<{ clicks: number }>(key);
    const clicks = metadata?.clicks ?? 0;
    if (clicks < DAILY_CLICK_CAP) {
      await kv.put(key, "", { metadata: { clicks: clicks + 1 } });
    }
  }
  return new Response(null, { status: 204 });
};

const DAILY_CLICK_CAP = 50;
