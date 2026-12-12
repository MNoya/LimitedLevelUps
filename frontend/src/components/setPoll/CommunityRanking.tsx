import { memo, useState, type ReactNode } from "react";
import { CloudOff, Crown, Lock, RotateCw } from "lucide-react";
import type { CardImages } from "../../data/cardImages";
import {
  TIERS,
  scoreColor,
  tierOfScore,
  type CommunityResult,
  type Tier,
} from "../../data/setPoll";
import { cn } from "../../lib/utils";
import { MEDAL_COLOR } from "../p0p1/P0P1BallotScorecard";
import { Tooltip } from "../Tooltip";
import { SetGlyph } from "../Brand";
import { DiscordIcon } from "../BrandIcons";
import { ScoreNumber, SetArt, SetWordmark } from "./parts";

export const COMMUNITY_WIDTH = "lg:w-[54%] xl:w-[680px]";

export type CommunityNotice =
  | { kind: "locked"; voters: number; unlockAt: number }
  | { kind: "loading" }
  | { kind: "error"; onRetry: () => void };

export const CommunityColumn = memo(function CommunityColumn({
  results,
  voters,
  notice,
  onSignIn,
  images,
  className,
}: {
  results: CommunityResult[];
  voters: number | null;
  notice: CommunityNotice | null;
  onSignIn: (() => void) | null;
  images: CardImages;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "wrapped-story flex flex-col gap-2 [--logo-base:32px] sm:[--logo-base:38px] lg:shrink-0 lg:[--logo-base:50px]",
        COMMUNITY_WIDTH,
        className,
      )}
    >
      {onSignIn ? <SignInToSubmit onSignIn={onSignIn} /> : null}
      {notice ? (
        <GrayedRanking notice={notice} />
      ) : (
        <ol className="flex min-h-0 flex-1 flex-col gap-1 lg:gap-1.5">
          {results.map((result, index) => (
          <CompactRow
            key={result.set.code}
            result={result}
            rank={index + 1}
            images={images}
            />
          ))}
        </ol>
      )}
      <div className="flex items-center justify-end lg:hidden">
        {voters !== null ? (
          <span className="font-display text-[14px] tracking-[0.14em] text-subtle">{voters} VOTERS</span>
        ) : null}
      </div>
    </section>
  );
});

function SignInToSubmit({ onSignIn }: { onSignIn: () => void }) {
  return (
    <button
      type="button"
      onClick={onSignIn}
      className="flex shrink-0 items-center justify-center gap-3 rounded border border-[#5865F2] bg-[#5865F2] px-4 py-2.5 font-display text-[15px] tracking-[0.12em] text-white transition-[filter] hover:brightness-110 lg:text-[17px]"
    >
      <DiscordIcon size={20} />
      SIGN IN WITH DISCORD TO COUNT YOUR VOTE
    </button>
  );
}

function GrayedRanking({ notice }: { notice: CommunityNotice }) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ol
        aria-hidden
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-1 opacity-40 grayscale lg:gap-1.5",
          notice.kind === "loading" && "animate-pulse",
        )}
      >
        {GRAYED_ROWS.map((rank) => (
          <li
            key={rank}
            className={cn(
              "flex min-h-[44px] flex-1 items-stretch overflow-hidden border border-border2 bg-surface lg:min-h-0",
              rank === 1 && "lg:flex-none lg:basis-[calc((100%-17px)/6)]",
            )}
          >
            <RankBlock rank={rank} />
            <span className="m-auto h-3 w-1/3 rounded-sm bg-white/10" />
          </li>
        ))}
      </ol>
      {notice.kind === "loading" ? null : (
        <div className="absolute inset-0 flex items-center justify-center p-4">
          <div className="flex w-full max-w-[420px] flex-col items-center gap-3 rounded-md border border-border2 bg-bg/90 px-6 py-5 text-center shadow-lg shadow-black/60">
            {notice.kind === "locked" ? <LockedCard {...notice} /> : <FailedCard onRetry={notice.onRetry} />}
          </div>
        </div>
      )}
    </div>
  );
}

function LockedCard({ voters, unlockAt }: { voters: number; unlockAt: number }) {
  const progress = Math.min(voters / unlockAt, 1);
  return (
    <>
      <Lock size={26} className="text-subtle" />
      <span className="font-display text-[22px] leading-none tracking-[0.1em] text-text lg:whitespace-nowrap lg:text-[26px]">
        RESULTS UNLOCK AT {unlockAt} VOTES
      </span>
      <span className="h-2 w-full overflow-hidden rounded-full bg-white/10">
        <span className="block h-full bg-green" style={{ width: `${progress * 100}%` }} />
      </span>
      <span className="font-num text-[14px] text-subtle">
        {voters} / {unlockAt}
      </span>
    </>
  );
}

