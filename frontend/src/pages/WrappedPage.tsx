import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { usePlayerIdentity, usePlayerProfiles, useSets, useYearDraftEvents } from "../data/hooks";
import { buildWrapped } from "../data/wrapped";
import { isRealSeasonSet, PLAYER_BASE } from "../data/utils";
import { ALogo } from "../components/Brand";
import { wrappedSlides, type SetFinish, type WrappedContext } from "../components/wrapped/WrappedSlides";
import type { PlayerDraftEvent, SetSummary } from "../types/leaderboard";

export function WrappedPage() {
  const { slug, year } = useParams();
  if (!year || !/^\d{4}$/.test(year)) {
    return <Navigate to={`/wrapped/${slug}/${new Date().getFullYear()}`} replace />;
  }
  return <WrappedYear slug={slug!} year={Number(year)} />;
}

function WrappedYear({ slug, year }: { slug: string; year: number }) {
  const identity = usePlayerIdentity(slug, true);
  const events = useYearDraftEvents(slug, year);
  const sets = useSets();
  const seasonCodes = useMemo(() => seasonSetsPlayed(sets.data, events.data, year), [sets.data, events.data, year]);
  const profiles = usePlayerProfiles(slug, seasonCodes);
  const stats = useMemo(() => (events.data ? buildWrapped(events.data) : null), [events.data]);
  const finishes: SetFinish[] = [];
  for (const profile of profiles) {
    if (profile.data && profile.data.rank > 0) {
      finishes.push({ code: profile.data.setCode, rank: profile.data.rank, score: profile.data.score });
    }
  }
  const finishesKey = finishes.map((f) => `${f.code}${f.rank}`).join();

  const context = useMemo<WrappedContext | null>(() => {
    if (!identity.data || !stats || stats.events === 0 || !sets.data) {
      return null;
    }
    return { year, identity: identity.data, stats, sets: sets.data, finishes };
  }, [identity.data, stats, sets.data, finishesKey, year]);

  if (context) {
    return <WrappedStory key={`${slug}-${year}`} context={context} />;
  }
  const settled = identity.isFetched && events.isFetched && sets.isFetched;
  if (settled && (!identity.data || events.data?.length === 0)) {
    return <WrappedEmpty slug={slug} year={year} />;
  }
  return <WrappedLoading />;
}

const SLIDE_MS = 7000;
const TAP_MS = 220;

