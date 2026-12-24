import { useEffect } from "react";
import { discordClickPage, type DiscordClickInvite } from "../data/discordClickPages";
import { SITE_LINKS } from "../data/site";
import { servesEdgeCachedReads } from "../data/supabase";

export function DiscordClickCounter() {
  useEffect(() => {
    if (!servesEdgeCachedReads) {
      return;
    }
    document.addEventListener("click", countDiscordClick, true);
    return () => document.removeEventListener("click", countDiscordClick, true);
  }, []);
  return null;
}

const countDiscordClick = (event: MouseEvent) => {
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  const invite = INVITES_BY_URL.get(link?.href ?? "");
  if (!invite) {
    return;
  }
  fetch("/api/discord-click", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ page: discordClickPage(window.location.pathname), invite }),
    credentials: "omit",
    keepalive: true,
  }).catch(() => undefined);
};

const INVITES_BY_URL = new Map<string, DiscordClickInvite>([
  [SITE_LINKS.discord, "general"],
  [SITE_LINKS.discordPods, "pods"],
]);
