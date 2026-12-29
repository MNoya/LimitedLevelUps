import { Diff } from "lucide-react";
import type { Tier } from "../../data/setPoll";
import { stepLabel } from "../../data/tierSteps";
import { cn } from "../../lib/utils";
import { Tooltip } from "../Tooltip";

export const SplitTierButton = ({ tier, split, onToggle }: { tier: Tier; split: boolean; onToggle: () => void }) => {
  const label = split
    ? `Join ${tier.label} into one tier`
    : `Split into ${stepLabel(tier.label, 1)}, ${tier.label} and ${stepLabel(tier.label, -1)}`;
  return (
    <span className="pointer-events-none absolute left-0 top-0 flex w-11 justify-end lg:w-24">
      <Tooltip label={label} side="right" className="text-[14px]">
        <button
          type="button"
          aria-label={label}
          aria-pressed={split}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          className="group pointer-events-auto flex size-7 items-start justify-end p-[3px] lg:size-8 lg:p-1"
        >
          <span
            className={cn(
              "flex size-4 items-center justify-center rounded-[3px] transition-colors lg:size-5",
              split ? "bg-bg text-text" : "bg-bg/20 text-bg/75 group-hover:bg-bg group-hover:text-text",
            )}
          >
            <Diff className="size-3 lg:size-3.5" strokeWidth={2.75} />
          </span>
        </button>
      </Tooltip>
    </span>
  );
};
