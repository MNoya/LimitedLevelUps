import { useState, type ReactNode } from "react";

import type { Completion } from "../../data/collectionSets";
import { cn } from "../../lib/utils";
import { Tooltip } from "../Tooltip";

export const CompletionRing = ({
  label,
  completion,
  size,
  showPercent = false,
  children,
}: {
  label: string;
  completion: Completion;
  size: number;
  showPercent?: boolean;
  children: ReactNode;
}) => {
  const stroke = 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const summary = `${label} ${completion.owned.toLocaleString()}/${completion.total.toLocaleString()}`;
  const [hovered, setHovered] = useState(false);
  const ring = (
    <span
      role="img"
      onPointerEnter={() => setHovered(true)}
      aria-label={`${summary}, ${completion.percent}%`}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} className="stroke-border2" />
        {completion.percent > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            strokeDasharray={`${(circumference * completion.percent) / 100} ${circumference}`}
            className="stroke-green"
          />
        )}
      </svg>
      {children}
    </span>
  );
  const hoverable = hovered ? <Tooltip label={`${summary} (${completion.percent}%)`}>{ring}</Tooltip> : ring;
  if (!showPercent) {
    return hoverable;
  }
  return (
    <span className="flex flex-col items-center gap-1">
      {hoverable}
      <span className="relative -left-0.5 font-display text-[12px] leading-none tabular-nums text-subtle">
        {Math.floor(completion.percent)}
        <span className="absolute left-full">%</span>
      </span>
    </span>
  );
};

export const PercentBar = ({
  percent,
  complete,
  className,
}: {
  percent: number;
  complete: boolean;
  className?: string;
}) => (
  <span className={cn("block h-[6px] bg-bg", className)}>
    <i className={cn("block h-full", complete ? "bg-green" : "bg-text")} style={{ width: `${percent}%` }} />
  </span>
);
