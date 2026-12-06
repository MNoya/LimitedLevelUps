import { AAvatar, SetGlyph } from "../Brand";
import type { PodRival } from "../../data/wrapped";
import type { PlayerDraftEvent } from "../../types/leaderboard";
import type { WrappedContext } from "./context";
import { EventLink, SectionLabel, Tappable, eventInstant, type DetailRequest } from "./detail";
import { GlassLabel, GlassStat } from "./panels";
import { CONTENT_START_MS, MageTrophy, PixelCrown, SideStage, Stage, delay, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";

export function PodsSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const pod = context.pod!;
  const pods = podEventsOf(context);
  let trophies = 0;
  for (const event of pods) {
    if (event.isTrophy) {
      trophies += 1;
    }
  }
  const title = <HeroTitle value={pods.length} label={pods.length === 1 ? "Pod draft" : "Pod drafts"} />;
  const factsMs = CONTENT_START_MS + Math.min(1200, pods.length * POD_STEP_MS) + 300;
  const rival = pod.rival && pod.rival.played >= 2 ? pod.rival : null;
  const grid = <PodGrid context={context} pods={pods} wide={wide} />;
  const facts = (
    <div className="w-full flex flex-col gap-8">
      <div className="w-full grid grid-cols-3 gap-1.5">
        <GlassStat
          valueFirst
          label="Record"
          value={`${pod.matchWins}-${pod.matchLosses}`}
          delayMs={factsMs}
          detail={{ title: "POD DRAFTS", filter: isPodDraft, hide: ["formats"] }}
        />
        <GlassStat
          valueFirst
          label={trophies === 1 ? "Trophy" : "Trophies"}
          value={trophies}
          delayMs={factsMs + 80}
          detail={{ title: "POD TROPHIES", filter: (event) => isPodDraft(event) && event.isTrophy, hide: ["formats"] }}
        />
        <GlassStat
          valueFirst
          label="Opponents"
          value={pod.opponents}
          delayMs={factsMs + 160}
          detail={opponentsDetail(pod.rivals)}
        />
      </div>
      {rival && <HeadToHead context={context} rival={rival} rivals={pod.rivals} delayMs={factsMs + 300} />}
    </div>
  );
  if (wide) {
    return (
      <SideStage
        title={
          <>
            {title}
            <div className="w-full mt-12">{facts}</div>
          </>
        }
      >
        {grid}
      </SideStage>
    );
  }
  return (
    <Stage roomy title={title}>
      {grid}
      {facts}
    </Stage>
  );
}

const POD_STEP_MS = 60;
const WIN_TONE = "#5fae62";
const MATCHES_PER_POD = 3;
const ROW_REVEAL_FROM = 40;
const ROW_FADE_MS = 350;
const TROPHY_FRAME_H = 15;
const TROPHY_FRAME_W = 13;
const MIN_GLYPH_CELL = 14;

