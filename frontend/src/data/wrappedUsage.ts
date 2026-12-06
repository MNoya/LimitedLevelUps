import { servesEdgeCachedReads } from "./supabase";

export const reportWrappedUsage = (year: number, player: string, step: "opened" | "finished") => {
  if (!servesEdgeCachedReads) {
    return;
  }
  fetch("/api/wrapped-usage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ year, player, step }),
    keepalive: true,
  }).catch(() => undefined);
};
