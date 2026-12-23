import { logoBalance, logoCentering, setBrand, setLogoPath } from "../../data/setBrands";
import { cn } from "../../lib/utils";
import type { SetSummary } from "../../types/leaderboard";
import { medalStyle } from "../setPoll/parts";

export const MedalRank = ({ rank, className }: { rank: number; className: string }) => {
  const medal = medalStyle(rank);
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center font-display leading-none",
        medal ? "pr-1 text-bg" : "bg-surface2 text-subtle",
        className,
      )}
      style={medal}
    >
      {rank}
    </span>
  );
};

export const SetLogo = ({ set, loading }: { set: SetSummary; loading?: "lazy" }) => {
  const logo = setBrand(set.code)?.logo;
  if (!logo) {
    return (
      <span className="relative line-clamp-2 text-balance px-1 text-center font-display text-[length:var(--name-size)] leading-none tracking-[0.06em] text-text">
        {set.name}
      </span>
    );
  }
  const balance = logoBalance(logo, MAX_LOGO_GROWTH);
  const roomForShift = 1 + 2 * Math.abs(logo.centerY);
  return (
    <img
      src={setLogoPath(set.code)}
      alt={set.name}
      loading={loading}
      draggable={false}
      className="relative w-auto max-w-[min(100%,var(--logo-widest))] object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]"
      style={{
        aspectRatio: logo.aspect,
        height: `calc(min(var(--logo-base) * ${balance}, var(--logo-most) / ${roomForShift}) * ${logo.scale ?? 1})`,
        transform: logoCentering(logo),
      }}
    />
  );
};

const MAX_LOGO_GROWTH = 1.4;