function FailedCard({ onRetry }: { onRetry: () => void }) {
  return (
    <>
      <CloudOff size={26} className="text-subtle" />
      <span className="font-display text-[22px] leading-none tracking-[0.1em] text-text lg:text-[26px]">
        COMMUNITY RESULTS UNAVAILABLE
      </span>
      <button
        type="button"
        onClick={onRetry}
        className="flex h-9 items-center gap-2 rounded border border-border2 px-4 font-display text-[14px] tracking-[0.14em] text-text transition-colors hover:border-white/40"
      >
        <RotateCw size={14} />
        TRY AGAIN
      </button>
    </>
  );
}

const GRAYED_ROWS = [1, 2, 3, 4, 5, 6, 7];

function CompactRow({
  result,
  rank,
  images,
}: {
  result: CommunityResult;
  rank: number;
  images: CardImages;
}) {
  const tier = tierOfScore(result.average);
  const ownTier = result.ownScore ? tierOfScore(result.ownScore) : null;
  const champion = rank === 1;
  return (
    <li
      className={cn(
        "w-rise relative grid min-h-[44px] flex-1 grid-cols-[minmax(0,46fr)_minmax(0,24fr)_minmax(0,30fr)] overflow-hidden border bg-surface lg:min-h-0 lg:grid-cols-[minmax(0,48fr)_minmax(0,22fr)_minmax(0,30fr)]",
        champion ? "border-gold/50" : "border-border2",
        champion && "lg:flex-none lg:basis-[calc((100%-17px)/6)] lg:[--logo-boost:1.15] lg:[--logo-fill:84]",
      )}
      style={{ animationDelay: `${rank * 60}ms`, boxShadow: champion ? CHAMPION_GLOW : undefined }}
    >
      <BlurredArt set={result.set} images={images} />
      <span className="relative flex min-w-0 items-stretch">
        <RankBlock rank={rank} />
        <span
          className={cn(
            "flex shrink-0 items-center justify-center",
            rank > 3 && "max-lg:ml-[var(--glyph-shift)] lg:translate-x-[var(--glyph-shift)]",
          )}
          style={{ width: GLYPH_BOX, ["--glyph-shift" as string]: `calc(${GLYPH_SIZE} * 0.24)` }}
        >
          <SetGlyph code={result.set.code} size={GLYPH_SIZE} className="text-white" />
        </span>
        <BalancedWordmark set={result.set} champion={champion} />
      </span>
      <span className="relative flex items-center border-x border-white/10 bg-black/30 px-2 sm:px-4">
        <TierHistogram counts={result.tierHistogram} />
      </span>
      <span className="relative flex items-center justify-center lg:[container-type:size]">
        <ScoreBlock tier={tier} average={result.average} ownTier={ownTier} />
      </span>
    </li>
  );
}

const CHAMPION_GLOW = `0 0 28px ${MEDAL_COLOR[1]}33`;

function RankBlock({ rank }: { rank: number }) {
  const medal = rank <= 3 ? MEDAL_COLOR[rank as 1 | 2 | 3] : null;
  const step = PODIUM_STEPS[Math.min(rank, PODIUM_STEPS.length) - 1];
  return (
    <span
      className={cn("relative flex shrink-0 flex-col items-center justify-center", step.width)}
      style={{
        clipPath: medal ? PODIUM_SLANT : undefined,
        background: medal ? `linear-gradient(115deg, ${medal}, ${medal}ee 50%, ${medal}99)` : "#1d2330",
      }}
    >
      <span className={cn("font-display leading-none", medal && "pr-1.5", step.size, medal ? "text-bg" : "text-subtle")}>
        <span className="relative">
          {rank === 1 ? (
            <Crown
              className="absolute bottom-full left-1/2 h-4 w-4 -translate-x-1/2 sm:h-5 sm:w-5"
              color="#0a0c10"
              fill="#0a0c10"
            />
          ) : null}
          {rank}
        </span>
      </span>
    </span>
  );
}

const PODIUM_SLANT = "polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%)";

const PODIUM_STEPS = [
  { width: "w-[40px] sm:w-[60px] lg:w-[76px]", size: "text-[30px] sm:text-[40px] lg:text-[48px]" },
  { width: "w-[36px] sm:w-[54px] lg:w-[68px]", size: "text-[26px] sm:text-[34px] lg:text-[40px]" },
  { width: "w-[32px] sm:w-[48px] lg:w-[60px]", size: "text-[24px] sm:text-[30px] lg:text-[34px]" },
  { width: "w-[28px] sm:w-[40px] lg:w-[48px]", size: "text-[20px] sm:text-[24px] lg:text-[28px]" },
];

