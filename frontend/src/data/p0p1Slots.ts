import contestsConfig from "../../../p0p1_contests.json";
import type { Card, ContestConfig, SlotDefinition, SlotKey } from "../types/p0p1";
import { castableWithOneColor } from "./deckColors";

// The same file bot/scripts writes and a future bot task reads, alongside scoring_buckets.json
export const P0P1_CONTESTS: Record<string, ContestConfig> = contestsConfig;

// --- Featured-contest resolution (Decision 3) ---

const DAY_MS = 86_400_000;
const SCORING_WINDOW_MS = 28 * DAY_MS;

export interface FeaturedContest {
  code: string;
  name: string;
  release: Date;
  previewsOpen: Date;
  votingDeadline: Date;
  scoringDate: Date;
  status: "pre" | "voting" | "reveal" | "frozen";
  comingSoon: boolean;
  next?: { code: string; name: string; previewsOpen: Date };
}

interface ResolvedContest {
  code: string;
  name: string;
  release: number;
  previewsOpen: number;
  votingDeadline: number;
  scoringDate: number;
  comingSoon: boolean;
}

function resolveContests(): ResolvedContest[] {
  return Object.entries(P0P1_CONTESTS)
    .map(([code, config]) => {
      const release = new Date(config.release).getTime();
      const scoringDate = config.scoringDate ? new Date(config.scoringDate).getTime() : release + SCORING_WINDOW_MS;
      return {
        code,
        name: config.name,
        release,
        previewsOpen: new Date(config.previewsOpen).getTime(),
        votingDeadline: config.votingDeadline ? new Date(config.votingDeadline).getTime() : release,
        scoringDate,
        comingSoon: config.comingSoon ?? false,
      };
    })
    .sort((a, b) => b.release - a.release);
}

export function resolveFeaturedContest(now: number): FeaturedContest | null {
  const contests = resolveContests();
  if (contests.length === 0) return null;

  // 1. Voting window wins (newest release breaks ties — array is newest-first)
  let featured = contests.find((c) => now >= c.previewsOpen && now < c.votingDeadline);

  // 2. Results window, which opens the instant voting closes. Anchoring it to `release` instead
  // would un-feature a contest for the whole gap between an early deadline and the Arena drop,
  // sending fresh voters back to the previous set's archive.
  if (!featured) {
    featured = contests.find((c) => now >= c.votingDeadline && now < c.scoringDate);
  }

  // 3. Most recently finished
  if (!featured) {
    featured = contests.find((c) => now >= c.scoringDate);
  }

  // 4. Nothing has opened yet: the earliest contest, which describeContest reports as "pre"
  if (!featured) featured = contests[contests.length - 1];

  return describeContest(featured, contests, now);
}

/** A contest addressed by its own URL is the historic viewer, so it carries no `next` — a frozen
 * archive page should not advertise a later contest the way the featured page does. */
export function resolveContestByCode(code: string, now: number): FeaturedContest | null {
  const contests = resolveContests();
  const match = contests.find((c) => c.code === code.toUpperCase());
  if (!match) return null;
  return describeContest(match, [], now);
}

export function votingDeadlineForScoringDate(scoringDate: number): number | null {
  for (const contest of resolveContests()) {
    if (contest.scoringDate === scoringDate) {
      return contest.votingDeadline;
    }
  }
  return null;
}

function describeContest(contest: ResolvedContest, contests: ResolvedContest[], now: number): FeaturedContest {
  let status: FeaturedContest["status"] = "frozen";
  if (now < contest.previewsOpen) {
    status = "pre";
  } else if (now < contest.votingDeadline) {
    status = "voting";
  } else if (now < contest.scoringDate) {
    status = "reveal";
  }

  const laterContests = contests.filter((c) => c.release > contest.release).sort((a, b) => a.release - b.release);
  const next = laterContests[0];

  return {
    code: contest.code,
    name: contest.name,
    release: new Date(contest.release),
    previewsOpen: new Date(contest.previewsOpen),
    votingDeadline: new Date(contest.votingDeadline),
    scoringDate: new Date(contest.scoringDate),
    status,
    comingSoon: contest.comingSoon,
    next: next ? { code: next.code, name: next.name, previewsOpen: new Date(next.previewsOpen) } : undefined,
  };
}

// --- Contest chip list (for the switcher) ---

export interface ContestChipInfo {
  code: string;
  name: string;
  release: number;
  status: "pre" | "soon" | "live" | "results" | "frozen";
}

