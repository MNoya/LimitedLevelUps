import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { AAvatar, ALogo } from "../Brand";
import type { Tally } from "../../data/wrapped";
import type { PlayerIdentity } from "../../types/leaderboard";
import { WRAPPED_BACKDROP, WRAPPED_VARS } from "./look";
import { SetLattice, SetLogo } from "./parts";

const YEAR_HOLD_MS = 1100;
const FIRST_SET_MS = 350;
const SET_STEP_MS = 280;
const TITLE_AFTER_MS = 600;

type Slot = "T1" | "T2" | "T3" | "ML" | "MR" | "BL" | "BR";

const SLOT_PLACES: Record<Slot, string> = {
  T1: "col-start-1 row-start-1",
  T2: "col-start-2 row-start-1",
  T3: "col-start-3 row-start-1",
  ML: "col-start-1 row-start-2",
  MR: "col-start-3 row-start-2",
  BL: "col-start-1 row-start-3",
  BR: "col-start-3 row-start-3",
};

const SLOTS_BY_COUNT: Record<number, Slot[]> = {
  0: [],
  1: ["T2"],
  2: ["ML", "MR"],
  3: ["T1", "T2", "T3"],
  4: ["ML", "MR", "BL", "BR"],
  5: ["T1", "T2", "T3", "ML", "MR"],
  6: ["T1", "T3", "ML", "MR", "BL", "BR"],
  7: ["T1", "T2", "T3", "ML", "MR", "BL", "BR"],
};

