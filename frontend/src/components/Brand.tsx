import React from "react";
import { cubeBoardCode, CUBE_VARIANTS } from "../data/cubeVariants";
import { PAIRED_GLYPH_SEPARATOR } from "../data/podFormats";
import { cn } from "../lib/utils";

// LLU brand mark in /public so the public URL is deterministic across dev / prod
export const LLU_LOGO_SRC = `${import.meta.env.BASE_URL}llu-logo.svg`;

export function ALogo({ size = 32 }: { size?: number }) {
  const width = Math.round((size * LLU_LOGO_WIDTH) / LLU_LOGO_HEIGHT);
  return (
    <img
      src={LLU_LOGO_SRC}
      alt="Limited Level-Ups"
      width={width}
      height={size}
      style={{ height: size, width }}
      className="block shrink-0"
    />
  );
}

const LLU_LOGO_WIDTH = 1959;
const LLU_LOGO_HEIGHT = 1864;

// Wordmark — Bebas Neue "LIMITED LEVEL-UPS" + the section label. Mobile (`sm`)
// lays them on one row split by a vertical hairline; wider sizes stack the
// section label under the title so the brand stays narrow next to the nav.
export function AWordmark({
  size = "md",
  subtitle = "LEADERBOARD",
  subtitleShort,
}: {
  size?: "sm" | "md" | "lg";
  subtitle?: string;
  subtitleShort?: string;
}) {
  if (size === "sm") {
    return (
      <div
        className="flex min-w-0 flex-wrap items-center overflow-hidden font-display whitespace-nowrap"
        style={{ columnGap: 10, height: 18 }}
      >
        <span className="text-text leading-none" style={{ fontSize: 18, letterSpacing: "0.07em" }}>
          LIMITED LEVEL-UPS
        </span>
        <span className="flex h-full items-center" style={{ gap: 10 }}>
          <span className="bg-border2 shrink-0" style={{ width: 1, height: 16 }} />
          <span className="text-green leading-none" style={{ fontSize: 15, letterSpacing: "0.14em" }}>
            {subtitleShort ?? subtitle}
          </span>
        </span>
      </div>
    );
  }
  const title = size === "lg" ? 26 : 18;
  const sub = size === "lg" ? 14 : 10;
  return (
    <div className="flex flex-col font-display whitespace-nowrap" style={{ lineHeight: 0.95 }}>
      <span className="text-text" style={{ fontSize: title, letterSpacing: "0.09em" }}>
        LIMITED LEVEL-UPS
      </span>
      <span className="text-green" style={{ fontSize: sub, letterSpacing: "0.28em", marginTop: 4 }}>
        {subtitle}
      </span>
    </div>
  );
}

// Top-left / bottom-right chamfer, shared by anything drawn concentric with an avatar
export const AVATAR_CLIP = "polygon(8% 0, 100% 0, 100% 92%, 92% 100%, 0 100%, 0 8%)";

// Avatar with chamfered corners. When `avatarUrl` is null (the default at launch
// per spec §"Avatar plumbing"), falls back to two-letter initials.
export function AAvatar({
  displayName,
  avatarUrl,
  size = 36,
  green = false,
}: {
  displayName: string;
  avatarUrl?: string | null;
  size?: number | string;
  green?: boolean;
}) {
  const [failed, setFailed] = React.useState(false);
  const initials = displayName
    .split(/[\s\-_().]+/)
    .filter(Boolean)
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt={displayName}
        onError={() => setFailed(true)}
        className="block shrink-0 object-cover"
        style={{ width: size, height: size, clipPath: AVATAR_CLIP }}
      />
    );
  }
  return (
    <div
      className={cn(
        "bg-surface2 border flex items-center justify-center font-display tracking-[0.05em] shrink-0",
        green ? "border-green text-green" : "border-border2 text-text",
      )}
      style={{
        width: size,
        height: size,
        fontSize: `calc(${typeof size === "number" ? `${size}px` : size} * 0.45)`,
        clipPath: AVATAR_CLIP,
      }}
    >
      {initials}
    </div>
  );
}

