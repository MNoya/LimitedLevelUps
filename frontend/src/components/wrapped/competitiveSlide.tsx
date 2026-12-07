import { Fragment, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { rarityFill } from "../Brand";
import { FORMAT_BUCKETS } from "../../data/format-buckets";
import { lcqCashPrize } from "../../data/utils";
import type { PlayerDraftEvent } from "../../types/leaderboard";
import type { WrappedContext } from "./context";
import { Tappable, isChampionshipInvite } from "./detail";
import { GlassLabel } from "./panels";
import { CONTENT_START_MS, SideStage, Stage, delay, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";

export function CompetitiveSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const competitive = competitiveOf(context);
  const title = <CompetitiveTitle competitive={competitive} />;
  const visual = <Pyramid competitive={competitive} wide={wide} />;
  if (wide) {
    return <SideStage title={title}>{visual}</SideStage>;
  }
  return (
    <Stage roomy title={title}>
      {visual}
    </Stage>
  );
}

export function hasCompetitive(context: WrappedContext): boolean {
  return competitiveOf(context).paths.length > 0;
}

interface CompetitiveStage {
  key: string;
  label: string;
  events: PlayerDraftEvent[];
  goal: boolean;
  won: number;
  value: ReactNode;
}

interface CompetitivePath {
  name: string;
  stages: CompetitiveStage[];
  reached: number;
}

interface Competitive {
  paths: CompetitivePath[];
  hero: { value: ReactNode; label?: string; gold: boolean };
  heroStage: string | null;
}

const GOLD = "#d9b45f";

function competitiveOf(context: WrappedContext): Competitive {
  const events = context.events;
  const stage = (key: string, label: string, filter: (event: PlayerDraftEvent) => boolean, goal = false) => {
    const matched = events.filter(filter);
    let won = 0;
    for (const event of matched) {
      won += event.isTrophy ? 1 : 0;
    }
    return { key, label, events: matched, goal, won, value: matched.length as ReactNode };
  };
  let prize = 0;
  for (const event of events) {
    prize += prizeDollars(lcqCashPrize(event));
  }
  const candidates: CompetitivePath[] = [
    {
      name: "Qualifier",
      reached: 0,
      stages: [
        stage("play-in", "Play-In", (event) => event.format.startsWith("QualifierPlayIn")),
        stage("day-1", "Day 1", (event) => event.format === "Qualifier_D1_Sealed"),
        stage("day-2", "Day 2", (event) => event.format === "Qualifier_D2_Sealed"),
        stage("invite", "Invite", isChampionshipInvite, true),
      ],
    },
    {
      name: "LCQ",
      reached: 0,
      stages: [
        stage("lcq-1", "Draft 1", (event) => FORMAT_BUCKETS[event.format] === "LCQ Draft 1"),
        stage("lcq-2", "Draft 2", (event) => FORMAT_BUCKETS[event.format] === "LCQ Draft 2"),
      ],
    },
    {
      name: "Arena Open",
      reached: 0,
      stages: [
        stage("open-1", "Day 1", (event) => isArenaOpenDay(event, "_D1")),
        stage("open-2", "Day 2", (event) => isArenaOpenDay(event, "_D2")),
      ],
    },
  ];
  const paths: CompetitivePath[] = [];
  for (const path of candidates) {
    let reached = 0;
    path.stages.forEach((candidate, i) => {
      if (candidate.events.length > 0) {
        reached = i + 1;
      }
    });
    if (reached > 0) {
      paths.push({ ...path, reached });
    }
  }
  const find = (key: string) => paths.flatMap((path) => path.stages).find((candidate) => candidate.key === key);
  const invites = find("invite")?.events.length ?? 0;
  const qualifierDay2 = find("day-2")?.events.length ?? 0;
  const openDay2 = find("open-2")?.events.length ?? 0;
  if (invites > 0) {
    return { paths, hero: { value: "QUALIFIED", gold: true }, heroStage: null };
  }
  if (prize > 0) {
    return {
      paths,
      hero: { value: <Dollars amount={prize} />, label: "won in Qualis", gold: true },
      heroStage: null,
    };
  }
  if (qualifierDay2 > 0 || openDay2 > 0) {
    return {
      paths,
      hero: { value: "DAY 2", label: qualifierDay2 > 0 ? "Qualifier Weekend" : "Arena Open", gold: false },
      heroStage: null,
    };
  }
  let total = 0;
  const played: CompetitiveStage[] = [];
  for (const path of paths) {
    for (const candidate of path.stages) {
      total += candidate.events.length;
      if (candidate.events.length > 0) {
        played.push(candidate);
      }
    }
  }
  return {
    paths,
    hero: { value: `${total}`, label: total === 1 ? "Qualifier event" : "Qualifier events", gold: false },
    heroStage: played.length === 1 ? played[0].key : null,
  };
}

function CompetitiveTitle({ competitive }: { competitive: Competitive }) {
  return (
    <HeroTitle
      eyebrow="Competitive Magic"
      value={competitive.hero.value}
      label={competitive.hero.label}
      color={competitive.hero.gold ? GOLD : "var(--w-num)"}
    />
  );
}

function Dollars({ amount }: { amount: number }) {
  return (
    <>
      <span className="text-[0.75em] mr-[0.08em]">$</span>
      {amount / 1000}
      <span className="text-[0.75em]">K</span>
    </>
  );
}

function isArenaOpenDay(event: PlayerDraftEvent, day: "_D1" | "_D2"): boolean {
  const isLcq = FORMAT_BUCKETS[event.format]?.startsWith("LCQ") ?? false;
  return !isLcq && event.format.startsWith("Open") && event.format.includes(day);
}

function prizeDollars(prize: string | null): number {
  return prize ? Number(prize.replace(/[^0-9]/g, "")) * 1000 : 0;
}

function stageDetail(path: CompetitivePath, stage: CompetitiveStage) {
  const keys = new Set(stage.events.map((event) => event.eventId));
  return {
    title: `${path.name} ${stage.label}`.toUpperCase(),
    filter: (event: PlayerDraftEvent) => keys.has(event.eventId),
  };
}

function Pyramid({ competitive, wide }: { competitive: Competitive; wide: boolean }) {
  const qualifier = competitive.paths.find((path) => path.name === "Qualifier");
  const others = competitive.paths.filter((path) => path !== qualifier);
  if (!qualifier) {
    return <SidePaths competitive={competitive} paths={others} wide={wide} roomy />;
  }
  const [playIn, day1, day2, invite] = qualifier.stages;
  const stacked = !wide && others.length > 1;
  const crowded = !wide && others.length > 0;
  const sided = wide && others.length > 0;
  const width = wide ? (sided ? 420 : 500) : stacked ? 270 : crowded ? 300 : 340;
  const heights = sided
    ? [156, 100, 100]
    : wide
      ? [180, 116, 116]
      : stacked
        ? [86, 64, 64]
        : crowded
          ? [100, 72, 72]
          : [134, 92, 92];
  const gap = wide ? 8 : 6;
  const total = heights[0] + heights[1] + heights[2] + 2 * gap;
  const halfAt = (y: number) => (width / 2) * (y / total);
  const tierTop = [0, heights[0] + gap, heights[0] + heights[1] + 2 * gap];
  const badge = wide ? 84 : stacked ? 44 : crowded ? 50 : 64;
  const tiers = [
    {
      key: "championship",
      kind: "championship" as const,
      reached: invite.events.length > 0,
      events: invite.events,
      title: "ARENA CHAMPIONSHIP",
      stats: [],
    },
    {
      key: "weekend",
      kind: "weekend" as const,
      reached: day1.events.length + day2.events.length > 0,
      events: [...day1.events, ...day2.events],
      title: "QUALIFIER WEEKEND",
      stats: [
        { value: day1.events.length, label: "Day 1", apart: false },
        { value: day2.events.length, label: "Day 2", apart: true },
      ].filter((stat) => stat.value > 0),
    },
    {
      key: "play-in",
      kind: "play-in" as const,
      reached: playIn.events.length > 0,
      events: playIn.events,
      title: "QUALIFIER PLAY-IN",
      stats: [
        { value: competitive.heroStage === playIn.key ? 0 : playIn.events.length, label: "Events", apart: false },
        { value: playIn.won, label: "Qualified", apart: true },
      ].filter((stat) => stat.value > 0),
    },
  ];
  const climbOrder = [2, 1, 0];
  return (
    <div
      className={`w-full flex items-center justify-center ${wide ? (sided ? "flex-row gap-14" : "flex-row gap-20") : crowded ? "flex-col gap-8" : "flex-col gap-6"}`}
    >
      <div className="relative shrink-0" style={{ width, height: total }}>
        {invite.events.length > 0 && (
          <span
            className="w-fade absolute flex flex-col items-center gap-1"
            style={{
              left: width / 2 + halfAt(heights[0] * 0.5) + (wide ? 4 : 2),
              top: heights[0] * 0.42,
              ...delay(CONTENT_START_MS + 2 * 160 + 200),
            }}
          >
            <span
              className={`font-display leading-none ${wide ? "text-[38px]" : "text-[26px]"}`}
              style={{ color: GOLD }}
            >
              {invite.events.length}
            </span>
            <span
              className={`font-display uppercase tracking-[0.08em] leading-none text-white ${wide ? "text-[16px]" : "text-[13px]"}`}
            >
              {invite.events.length === 1 ? "Invite" : "Invites"}
            </span>
          </span>
        )}
        {tiers.map((tier, i) => {
          const top = tierTop[i];
          const bottom = top + heights[i];
          const clip = `polygon(${width / 2 - halfAt(top)}px 0, ${width / 2 + halfAt(top)}px 0, ${width / 2 + halfAt(bottom)}px 100%, ${width / 2 - halfAt(bottom)}px 100%)`;
          const ms = CONTENT_START_MS + climbOrder.indexOf(i) * 160;
          const body = (
            <>
              <span
                className="absolute inset-0"
                style={{
                  clipPath: clip,
                  background: tier.reached
                    ? i === 0
                      ? `linear-gradient(180deg, ${GOLD}aa 0%, ${GOLD}33 100%)`
                      : "linear-gradient(180deg, rgba(64,110,210,0.75) 0%, rgba(40,70,160,0.45) 100%)"
                    : "rgba(255,255,255,0.05)",
                }}
              />
              <span
                className={`absolute inset-x-0 bottom-0 flex items-center justify-center ${i === 2 ? (wide ? "gap-9 pb-4" : "gap-6 pb-2.5") : wide ? "gap-5 pb-4" : "gap-3 pb-2.5"} ${i === 0 ? "flex-col !gap-1" : ""}`}
                style={{ top: i === 0 ? heights[0] * 0.34 : 0 }}
              >
                <PremierBadge kind={tier.kind} size={badge} dim={!tier.reached} />
                {tier.reached && tier.stats.length > 0 && (
                  <span className={`flex items-stretch ${wide ? "gap-5 mt-5" : "gap-3 mt-3"}`}>
                    {tier.stats.map((stat, s) => (
                      <span
                        key={stat.label}
                        className={`flex flex-col items-center justify-center gap-1 ${stat.apart && s > 0 ? (wide ? "pl-5 border-l border-white/35" : "pl-3 border-l border-white/35") : ""}`}
                      >
                        <span
                          className={`font-display leading-none text-white ${wide ? "text-[38px]" : "text-[28px]"} [text-shadow:0_1px_6px_rgba(0,0,0,0.5)]`}
                        >
                          {stat.value}
                        </span>
                        <span
                          className={`font-display uppercase tracking-[0.08em] leading-none text-white/85 ${wide ? "text-[16px]" : "text-[13px]"}`}
                        >
                          {stat.label}
                        </span>
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </>
          );
          const box = { top, height: heights[i], ...delay(ms) };
          return tier.reached ? (
            <Tappable
              key={tier.key}
              detail={eventsDetail(tier.title, tier.events)}
              className="w-fade absolute inset-x-0"
              style={box}
            >
              {body}
            </Tappable>
          ) : (
            <span key={tier.key} className="w-fade absolute inset-x-0" style={box}>
              {body}
            </span>
          );
        })}
      </div>
      {others.length > 0 && <SidePaths competitive={competitive} paths={others} wide={wide} roomy={false} />}
    </div>
  );
}

function eventsDetail(title: string, events: PlayerDraftEvent[]) {
  const keys = new Set(events.map((event) => event.eventId));
  return { title, filter: (event: PlayerDraftEvent) => keys.has(event.eventId) };
}

type BadgeKind = "play-in" | "weekend" | "championship";

function PremierBadge({ kind, size, dim }: { kind: BadgeKind; size: number; dim: boolean }) {
  const wider = kind === "championship";
  return (
    <img
      src={`/premier-badges/${kind}.webp`}
      alt=""
      draggable={false}
      className="shrink-0 object-contain"
      style={{
        height: size * 1.12,
        width: wider ? size * 1.25 : size,
        opacity: dim ? 0.35 : 1,
        filter: dim ? "grayscale(1)" : "drop-shadow(0 3px 8px rgba(0,0,0,0.5))",
      }}
    />
  );
}

function SidePaths({
  competitive,
  paths,
  wide,
  roomy,
}: {
  competitive: Competitive;
  paths: CompetitivePath[];
  wide: boolean;
  roomy: boolean;
}) {
  const width = wide ? (roomy ? 520 : 290) : roomy ? 340 : 300;
  return (
    <div
      className={`flex flex-col items-center ${wide ? (roomy ? "gap-10" : "w-[290px] shrink-0 gap-8") : "w-full gap-5"}`}
    >
      {paths.map((path, p) => (
        <div key={path.name} className="flex flex-col items-start gap-2" style={{ width }}>
          <span className="w-fade" style={delay(CONTENT_START_MS + 500 + p * 200)}>
            <GlassLabel>{path.name}</GlassLabel>
          </span>
          <Tickets competitive={competitive} path={path} wide={wide} startMs={CONTENT_START_MS + 500 + p * 200} />
        </div>
      ))}
    </div>
  );
}

interface SideProps {
  competitive: Competitive;
  path: CompetitivePath;
  wide: boolean;
  startMs: number;
}

function StageNumber({
  competitive,
  stage,
  size,
}: {
  competitive: Competitive;
  stage: CompetitiveStage;
  size: string;
}) {
  if (stage.events.length === 0 || competitive.heroStage === stage.key) {
    return null;
  }
  return (
    <span className={`font-display leading-none text-white [text-shadow:0_1px_6px_rgba(0,0,0,0.5)] ${size}`}>
      {stage.events.length}
    </span>
  );
}

function StageName({ stage, wide }: { stage: CompetitiveStage; wide: boolean }) {
  return (
    <span
      className={`font-display uppercase tracking-[0.08em] leading-none ${wide ? "text-[15px]" : "text-[13px]"} ${stage.events.length > 0 ? "text-white/90" : "text-white/35"}`}
    >
      {stage.label}
    </span>
  );
}

function StageTap({
  path,
  stage,
  className,
  style,
  children,
}: {
  path: CompetitivePath;
  stage: CompetitiveStage;
  className: string;
  style: CSSProperties;
  children: ReactNode;
}) {
  if (stage.events.length === 0) {
    return (
      <span className={className} style={style}>
        {children}
      </span>
    );
  }
  return (
    <Tappable detail={stageDetail(path, stage)} className={className} style={style}>
      {children}
    </Tappable>
  );
}

function Tickets({ competitive, path, wide, startMs }: SideProps) {
  const notch =
    "radial-gradient(circle at 0 50%, transparent 7px, #000 7.5px) left / 51% 100% no-repeat, radial-gradient(circle at 100% 50%, transparent 7px, #000 7.5px) right / 51% 100% no-repeat";
  return (
    <div className="w-full flex items-center gap-1.5">
      {path.stages.map((stage, i) => {
        const played = stage.events.length > 0;
        return (
          <Fragment key={stage.key}>
            {i > 0 && <ChevronRight size={wide ? 20 : 16} className="shrink-0 text-white/40" />}
            <StageTap
              path={path}
              stage={stage}
              className={`w-fade relative flex-1 min-w-0 flex flex-col items-center justify-center gap-1 ${wide ? "h-[92px]" : "h-[62px]"}`}
              style={delay(startMs + i * 140)}
            >
              <span
                className="absolute inset-0"
                style={{
                  WebkitMask: notch,
                  mask: notch,
                  borderRadius: 6,
                  background: played ? ticketFill(stage) : "rgba(255,255,255,0.06)",
                  opacity: played ? 0.72 : 1,
                }}
              />
              {played && <span className="absolute inset-y-2 left-[22%] border-l-2 border-dashed border-black/25" />}
              <span className="relative">
                <StageNumber competitive={competitive} stage={stage} size={wide ? "text-[30px]" : "text-[24px]"} />
              </span>
              <span className="relative">
                <StageName stage={stage} wide={wide} />
              </span>
            </StageTap>
          </Fragment>
        );
      })}
    </div>
  );
}

function ticketFill(stage: CompetitiveStage): string {
  if (stage.key === "lcq-1") {
    return rarityFill("rare");
  }
  if (stage.key === "lcq-2") {
    return rarityFill("mythic");
  }
  return TIMESHIFTED_FILL;
}

const TIMESHIFTED_FILL = "linear-gradient(to right, #652978 0%, #c09ac5 50%, #652978 100%)";
