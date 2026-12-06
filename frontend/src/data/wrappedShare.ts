import { botFetch } from "./adminApi";

export type DiscordPostResult = "posted" | "not_a_player" | "too_soon" | "bad_image" | "failed";

export interface DiscordPostOutcome {
  result: DiscordPostResult;
  postUrl: string | null;
}

export const postWrappedToDiscord = async (year: number, image: Blob): Promise<DiscordPostOutcome> => {
  try {
    const resp = await botFetch(`/wrapped/share?year=${year}`, { method: "POST", body: image }, image.type);
    const body = (await resp.json().catch(() => null)) as Partial<DiscordPostOutcome> | null;
    return { result: body?.result ?? "failed", postUrl: body?.postUrl ?? null };
  } catch {
    return { result: "failed", postUrl: null };
  }
};
