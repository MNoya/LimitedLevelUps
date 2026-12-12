import { TEXT_OUTLINE } from "../lib/text-styles";
import { cn } from "../lib/utils";
import { TREND_COLOR, trendGlyphStack, type TierCard } from "../data/tierList";

export function GradeTrendGlyphs({ card, className }: { card: TierCard; className?: string }) {
  if (!card.trend) {
    return null;
  }
  return (
    <span
      className={cn("absolute left-full top-1/2 flex -translate-y-1/2 flex-col items-center", TEXT_OUTLINE, className)}
      style={{ color: TREND_COLOR[card.trend] }}
    >
      {trendGlyphStack(card).map((char, i, stack) => (
        <span
          key={i}
          className={cn("text-[11px] leading-none", i > 0 && "-mt-[5px]")}
          style={{ zIndex: stack.length - i }}
        >
          {char}
        </span>
      ))}
    </span>
  );
}
