export const DAY_MS = 86400000;
const TUESDAY = 2;

export const SEASON_WHITE = "#e6ecf5";

export const SET_TONES: Record<string, string> = {
  ECL: "#c792df",
  TMT: "#7fd36e",
  SOS: "#c9d65a",
  MSH: "#e0614f",
  HOB: "#e0b24f",
  FRA: "#5fb0ee",
  TRK: "#b8c4d6",
};

export interface Week {
  start: number;
  end: number;
}

export function releaseWeeks(year: number, days: number): Week[] {
  const firstTuesday = (TUESDAY - new Date(year, 0, 1).getDay() + 7) % 7;
  const weeks: Week[] = [];
  if (firstTuesday > 0) {
    weeks.push({ start: 0, end: Math.min(days, firstTuesday) });
  }
  for (let start = firstTuesday; start < days; start += 7) {
    weeks.push({ start, end: Math.min(days, start + 7) });
  }
  return weeks;
}

export function weekIndexOf(weeks: Week[], iso: string | null, year: number): number | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  if (date.getFullYear() !== year) {
    return null;
  }
  const day = dayOfYear(date);
  for (let i = 0; i < weeks.length; i++) {
    if (day >= weeks[i].start && day < weeks[i].end) {
      return i;
    }
  }
  return null;
}

export function dayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 1).getTime();
  return Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - start) / DAY_MS);
}

export function axisDays(year: number): number {
  const now = new Date();
  if (now.getFullYear() !== year) {
    return 365;
  }
  return dayOfYear(now) + 1;
}

export function weeksElapsed(year: number): number {
  const start = new Date(year, 0, 1).getTime();
  const end = Math.min(Date.now(), new Date(year + 1, 0, 1).getTime());
  return Math.max(1, (end - start) / DAY_MS / 7);
}
