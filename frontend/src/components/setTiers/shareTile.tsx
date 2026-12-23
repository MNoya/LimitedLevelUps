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
