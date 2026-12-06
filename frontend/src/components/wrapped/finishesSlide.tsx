import type { CSSProperties } from "react";
import { SetGlyph } from "../Brand";
import { setName, type SetFinish, type WrappedContext } from "./context";
import { Tappable, inSet, type DetailRequest } from "./detail";
import { GLASS_BOX, GlassLabel } from "./panels";
import { CONTENT_START_MS, SideStage, Stage, delay, ordinalSuffix, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";

export function topFinishesOf(context: WrappedContext): SetFinish[] {
  return context.finishes
    .filter((finish) => finish.rank <= TOP_FINISH_RANK)
    .sort((a, b) => a.rank - b.rank || b.players - a.players);
}

const TOP_FINISH_RANK = 100;
const FIRST_PLACE_TONE = "#e8752a";
const PODIUM_TONES = ["#d9b45f", "#b8c0cc", "#b07a4f"];
const BEYOND_PODIUM_TONE = "#5fae62";

export function FinishesSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const finishes = topFinishesOf(context);
  const best = finishes[0];
  const tone = podiumTone(best, 0);
  const title = (
    <span className="relative isolate flex flex-col items-center">
      <ConfettiBurst />
      <HeroTitle
        eyebrow="Best leaderboard finish"
        lead={<SetGlyph code={best.code} size={wide ? 84 : 56} className="text-[var(--w-num)]" />}
        value={
          <span className="w-medal" style={medalStyle(tone)}>
            {best.rank}
            <span className="text-[0.75em] uppercase">{ordinalSuffix(best.rank)}</span>
          </span>
        }
        label={setName(context, best.code)}
        color={tone}
      />
    </span>
  );
  const visual = <PodiumChart context={context} finishes={finishes} wide={wide} />;
  if (wide) {
    return <SideStage title={title}>{visual}</SideStage>;
  }
  return (
    <Stage roomy title={title}>
      {visual}
    </Stage>
  );
}

interface ChartProps {
  context: WrappedContext;
  finishes: SetFinish[];
  wide: boolean;
}

function PodiumChart({ context, finishes, wide }: ChartProps) {
  const podium = finishes.slice(0, 3);
  const rest = finishes.slice(3);
  const standing = podium.length === 1 ? podium : [podium[1], podium[0], ...podium.slice(2)];
  const heights = wide ? [280, 210, 160] : [190, 145, 110];
  const restMs = CONTENT_START_MS + podium.length * 140 + 300;
  return (
    <div className={`w-full flex flex-col items-center ${wide ? "gap-20" : "gap-16"}`}>
      <div className={`w-full flex items-end justify-center ${wide ? "gap-3" : "gap-2"}`}>
        {standing.map((finish) => {
          const place = podium.indexOf(finish);
          const blockMs = CONTENT_START_MS + (podium.length - 1 - place) * 140;
          const tone = podiumTone(finish, place);
          return (
            <Tappable
              key={finish.code}
              detail={finishDetail(context, finish)}
              className={`flex-1 ${wide ? "max-w-[190px]" : "max-w-[112px]"} flex flex-col items-center gap-2.5`}
              style={delay(blockMs)}
            >
              <span className="w-fade" style={delay(blockMs + 350)}>
                <SetGlyph code={finish.code} size={wide ? 44 : 32} className="text-[var(--w-num)]" />
              </span>
              <span
                className="w-grow-y relative w-full flex flex-col items-center pt-3 gap-1 border-t-2"
                style={{
                  height: heights[place],
                  borderColor: tone,
                  background: `linear-gradient(180deg, ${tone}59 0%, ${tone}14 100%)`,
                  ...delay(blockMs),
                }}
              >
                <span
                  className={`w-fade font-display leading-none ${wide ? "text-[64px]" : "text-[44px]"}`}
                  style={{ color: tone, ...delay(blockMs + 350) }}
                >
                  <RankMark rank={finish.rank} />
                </span>
              </span>
            </Tappable>
          );
        })}
      </div>
      {rest.length > 0 && (
        <div className="w-full flex flex-col items-center gap-3">
          <span className="w-fade" style={delay(restMs - 100)}>
            <GlassLabel>Also ranked</GlassLabel>
          </span>
          <div className="w-full flex flex-wrap justify-center gap-2">
            {rest.map((finish, i) => (
              <Tappable
                key={finish.code}
                detail={finishDetail(context, finish)}
                className={`w-rise ${GLASS_BOX} flex items-center gap-2.5 px-3.5 py-2.5`}
                style={delay(restMs + i * 90)}
              >
                <SetGlyph code={finish.code} size={wide ? 26 : 22} className="text-[var(--w-num)]" />
                <span
                  className={`font-display leading-none ${wide ? "text-[32px]" : "text-[28px]"}`}
                  style={{ color: BEYOND_PODIUM_TONE }}
                >
                  <RankMark rank={finish.rank} />
                </span>
              </Tappable>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ConfettiBurst() {
  const pieces = confettiPieces();
  return (
    <svg
      viewBox="0 0 360 300"
      className="absolute left-1/2 -top-10 w-[360px] h-[300px] -translate-x-1/2 -z-10 overflow-visible pointer-events-none"
    >
      {[0, 1, 2].map((wave) => (
        <g key={wave} className="w-confetti" style={delay(250 + wave * 260)}>
          {pieces
            .filter((piece) => piece.wave === wave)
            .map((piece, i) => (
              <rect
                key={i}
                x={piece.x}
                y={piece.y}
                width={piece.w}
                height={piece.h}
                rx={1}
                fill={piece.color}
                transform={`rotate(${piece.angle} ${piece.x + piece.w / 2} ${piece.y + piece.h / 2})`}
              />
            ))}
        </g>
      ))}
    </svg>
  );
}

interface ConfettiPiece {
  wave: number;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  color: string;
}

function confettiPieces(): ConfettiPiece[] {
  const colors = [FIRST_PLACE_TONE, ...PODIUM_TONES, "#f4f1e8"];
  const pieces: ConfettiPiece[] = [];
  let seed = 7;
  const next = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (let i = 0; i < 36; i++) {
    const narrow = next() > 0.5;
    pieces.push({
      wave: i % 3,
      x: next() * 350,
      y: next() * 90,
      w: narrow ? 4 : 7,
      h: narrow ? 11 : 7,
      angle: Math.round(next() * 180),
      color: colors[i % colors.length],
    });
  }
  return pieces;
}

function medalStyle(tone: string): CSSProperties {
  const [light, dark] = MEDAL_SHADES[tone];
  return {
    "--medal-light": light,
    "--medal-mid": tone,
    "--medal-dark": dark,
    "--medal-glow": `${tone}73`,
  } as CSSProperties;
}

const MEDAL_SHADES: Record<string, [string, string]> = {
  [FIRST_PLACE_TONE]: ["#ffd9b5", "#a8461a"],
  [PODIUM_TONES[0]]: ["#fff4c9", "#9c7a2c"],
  [PODIUM_TONES[1]]: ["#ffffff", "#7d8696"],
  [PODIUM_TONES[2]]: ["#f3cba4", "#7a4e2e"],
};

function RankMark({ rank }: { rank: number }) {
  return (
    <>
      <span className="text-[0.75em]">#</span>
      {rank}
    </>
  );
}

function finishDetail(context: WrappedContext, finish: SetFinish): DetailRequest {
  return { title: setName(context, finish.code).toUpperCase(), filter: inSet(finish.code), hide: ["sets"] };
}

function podiumTone(finish: SetFinish, place: number): string {
  return finish.rank === 1 ? FIRST_PLACE_TONE : PODIUM_TONES[place];
}
