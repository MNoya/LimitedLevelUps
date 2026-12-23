import { useState } from "react";
import type { SetSummary } from "../../types/leaderboard";
import { MOUSE_HOVERS } from "../../lib/pointer";
import { Tooltip } from "../Tooltip";

export const SetNameTooltip = ({ set, disabled = false }: { set: SetSummary; disabled?: boolean }) => {
  const [open, setOpen] = useState(false);
  if (set.custom) {
    return null;
  }
  if (!MOUSE_HOVERS) {
    return <span className="sr-only">{set.name}</span>;
  }
  return (
    <Tooltip
      label={set.name}
      side="top"
      delayDuration={0}
      className="z-[80] text-[14px]"
      open={open && !disabled}
      onOpenChange={(next) => setOpen(next && !disabled)}
    >
      <span className="absolute inset-0">
        <span className="sr-only">{set.name}</span>
      </span>
    </Tooltip>
  );
};
