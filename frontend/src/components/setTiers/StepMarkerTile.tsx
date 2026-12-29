import type { KeyboardEvent, PointerEvent } from "react";
import { tierColor, type Tier } from "../../data/setPoll";
import { markerLabel, stepLabel, type StepMarker } from "../../data/tierSteps";
import { cn } from "../../lib/utils";
import { LIFTED_ATTR, TILE_ATTR } from "../setPoll/tierParts";

export const MARKER_SIZE = "h-[var(--tile-h)] w-[calc(var(--tile-h)*0.5)]";

export const StepMarkerTile = ({
  marker,
  tier,
  lifted = false,
  onPointerDown,
  onNudge,
}: {
  marker: StepMarker;
  tier: Tier;
  lifted?: boolean;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onNudge?: (places: -1 | 1) => void;
}) => {
  const tile = { [TILE_ATTR]: marker.code, ...(lifted ? { [LIFTED_ATTR]: "" } : {}) };
  if (!onPointerDown || !onNudge) {
    return (
      <span {...tile} className={cn(MARKER_SIZE, "relative shrink-0")}>
        <MarkerFace marker={marker} tier={tier} />
      </span>
    );
  }
  const nudge = (event: KeyboardEvent) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      onNudge(event.key === "ArrowLeft" ? -1 : 1);
    }
  };
  return (
    <button
      type="button"
      {...tile}
      aria-label={`Start of ${stepLabel(marker.tierLabel, marker.step)}. Use the arrow keys to move it`}
      onPointerDown={onPointerDown}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={nudge}
      className={cn(
        MARKER_SIZE,
        "relative shrink-0 cursor-grab touch-none select-none transition-[filter] lg:hover:brightness-150",
        lifted && "pointer-events-none absolute left-0 top-0 opacity-0",
      )}
    >
      <MarkerFace marker={marker} tier={tier} />
    </button>
  );
};

export const MarkerFace = ({ marker, tier }: { marker: StepMarker; tier: Tier }) => (
  <span
    className="absolute inset-0 flex items-center justify-center border-l-2 font-display leading-none"
    style={{
      fontSize: "max(16px, calc(var(--tile-h) * 0.5))",
      color: tierColor(tier),
      borderColor: tierColor(tier),
      backgroundColor: tierColor(tier, 0.2),
    }}
  >
    {markerLabel(marker)}
  </span>
);
