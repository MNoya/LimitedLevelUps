import { GradeTrendGlyphs } from "./GradeTrendGlyphs";
import { TEXT_OUTLINE } from "../lib/text-styles";
import { cn } from "../lib/utils";
import { tierColor, type TierCard } from "../data/tierList";

type GradeItem = { caption: string; tier: string; trendCard?: TierCard };

export function GradeStrip({
  card,
  comparison,
  dataGrade,
  className,
}: {
  card: TierCard;
  comparison: boolean;
  dataGrade: string | null | undefined;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-evenly gap-x-3 px-2 pt-3.5", className)}>
      {cardGradeItems(card, comparison, dataGrade).map((item) => (
        <span key={item.caption} className="flex h-[18px] shrink-0 items-center gap-2 whitespace-nowrap">
          <span
            className={cn(
              "text-[12px] font-semibold uppercase leading-tight tracking-[0.03em] text-white",
              TEXT_OUTLINE,
            )}
          >
            {item.caption}
          </span>
          <span className={cn("relative flex items-center", item.trendCard && "mr-3")}>
            <span
              className={cn("font-display text-[18px] leading-none", TEXT_OUTLINE)}
              style={{ color: tierColor(item.tier) }}
            >
              {item.tier}
            </span>
            {item.trendCard && <GradeTrendGlyphs card={item.trendCard} className="ml-1" />}
          </span>
        </span>
      ))}
    </div>
  );
}

function cardGradeItems(card: TierCard, comparison: boolean, dataGrade: string | null | undefined): GradeItem[] {
  const graders = (card.graders ?? []).filter((grade) => grade.tier !== "TBD");
  const items: GradeItem[] = [];
  if (comparison && graders.length > 0) {
    for (const grade of graders) {
      items.push({ caption: grade.name, tier: grade.tier });
    }
  } else if (card.trend) {
    items.push({ caption: "Set review", tier: card.trend_from ?? card.tier });
    items.push({ caption: "Updated", tier: card.tier, trendCard: card });
  } else if (graders.some((grade) => grade.tier !== card.tier)) {
    for (const grade of graders) {
      items.push({ caption: grade.name, tier: grade.tier });
    }
  } else {
    items.push({ caption: "Set review", tier: card.tier });
  }
  if (dataGrade) {
    items.push({ caption: "17Lands", tier: dataGrade });
  }
  return items;
}
