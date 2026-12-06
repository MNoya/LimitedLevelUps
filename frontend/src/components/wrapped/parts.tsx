import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { SetGlyph, Trophy } from "../Brand";
import { CLEAN_TROPHY_SPRITE, PixelFrame, SpriteStrip } from "../draftGames/trophy/SpriteStrip";

export function Stage({ title, roomy = false, children }: { title: ReactNode; roomy?: boolean; children: ReactNode }) {
  return (
    <div className="flex-1 flex flex-col items-center text-center">
      <div className="flex-[0.7] lg:flex-[0.3]" />
      <div className="flex flex-col items-center">{title}</div>
      <div className="flex-[0.8]" />
      <div
        className={`w-full max-w-[560px] lg:max-w-[min(560px,64vh)] flex flex-col ${roomy ? "gap-10 lg:gap-[clamp(16px,4.4vh,40px)]" : "gap-4"}`}
      >
        {children}
      </div>
      <div className="flex-[2]" />
    </div>
  );
}

export function SideStage({
  title,
  titleWidth = "30%",
  children,
}: {
  title: ReactNode;
  titleWidth?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex-1 flex items-center gap-12 text-center">
      <div className="shrink-0 flex flex-col items-center" style={{ width: titleWidth }}>
        {title}
      </div>
      <div className="flex-1 min-w-0 flex flex-col">{children}</div>
    </div>
  );
}

export function useWideFrame(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_FRAME_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(WIDE_FRAME_QUERY);
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

export function usePhoneView(): [boolean, () => void] {
  const phoneView = useSyncExternalStore(subscribePhoneView, readPhoneView);
  return [phoneView, togglePhoneView];
}

const PHONE_VIEW_KEY = "wrapped-phone-view";
const phoneViewListeners = new Set<() => void>();

function readPhoneView(): boolean {
  return window.localStorage.getItem(PHONE_VIEW_KEY) === "1";
}

function subscribePhoneView(listener: () => void): () => void {
  phoneViewListeners.add(listener);
  return () => phoneViewListeners.delete(listener);
}

function togglePhoneView() {
  window.localStorage.setItem(PHONE_VIEW_KEY, readPhoneView() ? "0" : "1");
  for (const listener of phoneViewListeners) {
    listener();
  }
}

const WIDE_FRAME_QUERY = "(min-width: 1024px)";

export function BigNumber({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`w-pop font-num font-bold leading-[0.9] text-[var(--w-big)] ${className ?? ""}`}>{children}</div>
  );
}

export function CountUp({
  value,
  durationMs = 1400,
  delayMs = 300,
}: {
  value: number;
  durationMs?: number;
  delayMs?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    let frame = 0;
    const start = performance.now() + delayMs;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / durationMs));
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = Math.round(value * eased).toLocaleString("en-US");
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs, delayMs]);
  return <span ref={ref}>0</span>;
}

export function MageTrophy({
  scale,
  animate = true,
  className,
}: {
  scale: number;
  animate?: boolean;
  className?: string;
}) {
  if (!animate) {
    return <PixelFrame sheet={CLEAN_TROPHY_SPRITE} scale={scale} className={className} />;
  }
  return (
    <SpriteStrip
      sheet={CLEAN_TROPHY_SPRITE}
      scale={scale}
      restMs={1800}
      className={`[image-rendering:pixelated] ${className ?? ""}`}
    />
  );
}

export function TileLabel({ children }: { children: ReactNode }) {
  return (
    <span className="font-display uppercase tracking-[0.18em] text-[12px] lg:text-[13px] text-muted">{children}</span>
  );
}

export function TrophyNote({ count }: { count: string | number }) {
  return (
    <span className="w-10 flex items-center justify-end gap-1 font-num text-[14px] lg:text-[16px] text-[var(--w-gold)]">
      {count}
      <Trophy size={12} />
    </span>
  );
}

