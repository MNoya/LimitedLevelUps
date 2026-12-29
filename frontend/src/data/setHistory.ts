import type { SetSummary } from "../types/leaderboard";
import type { SetTiers } from "./setTiers";
import HISTORY from "./setHistory.json";

export interface HistoricSet {
  code: string;
  name: string;
  released: string;
  listing?: "masters" | "searchOnly";
}

export interface SetSearch {
  sets: SetSummary[];
  masters: SetSummary[];
  custom: SetSummary | null;
}

export const searchNonArenaSets = (query: string, arenaSets: SetSummary[]): SetSearch => {
  const arenaCodes = new Set(arenaSets.map((set) => set.code));
  const code = query.trim().toUpperCase();
  const text = query.trim().toLowerCase();
  const sets: SetSummary[] = [];
  const masters: SetSummary[] = [];
  for (const historic of HISTORIC_SETS) {
    if (arenaCodes.has(historic.code)) {
      continue;
    }
    const listed = text
      ? historic.code.startsWith(code) || historic.name.toLowerCase().includes(text)
      : historic.listing !== "searchOnly";
    if (listed) {
      const group = historic.listing === "masters" ? masters : sets;
      group.push(SUMMARY_BY_CODE.get(historic.code)!);
    }
  }
  const known = arenaCodes.has(code) || SUMMARY_BY_CODE.has(code);
  return { sets, masters, custom: CUSTOM_CODE.test(code) && !known ? customSet(code) : null };
};

export const nonArenaSet = (code: string): SetSummary => SUMMARY_BY_CODE.get(code) ?? customSet(code);

export const originalRelease = (set: SetSummary): string => SUMMARY_BY_CODE.get(set.code)?.startDate ?? set.startDate;

export const realSetCodes = (arenaSets: SetSummary[]): string[] => [
  ...new Set([...arenaSets, ...HISTORIC_SETS].map((set) => set.code)),
];

export const withPlacedNonArena = (arenaSets: SetSummary[], tiers: SetTiers): SetSummary[] => {
  const arenaCodes = new Set(arenaSets.map((set) => set.code));
  const nonArena = tiers.order.filter((code) => !arenaCodes.has(code));
  return [...arenaSets, ...nonArena.map(nonArenaSet)];
};

const summaryOf = ({ code, name, released }: HistoricSet): SetSummary => ({
  code,
  name,
  startDate: released,
  endDate: released,
  isActive: false,
});

const customSet = (code: string): SetSummary => ({
  code,
  name: code,
  startDate: "",
  endDate: "",
  isActive: false,
  custom: true,
});

const CUSTOM_CODE = /^[A-Z0-9]{3,5}$/;
const HISTORIC_SETS = HISTORY as HistoricSet[];
const SUMMARY_BY_CODE = new Map(HISTORIC_SETS.map((set) => [set.code, summaryOf(set)]));
