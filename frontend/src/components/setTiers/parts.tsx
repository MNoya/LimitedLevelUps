import type { CSSProperties } from "react";
import { cn } from "../../lib/utils";
import type { SetSummary } from "../../types/leaderboard";
import { SetGlyph, setGlyphCode } from "../Brand";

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
    <span className={cn("flex flex-col items-center justify-center gap-0.5 bg-surface2", className)}>
      {hasSetSymbol(set) ? <SetGlyph code={setGlyphCode(set)} size={glyphSize} /> : null}
      <span
        className="font-display text-[12px] leading-none tracking-[0.12em] text-text lg:text-[14px]"
        style={codeStyle}
      >
        {set.code}
      </span>
    </span>
  );
}

export const hasSetSymbol = (set: SetSummary) => !set.custom || setGlyphCode(set) === set.code;

export const DIDNT_PLAY_CAPTION = (
  <>
    DIDN'T
    <br />
    PLAY
  </>
);