export function SetLogo({
  code,
  className,
  style,
  glyphSize = 28,
}: {
  code: string;
  className?: string;
  style?: CSSProperties;
  glyphSize?: number;
}) {
  const src = setLogoSrc(code);
  if (!src) {
    return <SetGlyph code={code} size={glyphSize} className="text-[var(--w-num)]" />;
  }
  return <img src={src} alt={code} draggable={false} className={`object-contain ${className ?? ""}`} style={style} />;
}

export function setLogoSrc(code: string): string | null {
  return SET_LOGOS.has(code) ? `/set-logos/${code.toLowerCase()}.webp` : null;
}

const SET_LOGOS = new Set([
  "ECL",
  "TMT",
  "SOS",
  "MSH",
  "HOB",
  "FRA",
  "TRK",
  "MOM",
  "FDN",
  "EOE",
  "BLB",
  "DFT",
  "TLA",
  "DSK",
]);

export function SetLattice({
  codes,
  spotlight = false,
  dense = false,
  opacity,
  className,
}: {
  codes: string[];
  spotlight?: boolean;
  dense?: boolean;
  opacity?: number;
  className?: string;
}) {
  if (codes.length === 0) {
    return null;
  }
  const grid = dense ? DENSE_LATTICE : STORY_LATTICE;
  const rows = latticeRows(codes, grid.rows, grid.columns);
  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 overflow-hidden pointer-events-none [contain:strict] ${className ?? ""}`}
    >
      <div
        className={`absolute left-1/2 top-1/2 w-[170%] -translate-x-1/2 -translate-y-1/2 -rotate-[14deg] flex flex-col`}
        style={{ gap: grid.rowGap, opacity: opacity ?? (spotlight ? SPOTLIGHT_OPACITY : grid.opacity) }}
      >
        {rows.map((row, i) => (
          <div
            key={i}
            className="flex justify-center"
            style={{ gap: grid.columnGap, transform: i % 2 ? `translateX(${grid.offset}px)` : undefined }}
          >
            {row.map((code, j) => (
              <SetGlyph key={j} code={code} size={grid.size} className="text-white" />
            ))}
          </div>
        ))}
      </div>
      {spotlight && (
        <div className="absolute inset-0 bg-[radial-gradient(60%_42%_at_50%_45%,rgba(10,12,16,0.92),rgba(10,12,16,0.35)_70%,transparent)]" />
      )}
    </div>
  );
}

const SPOTLIGHT_OPACITY = 0.06;
const STORY_LATTICE = { size: 36, rows: 11, columns: 9, rowGap: 36, columnGap: 40, offset: 38, opacity: 0.04 };
const DENSE_LATTICE = { size: 18, rows: 24, columns: 18, rowGap: 14, columnGap: 16, offset: 17, opacity: 0.025 };

function latticeRows(codes: string[], rowCount: number, columnCount: number): string[][] {
  let seed = 11;
  const next = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const rows: string[][] = [];
  for (let row = 0; row < rowCount; row++) {
    const marks: string[] = [];
    for (let column = 0; column < columnCount; column++) {
      const above = rows[row - 1]?.[column];
      const left = marks[column - 1];
      let code = codes[Math.floor(next() * codes.length)];
      for (let tries = 0; tries < 4 && codes.length > 2 && (code === above || code === left); tries++) {
        code = codes[Math.floor(next() * codes.length)];
      }
      marks.push(code);
    }
    rows.push(marks);
  }
  return rows;
}

export function useArmed(style: CSSProperties | undefined): boolean {
  const waitMs = parseFloat(String(style?.animationDelay ?? "0")) + ENTRANCE_MS;
  const [armed, setArmed] = useState(waitMs <= ENTRANCE_MS);
  useEffect(() => {
    if (armed) {
      return;
    }
    const timer = setTimeout(() => setArmed(true), waitMs);
    return () => clearTimeout(timer);
  }, [armed, waitMs]);
  return armed;
}

const ENTRANCE_MS = 500;

export function PixelCrown({ scale }: { scale: number }) {
  return <PixelArt pixels={CROWN_PIXELS} colors={CROWN_COLORS} scale={scale} />;
}

const CROWN_PIXELS = [
  "..o....o....o..",
  ".oyo..oyo..oyo.",
  ".oyo..oyo..oyo.",
  ".oyyooyyyooyyo.",
  ".oyyyyyyyyyyyo.",
  ".oyryyybyyyryo.",
  ".oyyyyyyyyyyyo.",
  ".odddddddddddo.",
  "..ooooooooooo..",
];

const CROWN_COLORS: Record<string, string> = {
  o: "#3a2508",
  y: "#f6c95e",
  d: "#c08a2c",
  r: "#e0614f",
  b: "#5fb0ee",
};

export function PixelBox({ scale }: { scale: number }) {
  return <PixelArt pixels={BOX_PIXELS} colors={BOX_COLORS} scale={scale} />;
}

function PixelArt({ pixels, colors, scale }: { pixels: string[]; colors: Record<string, string>; scale: number }) {
  const cells: { x: number; y: number; fill: string }[] = [];
  pixels.forEach((row, y) => {
    [...row].forEach((pixel, x) => {
      const fill = colors[pixel];
      if (fill) {
        cells.push({ x, y, fill });
      }
    });
  });
  const width = pixels[0].length;
  const height = pixels.length;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width * scale}
      height={height * scale}
      shapeRendering="crispEdges"
      className="block shrink-0"
      aria-hidden
    >
      {cells.map((cell) => (
        <rect key={`${cell.x}-${cell.y}`} x={cell.x} y={cell.y} width={1} height={1} fill={cell.fill} />
      ))}
    </svg>
  );
}

const BOX_PIXELS = [
  "....ooooooooooooo.",
  "...ottttkktttttto.",
  "..ottttkkttttttso.",
  ".ottttkkttttttsso.",
  "oddddKKdddddddsso.",
  "offffkkffffffdsso.",
  "offffkkffffffdsso.",
  "offffkkffffffdsso.",
  "offffkkffffffdsso.",
  "offffffffffffdsso.",
  "offffffffffffdsso.",
  "offffffffffffdsso.",
  "offffffffffffdsso.",
  "offffffffffffdso..",
  "offffffffffffdo...",
  "oooooooooooooo....",
];

const BOX_COLORS: Record<string, string> = {
  o: "#3b2412",
  t: "#e9b979",
  f: "#c98a4b",
  s: "#9c6230",
  d: "#7d4c22",
  k: "#f4e2b8",
  K: "#c9b48a",
};

export const CONTENT_START_MS = 300;

export function delay(ms: number): CSSProperties {
  return { animationDelay: `${Math.round(ms)}ms` };
}

export function afterEntrances(node: HTMLElement, then: () => void): () => void {
  let stopped = false;
  const entrances = node
    .getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
  Promise.all(entrances.map((animation) => animation.finished.catch(() => undefined))).then(() => {
    if (!stopped) {
      then();
    }
  });
  return () => {
    stopped = true;
  };
}

export const STOP_TAP = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
};

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function spreadLabels(centers: number[], widths: number[], rowWidth: number, gap: number): number[] {
  const lefts = centers.map((center, i) =>
    Math.min(Math.max(0, center * rowWidth - widths[i] / 2), rowWidth - widths[i]),
  );
  for (let i = 1; i < lefts.length; i++) {
    lefts[i] = Math.max(lefts[i], lefts[i - 1] + widths[i - 1] + gap);
  }
  for (let i = lefts.length - 1; i >= 0; i--) {
    const limit = i === lefts.length - 1 ? rowWidth - widths[i] : lefts[i + 1] - gap - widths[i];
    lefts[i] = Math.max(0, Math.min(lefts[i], limit));
  }
  return lefts;
}

export function ordinalSuffix(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) {
    return "th";
  }
  const suffixes: Record<number, string> = { 1: "st", 2: "nd", 3: "rd" };
  return suffixes[n % 10] ?? "th";
}

export function dayLabel(iso: string): string {
  return parseDay(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function parseDay(day: string): Date {
  if (day.length > 10) {
    return new Date(day);
  }
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}