function PodGrid({ context, pods, wide }: { context: WrappedContext; pods: PlayerDraftEvent[]; wide: boolean }) {
  const box = wide ? { w: 660, h: 440 } : { w: 360, h: 250 };
  const gap = 3;
  const trophyScale = (size: number) => Math.min(2, Math.max(1, Math.floor((size * 1.5) / TROPHY_FRAME_W)));
  const rowHeight = (size: number) => TROPHY_FRAME_H * trophyScale(size) + 4 + MATCHES_PER_POD * (size + gap) - gap;
  const fitCell = (columnCount: number) => {
    const rowCount = Math.ceil(pods.length / columnCount);
    let size = Math.min(wide ? 40 : 30, Math.floor(box.w / (columnCount * 1.5)));
    while (size > 4 && rowCount * rowHeight(size) + (rowCount - 1) * Math.round(size * 0.7) > box.h) {
      size -= 1;
    }
    return size;
  };
  let bestColumns = 1;
  for (let columnCount = 1; columnCount <= pods.length; columnCount++) {
    if (fitCell(columnCount) > fitCell(bestColumns)) {
      bestColumns = columnCount;
    }
  }
  const rows = Math.ceil(pods.length / bestColumns);
  const columns = Math.ceil(pods.length / rows);
  const cell = fitCell(columns);
  const scale = trophyScale(cell);
  const trophyBand = TROPHY_FRAME_H * scale + 4;
  const podGap = Math.round(cell * 0.5);
  const rowGap = Math.round(cell * 0.7);
  const rowH = rowHeight(cell);
  const width = columns * cell + (columns - 1) * podGap;
  const height = rows * rowH + (rows - 1) * rowGap;
  const stepMs = Math.min(POD_STEP_MS, 1200 / Math.max(1, pods.length));
  const byRow = pods.length > ROW_REVEAL_FROM;
  const revealMs = (i: number) => CONTENT_START_MS + (byRow ? Math.floor(i / columns) * (1200 / rows) : i * stepMs);
  const player = context.identity.displayName;
  const xOf = (i: number) => (i % columns) * (cell + podGap);
  const yOf = (i: number) => Math.floor(i / columns) * (rowH + rowGap);
  const percentX = (x: number) => `${(x / width) * 100}%`;
  const percentY = (y: number) => `${(y / height) * 100}%`;
  return (
    <div className="relative w-full mx-auto" style={{ maxWidth: width, aspectRatio: `${width} / ${height}` }}>
      {Array.from({ length: rows }, (_, row) => (
        <svg
          key={row}
          viewBox={`0 ${row * (rowH + rowGap)} ${width} ${rowH}`}
          className={`absolute inset-x-0 w-full ${byRow ? "w-fade" : ""}`}
          style={{
            top: percentY(row * (rowH + rowGap)),
            height: percentY(rowH),
            ...(byRow ? { ...delay(revealMs(row * columns)), animationDuration: `${ROW_FADE_MS}ms` } : {}),
          }}
        >
          {pods.slice(row * columns, (row + 1) * columns).map((event, offset) => {
            const i = row * columns + offset;
            return (
              <g
                key={event.eventId}
                className={byRow ? undefined : "w-cell"}
                style={
                  byRow ? undefined : { transformBox: "fill-box", transformOrigin: "center top", ...delay(revealMs(i)) }
                }
              >
                {matchMarks(event).map((won, m) => {
                  const y = yOf(i) + trophyBand + m * (cell + gap);
                  return won ? (
                    <rect key={m} x={xOf(i)} y={y} width={cell} height={cell} fill={WIN_TONE} />
                  ) : (
                    <rect
                      key={m}
                      x={xOf(i) + 0.75}
                      y={y + 0.75}
                      width={cell - 1.5}
                      height={cell - 1.5}
                      fill="none"
                      stroke="rgba(230,236,245,0.35)"
                      strokeWidth={1.5}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
      ))}
      {pods.map((event, i) => (
        <EventLink
          key={event.eventId}
          event={event}
          player={player}
          className="group absolute flex flex-col items-center"
          style={{ left: percentX(xOf(i)), top: percentY(yOf(i)), width: percentX(cell), height: percentY(rowH) }}
        >
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 pointer-events-none [@media(hover:hover)]:group-hover:bg-white/[0.12]"
            style={{ top: trophyBand }}
          />
          <span className="flex items-start justify-center" style={{ height: trophyBand }}>
            {event.isTrophy && (
              <span className="w-fade block" style={delay(revealMs(i) + (byRow ? ROW_FADE_MS : 250))}>
                {wonChampionship(context, event) ? (
                  <PixelCrown scale={scale} />
                ) : (
                  <MageTrophy scale={scale} animate={false} />
                )}
              </span>
            )}
          </span>
          {cell >= MIN_GLYPH_CELL && (
            <span
              className="w-fade flex items-center justify-center w-full aspect-square"
              style={delay(revealMs(i) + 200)}
            >
              <SetGlyph
                code={event.setCode}
                size={Math.round(cell * 0.62)}
                className={event.wins > 0 ? "text-white" : "text-white/70"}
              />
            </span>
          )}
        </EventLink>
      ))}
    </div>
  );
}

function HeadToHead({
  context,
  rival,
  rivals,
  delayMs,
}: {
  context: WrappedContext;
  rival: PodRival;
  rivals: PodRival[];
  delayMs: number;
}) {
  const you = { name: context.identity.displayName, avatarUrl: context.identity.avatarUrl };
  const them = { name: rival.name, avatarUrl: rival.avatarUrl };
  return (
    <Tappable detail={opponentsDetail(rivals)} className="w-rise flex flex-col gap-3" style={delay(delayMs)}>
      <span className="self-center">
        <GlassLabel>Head to head</GlassLabel>
      </span>
      <div className="relative py-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <span
          className="absolute inset-0 [clip-path:polygon(0_0,56%_0,44%_100%,0_100%)]"
          style={{ background: `linear-gradient(90deg, ${YOU_TONE}66 0%, ${YOU_TONE}00 60%)` }}
        />
        <span
          className="absolute inset-0 [clip-path:polygon(56%_0,100%_0,100%_100%,44%_100%)]"
          style={{ background: `linear-gradient(270deg, ${RIVAL_TONE}66 0%, ${RIVAL_TONE}00 60%)` }}
        />
        <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox="0 0 100 100">
          <line x1={56} y1={0} x2={44} y2={100} stroke="rgba(255,255,255,0.35)" strokeWidth={0.6} />
        </svg>
        <Fighter person={you} tone={YOU_TONE} />
        <span className="relative [text-shadow:0_2px_12px_rgba(0,0,0,0.9)]">
          <Score won={rival.won} lost={rival.lost} />
        </span>
        <Fighter person={them} tone={RIVAL_TONE} />
      </div>
    </Tappable>
  );
}

function opponentsDetail(rivals: PodRival[]): DetailRequest {
  const repeat = rivals.filter((rival) => rival.played > 1);
  return {
    title: "HEAD TO HEAD",
    filter: isPodDraft,
    hide: repeat.length > 0 ? ["formats", "sets", "colors", "events"] : ["formats"],
    extra: repeat.length > 0 ? <OpponentList rivals={repeat} /> : undefined,
  };
}

function OpponentList({ rivals }: { rivals: PodRival[] }) {
  return (
    <div className="flex flex-col">
      <SectionLabel>Opponents</SectionLabel>
      <div className="mt-2 flex flex-col">
        {rivals.map((rival) => (
          <div key={rival.key} className="flex items-center gap-3 py-2 border-b border-white/[0.07]">
            <AAvatar displayName={rival.name} avatarUrl={rival.avatarUrl} size={28} />
            <span className="flex-1 min-w-0 text-[14px] text-white truncate">{rival.name}</span>
            <span className={`font-display text-[20px] leading-none pt-[2px] ${recordTone(rival)}`}>
              {rival.won}-{rival.lost}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function recordTone(rival: PodRival): string {
  if (rival.won > rival.lost) {
    return "text-green";
  }
  if (rival.won < rival.lost) {
    return "text-[#e0614f]";
  }
  return "text-white";
}

const YOU_TONE = "#5fae62";
const RIVAL_TONE = "#e0614f";

interface Person {
  name: string;
  avatarUrl: string | null;
}

function Score({ won, lost }: { won: number; lost: number }) {
  return (
    <span className="flex items-center gap-2.5 font-display leading-none text-[44px] lg:text-[52px] text-[var(--w-num)]">
      <span>{won}</span>
      <span className="block w-[12px] h-[3px] bg-white/50" />
      <span>{lost}</span>
    </span>
  );
}

function Fighter({ person, tone }: { person: Person; tone: string }) {
  return (
    <span className="relative flex flex-col items-center gap-2.5 min-w-0">
      <Avatar person={person} size={56} ring={tone} />
      <span className="text-[14px] leading-none text-[var(--w-num)] truncate max-w-full">{person.name}</span>
    </span>
  );
}

function Avatar({ person, size, ring }: { person: Person; size: number; ring: string }) {
  return (
    <span className="shrink-0 rounded-full overflow-hidden" style={{ boxShadow: `0 0 0 2px ${ring}` }}>
      <AAvatar displayName={person.name} avatarUrl={person.avatarUrl} size={size} />
    </span>
  );
}

const isPodDraft = (event: PlayerDraftEvent) => event.format === "PodDraft";

function wonChampionship(context: WrappedContext, event: PlayerDraftEvent): boolean {
  const run = context.pod?.championships.find((candidate) => candidate.eventSlug === event.podEventSlug);
  return run?.result === "champion";
}

function podEventsOf(context: WrappedContext): PlayerDraftEvent[] {
  return context.events.filter(isPodDraft).sort((a, b) => (eventInstant(a) ?? "").localeCompare(eventInstant(b) ?? ""));
}

function matchMarks(event: PlayerDraftEvent): boolean[] {
  const marks: boolean[] = [];
  for (let i = 0; i < event.wins; i++) {
    marks.push(true);
  }
  for (let i = 0; i < event.losses; i++) {
    marks.push(false);
  }
  return marks;
}
