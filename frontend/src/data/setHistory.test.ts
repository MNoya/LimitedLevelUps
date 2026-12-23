import { describe, expect, it } from "vitest";
import type { SetSummary } from "../types/leaderboard";
import { searchNonArenaSets } from "./setHistory";

describe("searchNonArenaSets", () => {
  it("lists main sets that are not on Arena when nothing is typed", () => {
    const codes = codesFor("");

    expect(codes).toContain("MIR");
    expect(codes).not.toContain("FIN");
    expect(codes).not.toContain("MH2");
  });

  it("lists Masters sets apart from the main sets", () => {
    const masters = searchNonArenaSets("", ARENA).masters.map((set) => set.code);

    expect(masters).toContain("VMA");
    expect(codesFor("")).not.toContain("VMA");
  });

  it("finds the other draftable sets by code or name", () => {
    expect(codesFor("mh2")).toEqual(["MH2"]);
    expect(codesFor("modern horizons 2")).toEqual(["MH2"]);
  });

  it("leaves out sets older than Mirage but accepts their code", () => {
    expect(codesFor("alliances")).toEqual([]);
    expect(searchNonArenaSets("all", ARENA).custom?.code).toBe("ALL");
  });

  it("offers a custom set only for a code no real set uses", () => {
    expect(searchNonArenaSets("chaos", ARENA).custom?.code).toBe("CHAOS");
    expect(searchNonArenaSets("fin", ARENA).custom).toBeNull();
    expect(searchNonArenaSets("mir", ARENA).custom).toBeNull();
    expect(searchNonArenaSets("ravnica", ARENA).custom).toBeNull();
  });
});

const codesFor = (query: string) => searchNonArenaSets(query, ARENA).sets.map((set) => set.code);

const ARENA: SetSummary[] = [
  { code: "FIN", name: "Final Fantasy", startDate: "2025-06-10", endDate: "2025-07-28", isActive: false },
];