// Trophy glyph — the marquee stat in this community (spec).
export function Trophy({ size = 12, color, className }: { size?: number; color?: string; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      style={color ? { color } : undefined}
      aria-hidden="true"
    >
      <path
        d="M4 2h8v3a4 4 0 0 1-8 0V2zm-2 1h2v2a4 4 0 0 1-2-2zm10 0h2a4 4 0 0 1-2 2V3zM6 9h4v2H9v2h2v1H5v-1h2v-2H6V9z"
        fill={color ?? "currentColor"}
      />
    </svg>
  );
}

// Round-pts — the spec's score is whole points in display.
export const fmtPts = (n: number) => Math.round(n).toLocaleString("en-US");

// Set keyrune glyph wrapper (uses keyrune.css from index.html).
// Reserves a square box of `size` so swapping codes doesn't reflow neighbours
const KEYRUNE_OVERRIDES: Record<string, string> = {
  CUBE: "pz1",
  PEASANT: "pz1",
  IPA: "inv",
  CHAOS: "mb2",
};

// Codes with no Keyrune glyph; "mask" recolors to currentColor, "image" keeps its own colors
type BespokeGlyph = { src: string; mode: "image" | "mask" };

const BESPOKE_GLYPHS: Record<string, BespokeGlyph> = {
  EVG: { src: LLU_LOGO_SRC, mode: "image" },
  MEMA: { src: `${import.meta.env.BASE_URL}set-symbols/mema.png`, mode: "mask" },
  FRC: { src: `${import.meta.env.BASE_URL}set-symbols/frc.svg`, mode: "mask" },
  TRK: { src: `${import.meta.env.BASE_URL}set-symbols/trk.png`, mode: "mask" },
  NAU: { src: `${import.meta.env.BASE_URL}set-symbols/nau.png`, mode: "mask" },
  SDS: { src: `${import.meta.env.BASE_URL}set-symbols/sds.svg`, mode: "mask" },
};

export function keyruneClass(code: string): string {
  return KEYRUNE_OVERRIDES[code] ?? code.toLowerCase();
}

// Cube boards borrow icons from both fonts, so each variant declares its own "<font>:<glyph>" spec.
// A season board takes the run's own icon: the set it ran under, or the plane a cube week drafted.
const CUBE_BOARD_GLYPHS: Record<string, string> = Object.fromEntries([
  ...CUBE_VARIANTS.map((v) => [cubeBoardCode(v.slug), v.glyph]),
  ...CUBE_VARIANTS.flatMap((v) =>
    (v.seasons ?? []).map((s) => [cubeBoardCode(s.code), s.glyph ?? `keyrune:${s.code.toLowerCase()}`]),
  ),
]);

// Mana icons ink out their whole em box where Keyrune set symbols keep padding, so they render a
// touch smaller to sit at the same visual weight in the square SetGlyph reserves.
const MANA_GLYPH_SCALE = 0.82;

// Icons for groupings that are not sets, in the same "<font>:<glyph>" form the cube registry uses
const NAMED_GLYPHS: Record<string, string> = {
  FLASHBACK: "mana:flashback",
  THE_LIST: "keyrune:pmtg1",
  PRAETORS: "mana:p",
};

export function glyphSpec(code: string): { className: string; scale: number } {
  const spec = NAMED_GLYPHS[code] ?? CUBE_BOARD_GLYPHS[code];
  if (spec === undefined) {
    return { className: `ss ss-${keyruneClass(code)}`, scale: 1 };
  }
  const [font, glyph] = spec.split(":");
  if (font === "mana") {
    return { className: `ms ms-${glyph}`, scale: MANA_GLYPH_SCALE };
  }
  return { className: `ss ss-${glyph}`, scale: 1 };
}

// Custom pod cube formats have no Keyrune glyph of their own; fall back to the generic cube symbol
// unless the code carries its own override or bespoke image.
export function setGlyphCode(set: { code: string; custom?: boolean; glyphCode?: string }): string {
  if (set.glyphCode) {
    return set.glyphCode;
  }
  if (set.custom && !(set.code in KEYRUNE_OVERRIDES) && !(set.code in BESPOKE_GLYPHS)) {
    return "CUBE";
  }
  return set.code;
}

export function podEventGlyphCode(event: { setCode: string; formatLabel: string | null }): string {
  return setGlyphCode({ code: event.setCode, custom: event.formatLabel != null });
}

