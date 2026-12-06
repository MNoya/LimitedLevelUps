import type { ReactNode } from "react";
import { Tappable, type DetailRequest } from "./detail";
import { MONTHS, delay, useArmed } from "./parts";
import { dayOfYear } from "./timeline";

export function ChartPanel({
  delayMs,
  onClick,
  children,
}: {
  delayMs: number;
  onClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  children: ReactNode;
}) {
  const armed = useArmed(delay(delayMs));
  return (
    <div
      role="button"
      tabIndex={0}
      className={`${armed ? "" : "pointer-events-none"} w-rise relative w-full max-w-[560px] px-1 pt-2 text-left cursor-pointer`}
      style={delay(delayMs)}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

export function GlassStat({
  label,
  value,
  delayMs,
  detail,
  valueFirst = false,
}: {
  label: string;
  value: ReactNode;
  delayMs: number;
  detail: DetailRequest;
  valueFirst?: boolean;
}) {
  const order = valueFirst ? "flex-col-reverse pt-3 pb-2.5" : "flex-col pt-2.5 pb-3";
  return (
    <Tappable
      detail={detail}
      className={`w-rise ${GLASS_BOX} px-2 ${order} flex items-center gap-1.5`}
      style={delay(delayMs)}
    >
      <GlassLabel>{label}</GlassLabel>
      <span className="font-display text-[30px] lg:text-[36px] leading-none text-[var(--w-num)] whitespace-nowrap">
        {value}
      </span>
    </Tappable>
  );
}

export function Gauge({
  fill,
  label,
  tone = "var(--w-accent)",
  delayMs,
  children,
}: {
  fill: number;
  label: string;
  tone?: string;
  delayMs: number;
  children: ReactNode;
}) {
  const circumference = 2 * Math.PI * GAUGE_RADIUS;
  return (
    <div className="w-rise flex flex-col items-center gap-2.5" style={delay(delayMs)}>
      <span className="relative w-[88px] h-[88px] flex flex-col items-center justify-center">
        <svg viewBox="0 0 40 40" className="absolute inset-0 w-full h-full -rotate-90 overflow-visible">
          <circle
            cx="20"
            cy="20"
            r={GAUGE_RADIUS}
            fill="rgba(0,0,0,0.35)"
            stroke="rgba(230,236,245,0.1)"
            strokeWidth="3.5"
          />
          <circle
            cx="20"
            cy="20"
            r={GAUGE_RADIUS}
            fill="none"
            stroke={tone}
            strokeWidth="3.5"
            strokeLinecap="round"
            className="w-gauge"
            style={{
              strokeDasharray: `${fill * circumference} ${circumference}`,
              filter: `drop-shadow(0 0 3px ${tone})`,
              ...delay(delayMs + 200),
            }}
          />
        </svg>
        <span className="relative flex flex-col items-center">{children}</span>
      </span>
      <GlassLabel>{label}</GlassLabel>
    </div>
  );
}

const GAUGE_RADIUS = 17;

export function Percent({ value }: { value: number }) {
  return (
    <>
      {value}
      <Unit>%</Unit>
    </>
  );
}

export function Unit({ children }: { children: ReactNode }) {
  return <span className="text-[0.75em] ml-px">{children}</span>;
}

export const GLASS_BOX =
  "w-chamfer border border-white/[0.1] bg-[linear-gradient(160deg,rgba(255,255,255,0.08)_0%,rgba(255,255,255,0.015)_70%,rgba(255,255,255,0)_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] [--w-chamfer-line:rgba(255,255,255,0.18)]";

export function GlassLabel({ children }: { children: ReactNode }) {
  return (
    <span className="font-display uppercase tracking-[0.1em] text-[15px] lg:text-[17px] leading-none text-white/75 whitespace-nowrap">
      {children}
    </span>
  );
}

export function MonthAxis({ year, days, revealAt }: { year: number; days: number; revealAt: (at: number) => number }) {
  return (
    <div className="relative mt-1.5 h-[11px] border-t border-[var(--w-tile-border)] pt-1.5 box-content">
      {MONTHS.map((label, i) => {
        const middle = (dayOfYear(new Date(year, i, 15)) + 0.5) / days;
        if (middle >= 1) {
          return null;
        }
        return (
          <span
            key={label}
            className="w-fade absolute font-display text-[11px] leading-none tracking-[0.04em] text-muted"
            style={{ left: `${middle * 100}%`, ...delay(revealAt(middle)) }}
          >
            <span className="block -translate-x-1/2">{label}</span>
          </span>
        );
      })}
    </div>
  );
}