export function resolveAllContestChips(now: number): ContestChipInfo[] {
  const contests = resolveContests();
  const latest = contests.find((c) => now >= c.previewsOpen);
  return contests.map((c) => {
    let status: ContestChipInfo["status"] = "frozen";
    if (c.comingSoon) status = "soon";
    else if (now < c.previewsOpen) status = "pre";
    else if (c === latest && now < c.scoringDate) status = "live";
    else if (c === latest) status = "results";
    return { code: c.code, name: c.name, release: c.release, status };
  });
}

// --- Slot definitions (set-independent) ---

function isBasicLand(card: Card) {
  return card.typeLine.startsWith("Basic Land");
}

type Rarity = Card["rarity"];

function monoColor(color: string, rarity: Rarity) {
  return (card: Card, picked: Set<string>) =>
    card.rarity === rarity && card.colors.length === 1 && card.colors[0] === color && !picked.has(card.name);
}

function hasHybridSymbolOf(manaCost: string, color: string): boolean {
  for (const m of manaCost.matchAll(/\{([WUBRG])\/([WUBRG])\}/g)) {
    if (m[1] === color || m[2] === color) {
      return true;
    }
  }
  return false;
}

function monoOrHybridColor(color: string, rarity: Rarity, layout: number) {
  const oneColorHybridLayout = 3;
  const hybridIn = layout >= oneColorHybridLayout ? castableWithOneColor : hasHybridSymbolOf;
  return (card: Card, picked: Set<string>) =>
    card.rarity === rarity &&
    !picked.has(card.name) &&
    ((card.colors.length === 1 && card.colors[0] === color) || hybridIn(card.manaCost, color));
}

const COLORS = ["W", "U", "B", "R", "G"] as const;
const COLOR_LABELS: Record<string, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };

function multicolorUncommonSlot(label = "Multicolor Uncommon"): SlotDefinition {
  return {
    key: "multicolor_uncommon",
    label,
    filter: (card, picked) => card.rarity === "uncommon" && card.colors.length >= 2 && !picked.has(card.name),
  };
}

// Layout 1: five mono-color commons, the multicolor uncommon, then any-common and any-uncommon
// wildcards. Frozen for every contest before FRA.
function buildSlotsV1(): SlotDefinition[] {
  return [
    ...COLORS.map((c) => ({
      key: `${COLOR_LABELS[c].toLowerCase()}_common` as SlotKey,
      label: `${COLOR_LABELS[c]} Common`,
      filter: monoColor(c, "common"),
    })),
    multicolorUncommonSlot(),
    {
      key: "wildcard_common",
      label: "Wildcard Common",
      filter: (card, picked) => card.rarity === "common" && !isBasicLand(card) && !picked.has(card.name),
    },
    {
      key: "wildcard_uncommon",
      label: "Wildcard Uncommon",
      filter: (card, picked) => card.rarity === "uncommon" && !picked.has(card.name),
    },
  ];
}

// Layout 2: each color's common then uncommon (hybrids count for their color at both rarities), the
// Gold signpost uncommon, and a Best Card rare/mythic. FRA onward. WWUUBBRRGG keeps a color's two
// slots adjacent in the one-row ballot. Layout 3 is the same ballot counting a hybrid only for a color
// that can pay its whole cost.
function buildSlotsV2(layout: number): SlotDefinition[] {
  const colorSlots = COLORS.flatMap((c) => [
    {
      key: `${COLOR_LABELS[c].toLowerCase()}_common` as SlotKey,
      label: `${COLOR_LABELS[c]} Common`,
      filter: monoOrHybridColor(c, "common", layout),
    },
    {
      key: `${COLOR_LABELS[c].toLowerCase()}_uncommon` as SlotKey,
      label: `${COLOR_LABELS[c]} Uncommon`,
      filter: monoOrHybridColor(c, "uncommon", layout),
    },
  ]);
  return [
    ...colorSlots,
    multicolorUncommonSlot("Gold Uncommon"),
    {
      key: "best_card",
      label: "Best Card",
      filter: (card, picked) => (card.rarity === "rare" || card.rarity === "mythic") && !picked.has(card.name),
    },
  ];
}

export function buildSlots(config?: ContestConfig): SlotDefinition[] {
  const layout = config?.layout ?? 1;
  return layout >= 2 ? buildSlotsV2(layout) : buildSlotsV1();
}

// The slot list for a contest addressed by set code, the per-contest replacement for a global
// SLOTS constant now that layouts differ across contests.
export function isWideBallot(slotCount: number): boolean {
  return slotCount > 8;
}

export function slotsForSet(setCode: string): SlotDefinition[] {
  return buildSlots(P0P1_CONTESTS[setCode.toUpperCase()]);
}
