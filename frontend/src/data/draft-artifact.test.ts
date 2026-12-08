import { describe, expect, it } from "vitest";

import { deckPool } from "./draft-artifact";
import type { ArtifactCard, PodDraftArtifact } from "../types/leaderboard";

describe("deckPool", () => {
  it("keeps one copy in the deck when its twin sits in the sideboard", () => {
    const artifact = artifactWith(["Twin", "Other"]);

    const { ids, pool } = deckPool(artifact, { main: [0, 1], side: [0] });

    expect(ids).toEqual([0, 0, 1]);
    expect(pool.main.map((position) => ids[position]).sort()).toEqual([0, 1]);
  });
});

const artifactWith = (names: string[]): PodDraftArtifact => ({
  v: 2,
  set: "FRA",
  seats: ["Finkel"],
  cards: names.map(card),
  packs: [],
  picks: [],
  decks: null,
});

const card = (name: string): ArtifactCard => ({ n: name, cn: null, s: "FRA", r: null, c: null, cmc: 1, type: null });
