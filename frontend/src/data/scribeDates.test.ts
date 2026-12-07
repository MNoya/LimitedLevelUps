import { describe, expect, it } from "vitest";
import { activeSetQueues, type RawScribeEvent } from "./scribeDates";
import type { SetSummary } from "../types/leaderboard";

describe("activeSetQueues", () => {
  it("labels each set and cube with an Arena queue running now by its most specific queue", () => {
    const now = Date.parse("2026-12-06T18:00:00Z");

    const queues = activeSetQueues(SETS, now, EVENTS);

    expect(Object.fromEntries(queues)).toEqual({
      TRK: "PREMIER DRAFT",
      ECL: "QUICK DRAFT",
      KHM: "FLASHBACK",
      "CUBE-POWERED": "CUBE",
    });
  });
});

const SETS: SetSummary[] = [
  set("TRK", "Star Trek"),
  set("KHM", "Kaldheim"),
  set("ECL", "Lorwyn Eclipsed"),
  set("TDM", "Tarkir: Dragonstorm"),
  set("FRA", "Reality Fracture"),
  set("CUBE-POWERED", "Powered Cube"),
];

const EVENTS: RawScribeEvent[] = [
  arena("Premier Draft: Star Trek", ["premier-draft", "star-trek"], "2026-11-10", "2027-02-03"),
  arena("Premier Draft: Kaldheim", ["flashback", "kaldheim", "premier-draft"], "2026-12-01", "2026-12-08"),
  arena("Quick Draft: Lorwyn Eclipsed", ["lorwyn-eclipsed", "quick-draft"], "2026-11-29", "2026-12-08"),
  arena("Arena Powered Cube", ["arena-powered-cube", "premier-draft"], "2026-12-01", "2026-12-20"),
  arena("Premier Draft: Tarkir: Dragonstorm", ["premier-draft", "tarkir-dragonstorm"], "2026-11-13", "2026-11-23"),
  {
    ...arena("Reality Fracture Prerelease", ["reality-fracture"], "2026-12-01", "2026-12-10"),
    tags: [{ slug: "tabletop" }],
  },
];

function set(code: string, name: string): SetSummary {
  return { code, name, startDate: "", endDate: "", isActive: false };
}

function arena(title: string, tags: string[], start: string, end: string): RawScribeEvent {
  return {
    title,
    tags: ["arena", "limited", ...tags].map((slug) => ({ slug })),
    utc_start_date: `${start} 16:00:00`,
    utc_end_date: `${end} 16:00:00`,
  };
}
