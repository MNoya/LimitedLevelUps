import { describe, expect, it } from "vitest";

import { remainingMasteryPacks, type MasteryTrack } from "./collectionProjection";

describe("remainingMasteryPacks", () => {
  it("still owes the bonus packs of passed levels until the pass is unlocked", () => {
    const track: MasteryTrack = {
      totalPacks: 40,
      levelsCap: 36,
      bonuses: [{ atLevel: 23, packs: 4 }],
      mythicIcrs: [],
    };

    const locked = remainingMasteryPacks(30, track, false);
    const unlocked = remainingMasteryPacks(30, track, true);

    expect(locked).toBe(25);
    expect(unlocked).toBe(21);
  });
});
