import { createDevPresetStore } from "../lib/dev-preset-store";

export type SetPollPhase = "live" | "voting" | "results" | "locked";

export const SET_POLL_PHASES: { value: SetPollPhase; group: string; label: string }[] = [
  { value: "live", group: "Live", label: "Results after voting" },
  { value: "voting", group: "Forced", label: "Hide results" },
  { value: "results", group: "Forced", label: "Show results" },
  { value: "locked", group: "Forced", label: "Results locked" },
];

const phaseStore = createDevPresetStore<SetPollPhase>(
  "setPollPhase",
  SET_POLL_PHASES.map((phase) => phase.value),
  "live",
);

export const useSetPollPhase = phaseStore.useValue;
export const setSetPollPhase = phaseStore.set;

export function resultsVisible(phase: SetPollPhase, complete: boolean): boolean {
  if (phase === "results" || phase === "locked") {
    return true;
  }
  return phase === "live" && complete;
}

export const LOCKED_PREVIEW = { voters: 6, unlockAt: 10 };

