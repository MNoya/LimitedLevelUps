import type { CSSProperties } from "react";
import { cn } from "../../lib/utils";
import type { SetSummary } from "../../types/leaderboard";
import { SetGlyph } from "../Brand";

export function GlyphFace({
  set,
  glyphSize,
  codeStyle,
  className,
}: {
  set: SetSummary;
  glyphSize: number | string;
  codeStyle?: CSSProperties;
  className?: string;
}) {
  return (
    <span title={set.name} className={cn("flex flex-col items-center justify-center gap-0.5 bg-surface2", className)}>
      <SetGlyph code={set.glyphCode ?? set.code} size={glyphSize} />
      <span
        className="font-display text-[12px] leading-none tracking-[0.12em] text-text lg:text-[14px]"
        style={codeStyle}
      >
        {set.code}
      </span>
    </span>
  );
}

export const DIDNT_PLAY_CAPTION = (
  <>
    DIDN'T
    <br />
    PLAY
  </>
);
