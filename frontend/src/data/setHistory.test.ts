import { describe, expect, it } from "vitest";
import type { SetSummary } from "../types/leaderboard";
import { searchNonArenaSets } from "./setHistory";

describe("searchNonArenaSets", () => {
  it("lists main sets that are not on Arena when nothing is typed", () => {
    const codes = codesFor("");

    expect(codes).toContain("LEA");
    expect(codes).not.toContain("FIN");
    expect(codes).not.toContain("MH2");
  });

  it("finds supplemental sets by code or name", () => {
    expect(codesFor("mh2")).toEqual(["MH2"]);
    expect(codesFor("modern horizons 2")).toEqual(["MH2"]);
  });

  it("offers a custom set only for a code no real set uses", () => {
    expect(searchNonArenaSets("chaos", ARENA).custom?.code).toBe("CHAOS");
    expect(searchNonArenaSets("fin", ARENA).custom).toBeNull();
    expect(searchNonArenaSets("lea", ARENA).custom).toBeNull();
    expect(searchNonArenaSets("ravnica", ARENA).custom).toBeNull();
  });
});

const codesFor = (query: string) => searchNonArenaSets(query, ARENA).sets.map((set) => set.code);

const ARENA: SetSummary[] = [
  { code: "FIN", name: "Final Fantasy", startDate: "2025-06-10", endDate: "2025-07-28", isActive: false },
];