export type Rarity = "common" | "uncommon" | "rare" | "mythic";

export function RaritySetGlyph({ code, rarity, size }: { code: string; rarity: Rarity; size: number }) {
  const isCommon = rarity === "common";
  const bespoke = BESPOKE_GLYPHS[code];
  if (bespoke) {
    return <BespokeGlyphMark glyph={bespoke} size={size} className="block shrink-0" fill={rarityFill(rarity)} />;
  }
  return (
    <i
      className={cn("ss", `ss-${keyruneClass(code)}`, !isCommon && `ss-${rarity} ss-grad`)}
      style={{ fontSize: size, color: isCommon ? "#fff" : undefined }}
    />
  );
}

export function hasBespokeGlyph(code: string): boolean {
  return code in BESPOKE_GLYPHS;
}

export function BespokeSetGlyph({ code, size, fill }: { code: string; size: number; fill: string }) {
  return <BespokeGlyphMark glyph={BESPOKE_GLYPHS[code]} size={size} className="block shrink-0" fill={fill} />;
}

export function SetGlyph({
  code,
  size = 18,
  className = "text-white",
}: {
  code: string;
  size?: number | string;
  className?: string;
}) {
  const pair = code.split(PAIRED_GLYPH_SEPARATOR);
  if (pair.length === 2 && typeof size === "number") {
    return <PairedSetGlyph codes={pair} size={size} className={className} />;
  }
  const glyph = glyphSpec(code);
  const fontSize = typeof size === "number" ? size * glyph.scale : `calc(${size} * ${glyph.scale})`;
  return (
    <span
      className="inline-flex items-center justify-center shrink-0 overflow-visible"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {BESPOKE_GLYPHS[code] ? (
        <BespokeGlyphMark glyph={BESPOKE_GLYPHS[code]} size={size} className={className} />
      ) : (
        <i className={`${glyph.className} ${className}`} style={{ fontSize, lineHeight: 1 }} />
      )}
    </span>
  );
}

function PairedSetGlyph({ codes, size, className }: { codes: string[]; size: number; className: string }) {
  const part = Math.round(size * 0.76);
  const front = Math.round(size * 0.3);
  return (
    <span
      className="relative inline-block shrink-0 overflow-visible"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span className="absolute" style={{ left: -Math.round(size * 0.12), top: -Math.round(size * 0.06) }}>
        <SetGlyph code={codes[0]} size={part} className={className} />
      </span>
      <span className="absolute" style={{ left: front, top: front + Math.round(size * 0.06) }}>
        <SetGlyph code={codes[1]} size={part} className={className} />
      </span>
    </span>
  );
}

export function SideBySideSetGlyphs({ code, size }: { code: string; size: number }) {
  return (
    <span className="inline-flex items-center gap-px shrink-0" aria-hidden="true">
      {code.split(PAIRED_GLYPH_SEPARATOR).map((part) => (
        <SetGlyph key={part} code={part} size={size} className="text-white shrink-0" />
      ))}
    </span>
  );
}

export function rarityFill(rarity: Rarity): string {
  const gradientStops: Record<Rarity, string | null> = {
    common: null,
    uncommon: "#5a6572 0%, #9e9e9e 50%, #5a6572 100%",
    rare: "#876a3b 0%, #dfbd6b 50%, #876a3b 100%",
    mythic: "#b21f0f 0%, #f38300 50%, #b21f0f 100%",
  };
  const stops = gradientStops[rarity];
  return stops ? `linear-gradient(to right, ${stops})` : "#fff";
}

function BespokeGlyphMark({
  glyph,
  size,
  className,
  fill = "currentColor",
}: {
  glyph: BespokeGlyph;
  size: number | string;
  className: string;
  fill?: string;
}) {
  if (glyph.mode === "image") {
    return <img src={glyph.src} alt="" style={{ width: size, height: size }} className="block object-contain" />;
  }
  return (
    <span
      className={className}
      style={{
        width: size,
        height: size,
        background: fill,
        WebkitMaskImage: `url(${glyph.src})`,
        maskImage: `url(${glyph.src})`,
        WebkitMaskSize: "contain",
        maskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
      }}
    />
  );
}
