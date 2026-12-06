import { describe, expect, it } from "vitest";

import { buildSlots } from "./p0p1Slots";
import type { Card } from "../types/p0p1";

describe("P0P1 color slots", () => {
  it("keeps layout 2 contests counting a hybrid for any color in its symbols", () => {
    const card = gold("{R}{W/B}");

    const whiteLive = buildSlots({ ...CONTEST, layout: 2 }).find((slot) => slot.key === "white_common");
    const whiteNew = buildSlots({ ...CONTEST, layout: 3 }).find((slot) => slot.key === "white_common");

    expect(whiteLive?.filter(card, new Set())).toBe(true);
    expect(whiteNew?.filter(card, new Set())).toBe(false);
  });
});

const CONTEST = { name: "Test", release: "2027-01-01T00:00:00Z", previewsOpen: "2026-12-20T00:00:00Z" };

const gold = (manaCost: string): Card => ({
  name: manaCost,
  manaCost,
  cmc: 2,
  colors: ["W", "B", "R"],
  rarity: "common",
  typeLine: "Creature",
  collectorNumber: "1",
  imageSmall: "",
  imageNormal: "",
  imageArtCrop: "",
});
