import { useState } from "react";
import { draftFormat } from "../../data/draftFormats";
import type { SetSummary } from "../../types/leaderboard";
import { MOUSE_HOVERS } from "../../lib/pointer";
import { Tooltip } from "../Tooltip";
import { FindableText } from "./FindableText";

export const SetNameTooltip = ({ set, disabled = false }: { set: SetSummary; disabled?: boolean }) => {
  const [open, setOpen] = useState(false);
  if (set.custom) {
    return null;
  }
  const format = draftFormat(set.code);
  if (!MOUSE_HOVERS) {
    return <FindableText text={set.name} />;
  }
  return (
    <Tooltip
      label={
        <span className="flex flex-col items-center gap-0.5">
          {set.name}
          {format ? <span className="text-[13px] text-subtle">{format}</span> : null}
        </span>
      }
      side="top"
      delayDuration={0}
      className="z-[80] text-[14px]"
      open={open && !disabled}
      onOpenChange={(next) => setOpen(next && !disabled)}
    >
      <span className="absolute inset-0">
        <FindableText text={set.name} />
      </span>
    </Tooltip>
  );
};
