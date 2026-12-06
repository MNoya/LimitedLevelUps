import { botFetch } from "./adminApi";

export type DiscordPostResult = "posted" | "not_a_player" | "too_soon" | "bad_image" | "failed";

export const postWrappedToDiscord = async (year: number, image: Blob): Promise<DiscordPostResult> => {
  try {
    const resp = await botFetch(`/wrapped/share?year=${year}`, { method: "POST", body: image }, image.type);
    const body = (await resp.json().catch(() => null)) as { result?: DiscordPostResult } | null;
    return body?.result ?? "failed";
  } catch {
    return "failed";
  }
};
