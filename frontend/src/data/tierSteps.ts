import type { SetSummary } from "../types/leaderboard";
import type { Tier } from "./setPoll";

export type Step = 1 | 0 | -1;
export type Steps = Record<string, Step>;

export interface StepMarker {
  code: string;
  step: Step;
  tierLabel: string;
}

export type RowEntry = SetSummary | StepMarker;

export const STEPS: Step[] = [1, 0, -1];

export const isMarker = (entry: RowEntry): entry is StepMarker => "step" in entry;

export const isSplit = (codes: string[], steps: Steps | undefined): boolean =>
  steps !== undefined && codes.some((code) => code in steps);

export const stepOf = (code: string, steps: Steps | undefined): Step => steps?.[code] ?? 0;

export const inStepOrder = (codes: string[], steps: Steps | undefined): string[] =>
  isSplit(codes, steps) ? [...codes].sort((a, b) => stepOf(b, steps) - stepOf(a, steps)) : codes;

export const stepLabel = (tierLabel: string, step: Step): string => `${tierLabel}${STEP_SIGNS[step]}`;

export const markerLabel = ({ step, tierLabel }: StepMarker): string => (step === 0 ? tierLabel : STEP_SIGNS[step]);

export const rowWithMarkers = (tier: Tier, members: SetSummary[], steps: Steps | undefined): RowEntry[] => {
  if (!isSplit(codesOf(members), steps)) {
    return members;
  }
  const row: RowEntry[] = [];
  for (const step of STEPS) {
    row.push(markerOf(tier.label, step));
    row.push(...members.filter((set) => stepOf(set.code, steps) === step));
  }
  return row;
};

export const rowWithUsedMarkers = (tier: Tier, members: SetSummary[], steps: Steps | undefined): RowEntry[] => {
  const row = rowWithMarkers(tier, members, steps);
  const used = row.filter((entry, index) => !isMarker(entry) || (row[index + 1] && !isMarker(row[index + 1])));
  const markers = used.filter(isMarker);
  return markers.length === 1 && markers[0].step === 0 ? members : used;
};

export const markerFromCode = (code: string | undefined): StepMarker | null => {
  const match = code?.match(MARKER_CODE);
  return match ? markerOf(match[1], Number(match[2]) as Step) : null;
};

export interface DropSpot {
  before: string | null;
  after: string | null;
  step: Step;
}

export const dropSpot = (row: RowEntry[], code: string, index: number): DropSpot => {
  const others = row.filter((entry) => entry.code !== code);
  const at = Math.min(insideRow(row, index), others.length);
  let step: Step = 0;
  for (const entry of others.slice(0, at)) {
    if (isMarker(entry)) {
      step = entry.step;
    }
  }
  return { before: setCodeAt(others, at), after: setCodeAt(others, at - 1), step };
};

export const plainSpot = (row: RowEntry[], code: string): DropSpot => {
  const others = row.filter((entry) => entry.code !== code);
  const minus = others.findIndex((entry) => isMarker(entry) && entry.step === -1);
  return dropSpot(others, code, minus === -1 ? others.length : minus);
};

export const stepsWithMarkerAt = (row: RowEntry[], marker: StepMarker, index: number): Steps => {
  const others = row.filter((entry) => entry.code !== marker.code);
  others.splice(Math.min(insideRow(row, index), others.length), 0, marker);
  const steps: Steps = {};
  let step: Step = 1;
  for (const entry of others) {
    if (isMarker(entry)) {
      step = Math.min(step, entry.step) as Step;
    } else {
      steps[entry.code] = step;
    }
  }
  return steps;
};

export const insideRow = (row: RowEntry[], index: number): number => (row.some(isMarker) ? Math.max(1, index) : index);

const markerOf = (tierLabel: string, step: Step): StepMarker => ({ code: `${tierLabel}:${step}`, step, tierLabel });

const setCodeAt = (row: RowEntry[], index: number): string | null => {
  const entry = row[index];
  return entry && !isMarker(entry) ? entry.code : null;
};

const codesOf = (sets: SetSummary[]) => sets.map((set) => set.code);

const MARKER_CODE = /^([A-Z]):(-?[01])$/;
const STEP_SIGNS: Record<Step, string> = { 1: "+", 0: "", [-1]: "–" };
