export const DISCORD_CLICK_PAGES = ["home", "pods", "pods-guide", "tier-list", "community", "other"] as const;
export type DiscordClickPage = (typeof DISCORD_CLICK_PAGES)[number];

export const DISCORD_CLICK_INVITES = ["general", "pods"] as const;
export type DiscordClickInvite = (typeof DISCORD_CLICK_INVITES)[number];

export const discordClickPage = (pathname: string): DiscordClickPage => {
  const [section, second] = pathname.toLowerCase().split("/").filter(Boolean);
  if (section === undefined) {
    return "home";
  }
  if (section === "pods" && second === "guide") {
    return "pods-guide";
  }
  return DISCORD_CLICK_PAGES.find((page) => page === section) ?? "other";
};
