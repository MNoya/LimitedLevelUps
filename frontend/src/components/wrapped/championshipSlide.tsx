import type { CSSProperties, ReactNode } from "react";
import { SetGlyph } from "../Brand";
import type { ChampionshipRun } from "../../data/wrapped";
import { setName, type WrappedContext } from "./context";
import { EventLink, Tappable } from "./detail";
import { isChampionshipDraft } from "./extraSlides";
import {
  CONTENT_START_MS,
  PixelCrown,
  SetLogo,
  SideStage,
  Stage,
  delay,
  ordinalSuffix,
  setLogoSrc,
  useWideFrame,
} from "./parts";
import { HeroTitle } from "./revisedSlides";

export function ChampionshipSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const runs = context.pod?.championships ?? [];
  const won = runs.filter((run) => run.result === "champion");
  const title = won.length > 0 ? <ChampionTitle won={won} wide={wide} /> : <TopEightTitle runs={runs} />;
  const visual = <Banners context={context} runs={runs} wide={wide} />;
  if (wide) {
    return <SideStage title={title}>{visual}</SideStage>;
  }
  return (
    <Stage roomy title={title}>
      {visual}
    </Stage>
  );
}

function ChampionTitle({ won, wide }: { won: ChampionshipRun[]; wide: boolean }) {
  const single = won.length === 1;
  const logoClass = single
    ? "h-[84px] lg:h-[120px] w-[280px] lg:w-[400px]"
    : "h-[56px] lg:h-[84px] w-[150px] lg:w-[220px]";
  return (
    <>
      <span className="w-pop flex items-end justify-center gap-6" style={delay(100)}>
        {won.map((run) => (
          <span key={run.setCode} className="flex flex-col items-center gap-3">
            <PixelCrown scale={wide ? 6 : single ? 5 : 4} />
            <FoilLogo code={run.setCode} glyphSize={single ? 72 : 52} className={logoClass} />
          </span>
        ))}
      </span>
      <span
        className="w-rise mt-4 font-display uppercase tracking-[0.06em] leading-[0.9] text-[36px] lg:text-[48px]"
        style={{ color: GOLD, ...delay(350) }}
      >
        {single ? (
          `${won[0].label} Champion`
        ) : (
          <>
            {won.length}
            <span className="text-[0.75em]">X</span> {sharedLabelOf(won)} Champion
          </>
        )}
      </span>
    </>
  );
}

function FoilLogo({ code, glyphSize, className }: { code: string; glyphSize: number; className: string }) {
  const src = setLogoSrc(code);
  const mask = src ? { WebkitMaskImage: `url(${src})`, maskImage: `url(${src})` } : undefined;
  return (
    <span className="relative inline-flex">
      <SetLogo code={code} glyphSize={glyphSize} className={className} />
      {mask && <span className="w-foil" style={mask} />}
      {SPARKLES.map((sparkle, i) => (
        <span
          key={i}
          className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ left: `${sparkle.x}%`, top: `${sparkle.y}%` }}
        >
          <svg
            viewBox="-10 -10 20 20"
            width={sparkle.size * 2}
            height={sparkle.size * 2}
            className="w-twinkle block overflow-visible"
            style={{ filter: "drop-shadow(0 0 4px rgba(255,220,140,0.9))", ...delay(900 + sparkle.delayMs) }}
          >
            <path d={SPARKLE_PATH} fill="#fff6d8" />
          </svg>
        </span>
      ))}
    </span>
  );
}

const SPARKLE_PATH = "M 0 -10 L 2.2 -2.2 L 10 0 L 2.2 2.2 L 0 10 L -2.2 2.2 L -10 0 L -2.2 -2.2 Z";

const SPARKLES = [
  { x: -4, y: 20, size: 9, delayMs: 0 },
  { x: 96, y: 6, size: 12, delayMs: 700 },
  { x: 102, y: 72, size: 8, delayMs: 1300 },
  { x: 26, y: 96, size: 7, delayMs: 1800 },
  { x: 58, y: -6, size: 6, delayMs: 400 },
];

function TopEightTitle({ runs }: { runs: ChampionshipRun[] }) {
  const entries = runs.length;
  return (
    <HeroTitle
      eyebrow={`${sharedLabelOf(runs)} ${entries === 1 ? "Championship" : "Championships"}`.trim()}
      value={
        <>
          {entries} TOP 8{entries === 1 ? "" : <span className="text-[0.75em]">S</span>}
        </>
      }
    />
  );
}