function WrappedStory({ context }: { context: WrappedContext }) {
  const slides = useMemo(() => wrappedSlides(context), [context]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [replay, setReplay] = useState(0);
  const pressedAt = useRef(0);
  const isFirst = index === 0;
  const isLast = index === slides.length - 1;

  const go = useCallback(
    (delta: number) => setIndex((current) => Math.min(slides.length - 1, Math.max(0, current + delta))),
    [slides.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        go(1);
      } else if (e.key === "ArrowLeft") {
        go(-1);
      } else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const onPointerDown = () => {
    pressedAt.current = Date.now();
    setPaused(true);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    setPaused(false);
    if (Date.now() - pressedAt.current > TAP_MS) {
      return;
    }
    const bounds = e.currentTarget.getBoundingClientRect();
    go(e.clientX - bounds.left < bounds.width / 3 ? -1 : 1);
  };
  const restart = () => {
    setIndex(0);
    setReplay((r) => r + 1);
  };

  const slide = slides[index];
  const profileHref = `${PLAYER_BASE}/${context.identity.slug}`;
  return (
    <div className="fixed inset-0 bg-black flex items-center justify-center select-none overflow-hidden">
      <div className="hidden md:block absolute inset-0 scale-125 opacity-70">
        <Backdrop tones={slide.tones} />
      </div>
      <div className="relative flex items-center md:gap-8 w-full h-full md:w-auto md:h-auto">
        <StepButton label="Previous" hidden={isFirst} onClick={() => go(-1)}>
          <ChevronLeft size={26} />
        </StepButton>
        <div
          className="wrapped-story relative w-full h-full md:h-[min(92vh,860px)] md:w-auto md:aspect-[9/16] lg:h-auto lg:w-[min(82vw,1400px,calc(86vh*16/9))] lg:aspect-video overflow-hidden md:rounded-[28px] md:shadow-[0_30px_120px_rgba(0,0,0,0.7)] md:ring-1 md:ring-white/10 bg-bg text-text touch-none"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setPaused(false)}
        >
          <Backdrop tones={slide.tones} />
          <div className="absolute top-0 inset-x-0 z-20 px-3 pt-3 flex flex-col gap-3">
            <div className="flex gap-1">
              {slides.map((s, i) => (
                <div key={s.id} className="h-[3px] flex-1 rounded-full bg-white/25 overflow-hidden">
                  {i < index && <div className="h-full w-full bg-white" />}
                  {i === index && (
                    <div
                      key={`${index}-${replay}`}
                      className="wrapped-progress h-full bg-white"
                      style={{ animationDuration: `${SLIDE_MS}ms`, animationPlayState: paused ? "paused" : "running" }}
                      onAnimationEnd={() => !isLast && go(1)}
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 text-[13px]">
              <ALogo size={18} />
              <span className="font-display tracking-[0.08em] text-text">{context.year} WRAPPED</span>
              <span className="text-subtle truncate">{context.identity.displayName}</span>
              <Link
                to={profileHref}
                className="ml-auto p-1 text-subtle hover:text-text"
                aria-label="Close"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
              >
                <X size={20} />
              </Link>
            </div>
          </div>
          <div
            key={`${slide.id}-${replay}`}
            className="absolute inset-0 z-10 flex flex-col px-6 pt-24 pb-10 lg:px-[6%] lg:pt-24 lg:pb-[5%]"
          >
            {slide.render({ restart })}
          </div>
        </div>
        <StepButton label="Next" hidden={isLast} onClick={() => go(1)}>
          <ChevronRight size={26} />
        </StepButton>
      </div>
    </div>
  );
}

function StepButton({
  label,
  hidden,
  onClick,
  children,
}: {
  label: string;
  hidden: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`hidden md:flex w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white items-center justify-center transition-opacity ${hidden ? "opacity-0 pointer-events-none" : ""}`}
    >
      {children}
    </button>
  );
}

function Backdrop({ tones }: { tones: [string, string, string] }) {
  const blobs = [
    { tone: tones[0], className: "-top-[20%] -left-[30%] w-[110%] aspect-square", dx: "60px", dy: "40px" },
    { tone: tones[1], className: "top-[30%] -right-[40%] w-[100%] aspect-square", dx: "-50px", dy: "-60px" },
    { tone: tones[2], className: "-bottom-[30%] -left-[10%] w-[90%] aspect-square", dx: "40px", dy: "-40px" },
  ];
  return (
    <div className="wrapped-story absolute inset-0 overflow-hidden" aria-hidden="true">
      {blobs.map((blob, i) => (
        <div
          key={i}
          className={`w-blob absolute rounded-full opacity-40 blur-[80px] ${blob.className}`}
          style={{
            backgroundColor: blob.tone,
            animationDelay: `${-i * 4}s`,
            ["--w-dx" as string]: blob.dx,
            ["--w-dy" as string]: blob.dy,
          }}
        />
      ))}
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-black/60" />
    </div>
  );
}

function WrappedLoading() {
  return (
    <WrappedFrame>
      <div className="w-pop animate-pulse">
        <ALogo size={72} />
      </div>
    </WrappedFrame>
  );
}

function WrappedEmpty({ slug, year }: { slug: string; year: number }) {
  return (
    <WrappedFrame>
      <ALogo size={56} />
      <p className="text-[15px] text-subtle">No {year} events on record for this player</p>
      <Link to={`${PLAYER_BASE}/${slug}`} className="text-green text-[14px]">
        Open the profile
      </Link>
    </WrappedFrame>
  );
}

function WrappedFrame({ children }: { children: ReactNode }) {
  return (
    <div className="wrapped-story fixed inset-0 bg-bg text-text flex flex-col items-center justify-center gap-4 text-center px-6">
      {children}
    </div>
  );
}

function seasonSetsPlayed(
  sets: SetSummary[] | undefined,
  events: PlayerDraftEvent[] | undefined,
  year: number,
): string[] {
  if (!sets || !events) {
    return [];
  }
  const played = new Set(events.map((event) => event.setCode));
  const codes: string[] = [];
  for (const set of sets) {
    if (isRealSeasonSet(set) && set.startDate.startsWith(String(year)) && played.has(set.code)) {
      codes.push(set.code);
    }
  }
  return codes;
}
