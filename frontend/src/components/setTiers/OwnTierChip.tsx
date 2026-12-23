import { SKIP_TIER, tierOfVote } from "../../data/setPoll";
import { cn } from "../../lib/utils";
import { TierChip } from "../setPoll/parts";

export const OwnTierChip = ({ score, className }: { score: number; className: string }) => {
  const tier = tierOfVote(score);
  if (tier !== SKIP_TIER) {
    return <TierChip key={score} tier={tier} className={cn("animate-fadeIn", className)} />;
  }
  return (
    <span
      key={score}
      className={cn(
        "flex animate-fadeIn items-center justify-center bg-border2 font-display leading-none text-text",
        className,
      )}
    >
      –
    </span>
  );
};
