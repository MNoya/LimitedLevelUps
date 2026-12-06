import type { PlayerDraftEvent, SetSummary } from "../types/leaderboard";
import type { PodRecap, Standing } from "./wrapped";

export interface DemoWrapped {
  events: PlayerDraftEvent[];
  pod: PodRecap;
  standing: Standing;
  finishes: { code: string; rank: number; score: number; players: number }[];
}

export function demoWrapped(slug: string, year: number, seasonSets: SetSummary[]): DemoWrapped {
  const builder = new DemoYear(slug, year);
  for (const set of seasonSets) {
    builder.setSeason(set);
  }
  builder.arenaDirect();
  builder.qualifierLadder();
  builder.pods();
  builder.cube();
  builder.olderSets();
  return {
    events: builder.events,
    pod: DEMO_POD,
    standing: { players: 355, trophiesTop: 3, draftsTop: 5, winRateTop: 12, trophyRateTop: 8 },
    finishes: seasonSets.map((set, i) => ({
      code: set.code,
      rank: DEMO_RANKS[i % DEMO_RANKS.length],
      score: 0,
      players: 280,
    })),
  };
}

const DEMO_RANKS = [4, 12, 7, 23, 2, 15, 31];
const PAIRS = ["WU", "UB", "BR", "RG", "WG", "WB", "UR", "BG", "WR", "UG"];
const RANKS = ["Gold-4", "Gold-2", "Platinum-4", "Platinum-2", "Diamond-4", "Diamond-1", "Mythic-1"];

const DEMO_POD: PodRecap = {
  pods: 15,
  firstPlaces: 3,
  bestPlacement: 1,
  matchWins: 28,
  matchLosses: 17,
  opponents: 22,
  rival: { key: "finkel", name: "Finkel", avatarUrl: null, played: 6, won: 4, lost: 2, podSlugs: [] },
  rivals: [
    { key: "finkel", name: "Finkel", avatarUrl: null, played: 6, won: 4, lost: 2, podSlugs: [] },
    { key: "lsv", name: "LSV", avatarUrl: null, played: 4, won: 1, lost: 3, podSlugs: [] },
    { key: "reid", name: "Reid", avatarUrl: null, played: 3, won: 2, lost: 1, podSlugs: [] },
    { key: "budde", name: "Budde", avatarUrl: null, played: 2, won: 1, lost: 1, podSlugs: [] },
  ],
  tablemate: { key: "lsv", name: "LSV", avatarUrl: null, tables: 9 },
  championships: [
    {
      setCode: "TLA",
      label: "Set",
      eventSlug: "tla-set-championship",
      eventDate: "2026-01-03",
      result: "finalist",
      placement: 1,
      fieldSize: 7,
      record: "3-0",
      deckColors: "WU",
    },
    {
      setCode: "ECL",
      label: "Set",
      eventSlug: "ecl-set-championship",
      eventDate: "2026-02-28",
      result: "champion",
      placement: 1,
      fieldSize: 8,
      record: "3-0",
      deckColors: "UB",
    },
    {
      setCode: "HOB",
      label: "Set",
      eventSlug: "hob-set-championship",
      eventDate: "2026-09-19",
      result: "played",
      placement: 5,
      fieldSize: 8,
      record: "1-2",
      deckColors: "RG",
    },
  ],
};

class DemoYear {
  events: PlayerDraftEvent[] = [];
  private seed = 20261;
  private counter = 0;

  constructor(
    private slug: string,
    private year: number,
  ) {}

  setSeason(set: SetSummary) {
    const start = Math.max(Date.parse(set.startDate), Date.UTC(this.year, 0, 1));
    const end = Math.min(Date.parse(set.endDate), Date.now());
    if (end <= start) {
      return;
    }
    const drafts = 20 + Math.floor(this.random() * 30);
    for (let i = 0; i < drafts; i++) {
      const at = start + this.random() * (end - start);
      const roll = this.random();
      const format = roll < 0.45 ? "PremierDraft" : roll < 0.7 ? "TradDraft" : roll < 0.9 ? "QuickDraft" : "Sealed";
      this.push(set.code, format, at, this.result(format));
    }
  }

  arenaDirect() {
    const results: [number, number][] = [
      [7, 1],
      [6, 2],
      [7, 0],
      [3, 2],
      [6, 1],
      [2, 2],
    ];
    results.forEach(([wins, losses], i) => {
      this.push("SOS", "ArenaDirect_Sealed", Date.UTC(this.year, 5, 6 + i * 2, 20), {
        wins,
        losses,
        isTrophy: wins >= 7,
      });
    });
  }

