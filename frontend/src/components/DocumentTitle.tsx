import { useEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { usePlayerProfile, useSets } from "../data/hooks";
import { categoryFromSlug, episodeSlug, type Episode } from "../data/episodes";
import { cubeVariantForBoard } from "../data/cubeVariants";
import { cardDataLabel } from "../data/podCards";
import { skeletonsFor } from "../data/skeletons";
import { TROPHY_GAME_TITLE, WHEEL_GAME_TITLE } from "../data/draftGames";
import { ACTIVE_SET_CODE, SITE_NAME, TITLE_SEPARATOR } from "../data/constants";
import { proPlayTabLabel } from "./fantasy/eventLabels";
import { POD_HEAD_TO_HEAD_TITLE } from "../data/podPageMeta";
import { WRAPPED_YEAR } from "../data/wrapped";
import { WHATS_NEW_TITLE } from "../data/whatsNewMeta";
import { SET_POLL_PAGE_TITLE, SET_POLL_PATH } from "../data/setPollMeta";
import { SET_TIERS_ENTRY_PATH } from "../data/setTiersMeta";
import { HALL_OF_FAME_PATH } from "../data/setChampionship";
import FANTASY_EVENTS from "../../../fantasy_events.json";

// Mirrors functions/_middleware.ts so the in-app tab title matches the crawler/unfurl title.
// The SPA never reloads on navigation, so without this the tab title would freeze at whatever
// the first hard load rendered.
export function DocumentTitle() {
  const { pathname } = useLocation();
  const segments = pathname.split("/").filter(Boolean);
  const { data: sets } = useSets();
  const setCodes = new Set((sets ?? []).map((s) => s.code.toUpperCase()));

  const { slug: playerSlug, setCode: routeSetCode } = playerRouteFrom(segments);
  const liveSetCode = (sets ?? []).find((s) => s.isActive)?.code;
  const { data: profile } = usePlayerProfile(playerSlug, routeSetCode ?? liveSetCode ?? ACTIVE_SET_CODE);

  const episodes = useQueryClient().getQueryData<Episode[]>(["db-episodes"]);
  const titleOverride = useSyncExternalStore(subscribeToTitleOverride, () => currentTitleOverride);
  const pageTitle = titleOverride ?? resolvePageTitle(segments, profile?.displayName, setCodes, episodes);

  useEffect(() => {
    document.title = pageTitle === SITE_NAME ? SITE_NAME : `${pageTitle}${TITLE_SEPARATOR}${SITE_NAME}`;
  }, [pageTitle]);

  return null;
}

/** Names the tab after a view the URL can't express, for as long as the calling component is mounted */
export function usePageTitleOverride(title: string): void {
  useEffect(() => {
    setTitleOverride(title);
    return () => setTitleOverride(null);
  }, [title]);
}

let currentTitleOverride: string | null = null;
const titleOverrideListeners = new Set<() => void>();

const setTitleOverride = (title: string | null): void => {
  currentTitleOverride = title;
  for (const listener of titleOverrideListeners) {
    listener();
  }
};

const subscribeToTitleOverride = (listener: () => void): (() => void) => {
  titleOverrideListeners.add(listener);
  return () => titleOverrideListeners.delete(listener);
};

/** The live `/player/<slug>[/<set>]` route and the legacy leaderboard-nested ones */
const playerRouteFrom = (segments: string[]): { slug?: string; setCode?: string } => {
  const [section, ...rest] = segments;
  if (section === "player") {
    return { slug: rest[0]?.toLowerCase(), setCode: rest[1]?.toUpperCase() };
  }
  if (section !== "leaderboard") {
    return {};
  }
  if (rest[0] === "player") {
    return { slug: rest[1]?.toLowerCase() };
  }
  if (rest[1] === "player") {
    return { slug: rest[2]?.toLowerCase(), setCode: rest[0]?.toUpperCase() };
  }
  return {};
};

const titleCaseSlug = (slug: string, setCodes: Set<string>): string =>
  slug
    .split("-")
    .map((word) => {
      const upper = word.toUpperCase();
      if (setCodes.has(upper)) {
        return upper;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");

// Set codes are acronyms (SOS, ECL) so they stay uppercase, but CUBE is a word — render "Cube", its
// seasons as "Cube SOS", and a whole-cube board by the cube's own name ("Arena Cube").
const setTitleLabel = (code: string): string => {
  const upper = code.toUpperCase();
  if (upper === "CUBE") return "Cube";
  const variant = cubeVariantForBoard(upper);
  if (variant) return variant.name;
  if (upper.startsWith("CUBE-")) return `Cube ${upper.slice("CUBE-".length)}`;
  return upper;
};

const episodeTitleForSlug = (slug: string, episodes: Episode[] | undefined): string | null => {
  if (!episodes) {
    return null;
  }
  const target = slug.toLowerCase();
  for (const ep of episodes) {
    if (episodeSlug(ep) === target) {
      return ep.title;
    }
  }
  return null;
};

export const resolvePageTitle = (
  segments: string[],
  playerName: string | undefined,
  setCodes: Set<string>,
  episodes: Episode[] | undefined,
): string => {
  if (segments.length === 0) {
    return SITE_NAME;
  }
  const [section, ...rest] = segments;

  if (section === "player" && rest[0]) {
    return playerName ?? titleCaseSlug(rest[0], setCodes);
  }
  if (section === "leaderboard") {
    if (rest.length === 0) {
      return "Leaderboard";
    }
    if (rest[0] === "about") {
      return "About";
    }
    if (rest[0] === "scoring-lab") {
      return "Scoring Lab";
    }
    if (rest[0] === "player" && rest[1]) {
      return playerName ?? titleCaseSlug(rest[1], setCodes);
    }
    if (rest[1] === "player" && rest[2]) {
      return playerName ?? titleCaseSlug(rest[2], setCodes);
    }
    return `${setTitleLabel(rest[0])} Leaderboard`;
  }

  if (section === "tier-list") {
    if (!rest[0]) {
      return "Tier List";
    }
    const setCode = rest[0].toUpperCase();
    if (rest[1] === "archetypes" && skeletonsFor(setCode).length > 0) {
      return `${setCode} Archetype Skeletons`;
    }
    return `${setCode} Tier List`;
  }
  if (section === "pods") {
    if (rest[0] === "guide") {
      return "Pod Guide";
    }
    if (rest[0] === "head-to-head") {
      return POD_HEAD_TO_HEAD_TITLE;
    }
    if (rest[0] && rest[1] === "data") {
      return `${cardDataLabel(rest[0].toUpperCase())} Cube Card Data`;
    }
    return rest[0] ? titleCaseSlug(rest[0], setCodes) : "Pod Drafts";
  }
  if (section === "p0p1" || section === "p0p1-mocks") {
    return "P0P1";
  }
  if (section === "episodes") {
    const slug = rest[0];
    if (!slug) {
      return "Episodes";
    }
    if (rest[1]) {
      return episodeTitleForSlug(rest[1], episodes) ?? titleCaseSlug(rest[1], setCodes);
    }
    if (slug === "shorts") {
      return "Shorts";
    }
    if (slug === "audio") {
      return "Audio";
    }
    const category = categoryFromSlug(slug);
    if (category) {
      return `${category} Episodes`;
    }
    if (setCodes.has(slug.toUpperCase())) {
      return `${setTitleLabel(slug)} Episodes`;
    }
    return episodeTitleForSlug(slug, episodes) ?? titleCaseSlug(slug, setCodes);
  }
  if (section === "community") {
    return "Community";
  }
  if (section === "tools") {
    if (!rest[0]) {
      return "Tools";
    }
    return rest[1] ? `${rest[1].toUpperCase()} Bulk Crafting` : "Bulk Crafting";
  }
  if (`/${section}` === HALL_OF_FAME_PATH) {
    return rest[0] ? `${rest[0].toUpperCase()} Set Championship` : "Set Champions";
  }
  if (`/${section}` === SET_TIERS_ENTRY_PATH) {
    return rest[0] === "community" ? "Community Set Ranking" : "Set Tier List";
  }
  if (`/${section}` === SET_POLL_PATH) {
    return SET_POLL_PAGE_TITLE;
  }
  if (section === "daily-sealed") {
    return "Daily Sealed";
  }
  if (section === "wheel-of-fortune") {
    return WHEEL_GAME_TITLE;
  }
  if (section === "trophy-mage") {
    return TROPHY_GAME_TITLE;
  }
  if (section === "about") {
    return "About";
  }
  if (section === "whats-new") {
    return WHATS_NEW_TITLE;
  }
  if (section === "wrapped") {
    return rest[0] && /^\d{4}$/.test(rest[0]) ? rest[0] : String(WRAPPED_YEAR);
  }
  if (section === "pro-play") {
    const event = Object.values(FANTASY_EVENTS).find((entry) => entry.slug === rest[0]);
    return event ? proPlayTabLabel(event) : "Pro Play";
  }
  return SITE_NAME;
};