const GOLD = "#d9b45f";
const SILVER = "#b8c0cc";
interface RunsProps {
  context: WrappedContext;
  runs: ChampionshipRun[];
  wide: boolean;
}

function Banners({ context, runs, wide }: RunsProps) {
  const ordered = [...runs].sort((a, b) => a.eventDate.localeCompare(b.eventDate));
  const bannerW = wide ? 120 : Math.min(84, Math.floor(340 / ordered.length) - 8);
  const bannerH = wide ? 250 : 196;
  return (
    <div className="w-full flex flex-col items-center">
      <span
        className="w-grow-x block h-[3px] w-full max-w-[600px] bg-white/30 rounded-full"
        style={delay(CONTENT_START_MS - 100)}
      />
      <div className="flex justify-center gap-3 lg:gap-5">
        {ordered.map((run, i) => {
          const tone = toneOf(run);
          const bannerMs = CONTENT_START_MS + i * 90;
          return (
            <RunLink
              key={run.setCode}
              context={context}
              run={run}
              className="flex flex-col items-center"
              style={delay(bannerMs)}
            >
              <span className="block w-[2px] h-[10px] bg-white/30" />
              <span
                className="w-drop relative flex flex-col items-center gap-2 pt-4 pb-9"
                style={{
                  width: bannerW,
                  height: bannerH,
                  clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 86%, 0 100%)",
                  background: tone
                    ? `linear-gradient(180deg, ${tone} 0%, ${tone}88 55%, ${tone}33 100%)`
                    : "linear-gradient(180deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.04) 100%)",
                  ...delay(bannerMs),
                }}
              >
                <SetGlyph code={run.setCode} size={wide ? 40 : 30} className={tone ? "text-[#1a1208]" : "text-white"} />
                <span
                  className={`font-display uppercase leading-[0.9] text-center ${wide ? "text-[30px]" : "text-[22px]"} ${tone ? "text-[#1a1208]" : "text-white"}`}
                >
                  {shortResult(run)}
                </span>
                {run.record && run.record !== "0-0" && (
                  <span className={`font-display text-[18px] leading-none ${tone ? "text-[#1a1208]" : "text-white"}`}>
                    {run.record}
                  </span>
                )}
              </span>
            </RunLink>
          );
        })}
      </div>
    </div>
  );
}

function RunLink({
  context,
  run,
  className,
  style,
  children,
}: {
  context: WrappedContext;
  run: ChampionshipRun;
  className: string;
  style: CSSProperties;
  children: ReactNode;
}) {
  const event = context.events.find((candidate) => candidate.podEventSlug === run.eventSlug);
  if (event) {
    return (
      <EventLink event={event} player={context.identity.displayName} className={className} style={style}>
        {children}
      </EventLink>
    );
  }
  return (
    <Tappable
      detail={{
        title: `${run.label === "Set" ? championshipSetName(context, run.setCode).toUpperCase() : run.label.toUpperCase()} CHAMPIONSHIP`,
        filter: isChampionshipDraft(run.setCode),
      }}
      className={className}
      style={style}
    >
      {children}
    </Tappable>
  );
}

function toneOf(run: ChampionshipRun): string | null {
  if (run.result === "champion") {
    return GOLD;
  }
  if (run.result === "finalist" || run.result === "pod-winner" || run.placement === 2) {
    return SILVER;
  }
  return null;
}

function shortResult(run: ChampionshipRun): ReactNode {
  if (run.result === "pod-winner") {
    return "POD WIN";
  }
  const place = run.result === "champion" ? 1 : run.result === "finalist" ? 2 : run.placement;
  if (!place) {
    return "-";
  }
  return (
    <>
      {place}
      <span className="text-[0.75em]">{ordinalSuffix(place).toUpperCase()}</span>
    </>
  );
}

function championshipSetName(context: WrappedContext, code: string): string {
  return context.allSets.find((set) => set.code === code)?.name ?? setName(context, code);
}

function sharedLabelOf(runs: ChampionshipRun[]): string {
  const labels = new Set(runs.map((run) => run.label));
  return labels.size === 1 ? runs[0].label : "";
}