  qualifierLadder() {
    this.push("TMT", "QualifierPlayInSealed", Date.UTC(this.year, 3, 4, 19), { wins: 2, losses: 3, isTrophy: false });
    this.push("TMT", "QualifierPlayInSealed", Date.UTC(this.year, 3, 5, 19), { wins: 7, losses: 1, isTrophy: true });
    this.push("TMT", "Qualifier_D1_Sealed", Date.UTC(this.year, 3, 11, 16), { wins: 7, losses: 2, isTrophy: true });
    this.push("TMT", "Qualifier_D2_Sealed", Date.UTC(this.year, 3, 12, 16), { wins: 4, losses: 1, isTrophy: true });
    this.push("MSH", "LimitedChampionshipQualifier_Draft1", Date.UTC(this.year, 6, 18, 16), {
      wins: 2,
      losses: 2,
      isTrophy: false,
    });
    this.push("MSH", "LimitedChampionshipQualifier_Draft1", Date.UTC(this.year, 6, 19, 16), {
      wins: 7,
      losses: 1,
      isTrophy: true,
    });
    this.push("MSH", "LimitedChampionshipQualifier_Draft2", Date.UTC(this.year, 6, 19, 20), {
      wins: 6,
      losses: 1,
      isTrophy: true,
    });
    this.push("FRA", "OpenDraft_D1_Bo3", Date.UTC(this.year, 9, 17, 16), { wins: 4, losses: 1, isTrophy: true });
    this.push("FRA", "OpenDraft_D2_Bo3", Date.UTC(this.year, 9, 18, 16), { wins: 2, losses: 2, isTrophy: false });
  }

  pods() {
    const pods: [string, number, string][] = [
      ["ECL", 0, "ECL Pod Draft"],
      ["ECL", 1, "👑 ECL Set Championship"],
      ["TMT", 2, "TMT Pod Draft"],
      ["SOS", 4, "SOS Pod Draft"],
      ["SOS", 5, "SOS Pod Draft"],
      ["MSH", 6, "MSH Pod Draft"],
      ["HOB", 8, "👑 HOB Set Championship"],
      ["FRA", 9, "FRA Pod Draft"],
      ["FRA", 10, "FRA Pod Draft"],
    ];
    pods.forEach(([code, month, name], i) => {
      const wins = name.includes("ECL Set") ? 3 : Math.floor(this.random() * 4);
      this.push(code, "PodDraft", Date.UTC(this.year, month, 10 + i, 23), {
        wins,
        losses: 3 - wins,
        isTrophy: wins === 3,
        eventName: `${name} #${i + 1}`,
      });
    });
  }

  cube() {
    for (let i = 0; i < 9; i++) {
      const powered = i < 6;
      this.push(
        "CUBE",
        "PremierDraft",
        Date.UTC(this.year, 2 + i, 3, 21),
        this.result("PremierDraft"),
        powered ? "Cube - Powered" : "Cube - Planar",
      );
    }
    for (let i = 0; i < 3; i++) {
      this.push("PEASANT", "PodDraft", Date.UTC(this.year, 7 + i, 20, 23), { wins: 2, losses: 1, isTrophy: false });
    }
  }

  olderSets() {
    const throwbacks: [string, number][] = [
      ["STX", 6],
      ["DMU", 4],
      ["LTR", 3],
      ["MKM", 2],
    ];
    for (const [code, count] of throwbacks) {
      for (let i = 0; i < count; i++) {
        this.push(code, "QuickDraft", Date.UTC(this.year, 1 + i * 2, 14, 22), this.result("QuickDraft"));
      }
    }
  }

  private result(format: string): { wins: number; losses: number; isTrophy: boolean } {
    if (format === "TradDraft") {
      const wins = Math.min(3, Math.floor(this.random() * 4.6));
      return { wins, losses: 3 - wins, isTrophy: wins === 3 };
    }
    let wins = 0;
    let losses = 0;
    while (wins < 7 && losses < 3) {
      if (this.random() < 0.62) {
        wins += 1;
      } else {
        losses += 1;
      }
    }
    return { wins, losses, isTrophy: wins === 7 };
  }

  private push(
    setCode: string,
    format: string,
    at: number,
    outcome: { wins: number; losses: number; isTrophy: boolean; eventName?: string },
    expansion = setCode,
  ) {
    this.counter += 1;
    const month = new Date(at).getUTCMonth();
    const bo1 = format === "PremierDraft" || format === "QuickDraft";
    const pair = PAIRS[Math.floor(this.random() * PAIRS.length)];
    this.events.push({
      slug: this.slug,
      setCode,
      eventId: `demo-${this.counter}`,
      format,
      expansion,
      wins: outcome.wins,
      losses: outcome.losses,
      isTrophy: outcome.isTrophy,
      colors: this.random() < 0.15 ? `${pair}${"wubrg"[Math.floor(this.random() * 5)]}` : pair,
      startedAt: new Date(at).toISOString(),
      finishedAt: new Date(at + 90 * 60 * 1000).toISOString(),
      externalUrl: null,
      eventName: outcome.eventName ?? null,
      podEventSlug: null,
      endRank: bo1 ? RANKS[Math.min(RANKS.length - 1, Math.floor(month * 0.7 + this.random() * 3))] : null,
    });
  }

  private random(): number {
    this.seed = (this.seed * 1103515245 + 12345) % 2147483648;
    return this.seed / 2147483648;
  }
}