function BlurredArt({ set, images }: { set: CommunityResult["set"]; images: CardImages }) {
  return (
    <>
      <SetArt set={set} images={images} className="absolute -inset-6 scale-110 blur-xl brightness-[0.4] saturate-150" />
      <span className="absolute inset-0 bg-black/20" />
    </>
  );
}

function BalancedWordmark({ set, champion }: { set: CommunityResult["set"]; champion: boolean }) {
  const balance = Math.min(Math.sqrt(TYPICAL_LOGO_ASPECT / set.logoAspect), MAX_LOGO_GROWTH);
  return (
    <span
      className={cn(
        "flex h-full min-w-0 flex-1 items-center justify-center px-1 [container-type:size]",
        champion && "lg:pr-[8px]",
      )}
    >
      <SetWordmark
        set={set}
        className="w-auto max-w-none max-lg:[scale:var(--phone-logo-scale)]"
        style={{
          ["--phone-logo-scale" as string]: set.phoneLogoScale ?? 1,
          height: `min(calc(var(--logo-base) * var(--logo-boost, 1) * ${balance}), 86cqh, calc(var(--logo-fill, 96) * ${1 / set.logoAspect} * 1cqw))`,
          transform: `translateY(${-(set.logoLift ?? 0) * 100}%)`,
        }}
      />
    </span>
  );
}

const TYPICAL_LOGO_ASPECT = 3;
const MAX_LOGO_GROWTH = 1.5;

const GLYPH_SIZE = "clamp(24px, 3.1vw, 50px)";
const GLYPH_BOX = `calc(${GLYPH_SIZE} * 1.3)`;

function ScoreBlock({ tier, average, ownTier }: { tier: Tier; average: number; ownTier: Tier | null }) {
  return (
    <span className="grid grid-cols-[auto_auto] items-center gap-x-2 gap-y-2 lg:gap-x-3 lg:gap-y-[min(10px,11cqh)]">
      <TierChip tier={tier} />
      <ScoreNumber score={average} className="text-right text-[28px] leading-none sm:text-[38px] lg:text-[min(52px,52cqh)]" />
      {ownTier ? (
        <>
          <span
            className="flex h-[18px] items-center justify-center font-display text-[14px] leading-none text-bg lg:h-[min(22px,22cqh)] lg:text-[min(17px,17cqh)]"
            style={{ backgroundColor: scoreColor(ownTier.score) }}
          >
            {ownTier.label}
          </span>
          <span className="flex h-[18px] items-center justify-center border border-white/20 font-display text-[12px] leading-none tracking-[0.18em] text-subtle lg:h-[min(22px,22cqh)] lg:text-[min(14px,14cqh)]">
            YOU
          </span>
        </>
      ) : null}
    </span>
  );
}

function TierChip({ tier }: { tier: Tier }) {
  const color = scoreColor(tier.score);
  return (
    <span
      className="flex h-7 w-7 shrink-0 items-center justify-center font-display text-[20px] text-bg sm:h-8 sm:w-8 sm:text-[22px] lg:h-[min(44px,44cqh)] lg:w-[min(44px,44cqh)] lg:text-[min(32px,32cqh)]"
      style={{ backgroundColor: color }}
    >
      {tier.label}
    </span>
  );
}

function TierHistogram({ counts }: { counts: number[] }) {
  const lowToHigh = [...TIERS].reverse();
  const peak = Math.max(...counts, 1);
  return (
    <span className="grid h-7 w-full grid-cols-6 gap-[2px] border-b border-white/40 sm:h-9 sm:gap-[3px]">
      {lowToHigh.map((tier) => (
        <GradeBar key={tier.label} tier={tier} count={counts[TIERS.indexOf(tier)]} peak={peak} />
      ))}
    </span>
  );
}

function GradeBar({ tier, count, peak }: { tier: Tier; count: number; peak: number }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip label={<GradeVotes tier={tier} count={count} />} side="top" delayDuration={0} open={open} onOpenChange={setOpen}>
      <span
        className={cn("flex h-full cursor-pointer items-end", open && "bg-white/10")}
        onClick={(event) => {
          event.preventDefault();
          setOpen(true);
        }}
      >
        {count > 0 ? (
          <span
            className={cn("w-full transition-[filter]", open && "brightness-125")}
            style={{ height: `${Math.max((count / peak) * 100, 6)}%`, backgroundColor: scoreColor(tier.score) }}
          />
        ) : null}
      </span>
    </Tooltip>
  );
}

function GradeVotes({ tier, count }: { tier: Tier; count: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="font-display text-[18px] leading-none" style={{ color: scoreColor(tier.score) }}>
        {tier.label}
      </span>
      <span className="font-num text-[13px] text-text">{count === 1 ? "1 vote" : `${count} votes`}</span>
    </span>
  );
}