export function WrappedIntro({
  year,
  identity,
  events,
  sets,
  backdropCodes,
  onDone,
}: {
  year: number;
  identity: PlayerIdentity | undefined;
  events: number | null;
  sets: Tally[];
  backdropCodes: string[];
  onDone: () => void;
}) {
  const [fontsReady, setFontsReady] = useState(false);
  const [held, setHeld] = useState(false);
  const [shown, setShown] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const ready = events !== null && identity !== undefined;
  const started = fontsReady && backdropCodes.length > 0;
  const yearSettled = skipped || (held && ready);
  const placed = backdropCodes.slice(0, 7);
  const played = new Set(sets.filter((tally) => tally.events > 0).map((tally) => tally.key));
  const slots = SLOTS_BY_COUNT[placed.length];
  const allShown = ready && (skipped || shown >= placed.length);
  const [titled, setTitled] = useState(false);

  useEffect(() => {
    let live = true;
    document.fonts.ready.then(() => live && setFontsReady(true));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!started) {
      return;
    }
    const timer = setTimeout(() => setHeld(true), YEAR_HOLD_MS);
    return () => clearTimeout(timer);
  }, [started]);

  useEffect(() => {
    if (!yearSettled || !ready || shown >= placed.length || skipped) {
      return;
    }
    const timer = setTimeout(() => setShown((count) => count + 1), shown === 0 ? FIRST_SET_MS : SET_STEP_MS);
    return () => clearTimeout(timer);
  }, [yearSettled, ready, shown, placed.length, skipped]);

  useEffect(() => {
    if (!allShown || titled) {
      return;
    }
    const timer = setTimeout(() => setTitled(true), skipped ? 0 : TITLE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [allShown, titled, skipped]);

  const advance = useCallback(() => {
    if (titled) {
      onDone();
    } else if (ready) {
      setSkipped(true);
    }
  }, [titled, ready, onDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        advance();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance]);

  const visible = skipped ? placed.length : shown;
  const counting = ready && yearSettled;
  const countMs = skipped ? 0 : Math.max(400, FIRST_SET_MS + (placed.length - 1) * SET_STEP_MS + 150);

  return (
    <div
      className={`wrapped-story w-rarity-foil ${started ? "w-shine-on" : ""} fixed inset-0 text-text flex flex-col items-center px-5 overflow-hidden select-none`}
      style={{ ...WRAPPED_VARS, background: WRAPPED_BACKDROP }}
      onClick={advance}
    >
      {started && <SetLattice codes={backdropCodes} spotlight className="w-fade" />}
      <div className="relative flex-1 w-full max-w-[440px] lg:max-w-[700px]">
        <div className="absolute inset-x-0 top-[42%] -translate-y-1/2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] grid-rows-[repeat(3,84px)] lg:grid-rows-[repeat(3,120px)] items-center justify-items-center gap-x-5 lg:gap-x-8 gap-y-3">
          {placed.map((code, i) => (
            <div
              key={code}
              className={`${SLOT_PLACES[slots[i]]} w-full h-full flex items-center justify-center transition-[opacity,transform] duration-500`}
              style={{
                opacity: i < visible ? (played.has(code) ? 1 : 0.28) : 0,
                filter: played.has(code) ? undefined : "grayscale(1)",
                transform: i < visible ? "none" : "translateY(6px) scale(0.92)",
              }}
            >
              <SetLogo
                code={code}
                glyphSize={34}
                className="max-h-[42px] lg:max-h-[64px] w-full max-w-[94px] lg:max-w-[150px]"
              />
            </div>
          ))}
          <div className="col-start-2 row-start-2 relative w-full h-full min-w-0">
            <div className="absolute inset-0 flex items-center justify-center">
              <div
                className={`relative font-display leading-none tracking-[0.02em] w-fill text-[176px] lg:text-[268px] whitespace-nowrap [will-change:transform] [backface-visibility:hidden] transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)]`}
                style={{ transform: yearSettled ? "scale(0.48)" : "scale(1)", opacity: started ? 1 : 0 }}
              >
                {year}
                <span aria-hidden="true" className="w-year-white absolute inset-0">
                  {year}
                </span>
                <span aria-hidden="true" className="w-year-shine absolute inset-0">
                  {year}
                </span>
              </div>
            </div>
          </div>
          <div className="col-start-2 row-start-3 flex items-center justify-center">
            <div className="relative">
              <SweepCount
                value={counting ? (events ?? 0) : 0}
                durationMs={countMs}
                className={`block font-display leading-none text-[40px] lg:text-[60px] w-count-shine transition-opacity duration-500`}
                style={{ opacity: counting ? 1 : 0 }}
              />
              <div className="absolute top-full left-1/2 -translate-x-1/2 pt-1 flex flex-col items-center whitespace-nowrap">
                <div
                  className="flex flex-col items-center gap-3 transition-opacity duration-500"
                  style={{ opacity: counting ? 1 : 0 }}
                >
                  <span className="font-display uppercase tracking-[0.24em] text-[13px] lg:text-[15px] text-subtle">
                    Events
                  </span>
                  {identity && <AAvatar displayName={identity.displayName} avatarUrl={identity.avatarUrl} size={34} />}
                </div>
                <div
                  className="mt-12 font-display text-[34px] lg:text-[48px] leading-none tracking-[0.06em] text-[var(--w-num)] transition-opacity duration-700"
                  style={{ opacity: titled ? 1 : 0 }}
                >
                  YEAR IN REVIEW
                </div>
                <span
                  className="mt-12 text-[14px] text-subtle transition-opacity duration-700"
                  style={{ opacity: titled ? 1 : 0, transitionDelay: titled ? "900ms" : "0ms" }}
                >
                  <span className={`block ${titled ? "w-hint" : ""}`}>Tap to start</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="relative pb-6 flex items-center justify-center gap-2 text-[12px] text-muted opacity-60">
        <ALogo size={14} />
        limitedlevelups.com
      </div>
    </div>
  );
}

function SweepCount({
  value,
  durationMs,
  className,
  style,
}: {
  value: number;
  durationMs: number;
  className: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const current = useRef(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const from = current.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = durationMs === 0 ? 1 : Math.min(1, (now - start) / durationMs);
      const eased = (1 - Math.cos(Math.PI * progress)) / 2;
      current.current = Math.round(from + (value - from) * eased);
      element.textContent = current.current.toLocaleString("en-US");
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs]);
  return (
    <span ref={ref} className={className} style={style}>
      0
    </span>
  );
}
