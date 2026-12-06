import { describe, expect, it } from "vitest";

import type { PodEventSummary, PodSeasonResultRow } from "../types/leaderboard";
import { podTrophyFinishes, trophyPairCounts } from "./podArchetypes";

describe("podTrophyFinishes", () => {
  it("counts every 3-0 in a pod, a team seat without a placement included", () => {
    const pod = podEvent({ isTeamDraft: true });
    const results = [
      result(pod, "finkel", { placement: 1, wins: 3, losses: 0, deckColors: "WU" }),
      result(pod, "lsv", { placement: null, wins: 3, losses: 0, deckColors: "BRg" }),
      result(pod, "reid", { placement: null, wins: 2, losses: 1, deckColors: "WU" }),
    ];

    const counts = trophyPairCounts(podTrophyFinishes([pod], results));

    expect(Object.fromEntries(counts)).toEqual({ WU: 1, BR: 1 });
  });
});

const podEvent = (overrides: Partial<PodEventSummary>): PodEventSummary => ({
  eventId: "pod-1",
  slug: "pod-1",
  name: "Pod 1",
  setCode: "SOS",
  kind: "tournament",
  eventDate: "2026-05-06",
  eventTime: "2026-05-06T18:00:00Z",
  formatLabel: null,
  totalRounds: 3,
  championPlayerSlug: null,
  championDisplayName: null,
  championAvatarUrl: null,
  championDeckColors: null,
  championRecord: null,
  participantCount: 8,
  isFinalized: true,
  ...overrides,
});

const result = (
  event: PodEventSummary,
  slug: string,
  finish: Pick<PodSeasonResultRow, "placement" | "wins" | "losses" | "deckColors">,
): PodSeasonResultRow => ({
  eventId: event.eventId,
  setCode: event.setCode,
  eventTime: event.eventTime,
  slug,
  displayName: slug,
  avatarUrl: null,
  ...finish,
});
