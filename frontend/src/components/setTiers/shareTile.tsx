import { TIERS, tierColor } from "../../data/setPoll";
import { isMarker, markerLabel, type RowEntry } from "../../data/tierSteps";
import type { SetSummary } from "../../types/leaderboard";
import { GlyphFace } from "./parts";

export const renderSetShareTile = (set: SetSummary, height: number) => (
  <span key={set.code} className="relative shrink-0 border border-black/40" style={{ height, width: height }}>
    <GlyphFace
      set={set}
      glyphSize={Math.round(height * 0.46)}
      codeStyle={{ fontSize: Math.max(10, Math.round(height * 0.22)) }}
      className="absolute inset-0"
    />
  </span>
);

export const shareEntryWidth = (entry: RowEntry, height: number) => (isMarker(entry) ? height * 0.5 : height);

export const renderShareEntry = (entry: RowEntry, height: number) => {
  if (!isMarker(entry)) {
    return renderSetShareTile(entry, height);
  }
  const tier = TIERS.find((candidate) => candidate.label === entry.tierLabel)!;
  return (
    <span
      key={entry.code}
      className="flex shrink-0 items-center justify-center border-l-2 font-display leading-none"
      style={{
        height,
        width: shareEntryWidth(entry, height),
        fontSize: Math.round(height * 0.5),
        color: tierColor(tier),
        borderColor: tierColor(tier),
        backgroundColor: tierColor(tier, 0.2),
      }}
    >
      {markerLabel(entry)}
    </span>
  );
};
