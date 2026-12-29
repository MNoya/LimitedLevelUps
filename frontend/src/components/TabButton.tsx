import type React from "react";
import { Link, type To } from "react-router-dom";
import { cn } from "../lib/utils";

type TabSize = "default" | "section" | "heading";

export function TabButton({
  active,
  onClick,
  children,
  size = "default",
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  size?: TabSize;
}) {
  return (
    <button type="button" onClick={onClick} className={tabClassName(active, size)} style={tabStyle(active)}>
      {children}
    </button>
  );
}

export function TabLink({
  active,
  to,
  children,
  size = "default",
}: {
  active: boolean;
  to: To;
  children: React.ReactNode;
  size?: TabSize;
}) {
  return (
    <Link to={to} className={cn(tabClassName(active, size), "no-underline")} style={tabStyle(active)}>
      {children}
    </Link>
  );
}

function tabClassName(active: boolean, size: TabSize = "default"): string {
  return cn(
    "flex-1 px-1.5 bg-transparent cursor-pointer font-display leading-none transition-colors border-b-2 border-solid inline-flex items-center justify-center gap-1.5",
    TAB_SIZE_CLASS[size],
    active ? "text-text border-green" : INACTIVE_CLASS[size],
  );
}

const DIM_INACTIVE = "text-muted border-transparent hover:text-subtle";
const CLEAR_INACTIVE = "text-subtle border-transparent hover:border-green/60 hover:bg-surface2/60 hover:text-white";
const INACTIVE_CLASS: Record<TabSize, string> = {
  default: DIM_INACTIVE,
  section: DIM_INACTIVE,
  heading: CLEAR_INACTIVE,
};

const TAB_SIZE_CLASS: Record<TabSize, string> = {
  default: "py-2 text-[14px] tracking-[0.16em]",
  section: "h-[50px] text-[17px] tracking-[0.18em]",
  heading: "h-10 text-[18px] tracking-[0.12em] lg:h-11 lg:text-[22px]",
};

function tabStyle(active: boolean): React.CSSProperties | undefined {
  return active ? { marginBottom: -1 } : undefined;
}
