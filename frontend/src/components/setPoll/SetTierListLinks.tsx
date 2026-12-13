import { Link } from "react-router-dom";
import { ChevronRight, ListOrdered } from "lucide-react";
import { cn } from "../../lib/utils";

export function SetTierListButton({ path, className }: { path: string; className?: string }) {
  return (
    <Link
      to={path}
      aria-label="Open your Set Tier List"
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded border border-green font-display text-[15px] tracking-[0.12em] text-green no-underline transition-colors hover:bg-green/10 lg:h-11 lg:w-11 min-[1400px]:w-auto min-[1400px]:pl-4 min-[1400px]:pr-2.5 lg:text-[17px]",
        className,
      )}
    >
      <ListOrdered size={17} />
      <span className="hidden min-[1400px]:inline">ALL SETS</span>
      <ChevronRight size={18} className="-ml-1 hidden text-white min-[1400px]:block" />
    </Link>
  );
}
