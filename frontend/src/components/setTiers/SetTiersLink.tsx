import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useOwnPlayerSlug } from "../../auth/useOwnPlayerSlug";
import { topSets, usePlayerSetTiers } from "../../data/setTiers";
import { setTiersPath } from "../../data/setTiersMeta";
import { cn } from "../../lib/utils";
import { SetGlyph } from "../Brand";

export function SetTiersLink({ slug, className }: { slug: string; className?: string }) {
  const own = useOwnPlayerSlug().slug === slug;
  const { data: tiers } = usePlayerSetTiers(slug);
  if (!tiers) {
    return null;
  }
  const top = topSets(tiers, TOP_COUNT);
  if (top.length === 0 && !own) {
    return null;
  }
  return (
    <Link
      to={setTiersPath(slug)}
      className={cn(
        "inline-flex items-center gap-2 border px-3 py-1.5 font-display text-[15px] tracking-[0.14em] transition-colors",
        top.length === 0
          ? "border-green bg-green/10 text-green hover:bg-green/20"
          : "border-border2 text-text hover:border-green hover:text-green",
        className,
      )}
    >
      {top.length === 0 ? "RANK YOUR SETS" : "SET TIER LIST"}
      {top.map((code) => (
        <SetGlyph key={code} code={code} size={18} />
      ))}
      <ChevronRight size={16} />
    </Link>
  );
}

const TOP_COUNT = 3;
