import React, { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { SortHeaderButton } from "./SortHeader";
import { AAvatar, Trophy, fmtPts } from "./Brand";
import { Record } from "./Record";
import { ErrorState } from "./ErrorState";
import { ScoringInfoButton } from "./ScoringInfoButton";
import { winPct } from "../data/utils";
import { cn } from "../lib/utils";
import { isPlainClick } from "../lib/plain-click";
import { useOwnRowPin, type PinMode } from "../lib/use-own-row-pin";
import { PinnedOwnRow } from "./PinnedOwnRow";
import { playerNameMatch } from "../data/leaderboardSearch";

// Shared table powering the set leaderboard and the per-archetype board, on
// both desktop and mobile. Owns the expanded-row state internally; expanded
// content is rendered by the caller.

export interface LeaderboardTableRow {
  setCode: string;
  slug: string;
  displayName: string;
  avatarUrl: string | null;
  rank: number;
  score?: number;
  trophies: number;
  events: number;
  wins: number;
  losses: number;
  lastCalculatedAt: string;
  boxes?: number;
  earnings?: number;
}

// points = standard score board; lcq adds a $ column; pod swaps score for
// events+record (PodDraftsPage); direct swaps score for boxes won. The main
// leaderboard's Pod filter keeps the points layout — its score is pod points.
export type BoardMode = "points" | "lcq" | "pod" | "direct";

export function boardModeFor(format: string): BoardMode {
  if (format === "Direct") return "direct";
  if (format === "LCQ") return "lcq";
  return "points";
}

export type SortKey = "score" | "trophies" | "events" | "record" | "winPct" | "earnings" | "boxes";
export type SortDir = "asc" | "desc";
export interface SortState {
  key: SortKey;
  dir: SortDir;
}

export const DEFAULT_SORT: SortState = { key: "score", dir: "desc" };
export const DEFAULT_SORT_DIRECT: SortState = { key: "boxes", dir: "desc" };

export function defaultSortFor(mode: BoardMode): SortState {
  if (mode === "direct") return DEFAULT_SORT_DIRECT;
  return DEFAULT_SORT;
}

const SORT_VALUE: Record<SortKey, (r: LeaderboardTableRow) => number> = {
  score: (r) => r.score ?? 0,
  trophies: (r) => r.trophies,
  events: (r) => r.events,
  record: (r) => r.wins,
  winPct: (r) => r.wins / Math.max(1, r.wins + r.losses),
  earnings: (r) => r.earnings ?? 0,
  boxes: (r) => r.boxes ?? 0,
};

export function sortRows<T extends LeaderboardTableRow>(rows: T[], { key, dir }: SortState): T[] {
  const get = SORT_VALUE[key];
  const sign = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const av = get(a);
    const bv = get(b);
    if (av !== bv) return sign * (av < bv ? -1 : 1);
    const as = a.score ?? 0;
    const bs = b.score ?? 0;
    if (as !== bs) return bs - as;
    if (as === 0 && a.trophies !== b.trophies) return b.trophies - a.trophies;
    return a.rank - b.rank;
  });
}

// A metric track holds a short number under a long heading, so its width is mostly padding. Both
// bounds are given so a narrow desktop spends that padding first and the name keeps its floor.
const NAME_COL = "minmax(150px, 1fr)";
const METRIC_COLS =
  "minmax(62px, 70px) minmax(44px, 72px) minmax(52px, 68px) minmax(48px, 54px) minmax(44px, 90px)";

const COLS_DESKTOP: Record<BoardMode, string> = {
  points: `44px ${NAME_COL} ${METRIC_COLS}`,
  lcq: `44px ${NAME_COL} 44px ${METRIC_COLS}`,
  pod: `44px ${NAME_COL} ${METRIC_COLS}`,
  direct: `44px ${NAME_COL} ${METRIC_COLS}`,
};
const COLS_MOBILE: Record<BoardMode, string> = {
  points: "20px 1fr 44px 50px",
  lcq: "20px 1fr 44px 40px 50px",
  pod: "20px 1fr 40px 46px 50px",
  direct: "20px 1fr 40px 56px 44px",
};

export function LeaderboardTable<T extends LeaderboardTableRow>({
  rows,
  variant,
  loading = false,
  error,
  emptyMessage,
  emptyTitle,
  nameQuery = "",
  playerSearch,
  renderExpanded,
  /** When false, the caller renders LeaderboardColumnHeader separately (e.g. inside a
   *  page-level sticky chrome). Defaults to true so the table is self-contained. */
  showHeader = true,
  mode = "points",
  sort,
  onSort,
  playerHref,
  rowExpandable,
  onRowPrefetch,
  highlightSlug,
  stickyTop = 0,
}: {
  rows: T[] | undefined;
  variant: "desktop" | "mobile";
  loading?: boolean;
  error?: Error | null;
  emptyMessage?: React.ReactNode;
  emptyTitle?: string;
  playerSearch?: PlayerSearch;
  /** Player search text; the matching part of each name is highlighted. */
  nameQuery?: string;
  renderExpanded?: (row: T) => React.ReactNode;
  showHeader?: boolean;
  mode?: BoardMode;
  sort?: SortState;
  onSort?: (key: SortKey) => void;
  playerHref?: (row: T) => string | null;
  /** When it returns false, the row links to the player instead of expanding (nothing to show). */
  rowExpandable?: (row: T) => boolean;
  /** Fired on row hover/focus to warm that player's cache on intent. */
  onRowPrefetch?: (row: T) => void;
  /** Slug of the signed-in viewer's own row, rendered with an accent highlight. */
  highlightSlug?: string;
  /** Viewport offset (px) below which the floating own-row pins — clears a sticky page header. */
  stickyTop?: number;
}) {
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [renderedSlug, setRenderedSlug] = useState<string | null>(null);
  useEffect(() => {
    if (openSlug) {
      setRenderedSlug(openSlug);
      return;
    }
    if (renderedSlug == null) return;
    const t = setTimeout(() => setRenderedSlug(null), 220);
    return () => clearTimeout(t);
  }, [openSlug, renderedSlug]);
  const isMobile = variant === "mobile";

  const ownRowPin = useOwnRowPin(stickyTop);

  if (error) return <ErrorState error={error} compact={isMobile} />;
  if (loading) return <LoadingRows variant={variant} />;
  const header = showHeader && (
    <LeaderboardColumnHeader variant={variant} mode={mode} sort={sort} onSort={onSort} playerSearch={playerSearch} />
  );
  if (!rows || rows.length === 0) {
    const emptyState = <EmptyState title={emptyTitle}>{emptyMessage}</EmptyState>;
    if (playerSearch?.query) {
      return (
        <div>
          {header}
          {emptyState}
        </div>
      );
    }
    return emptyState;
  }

  return (
    <div>
      {header}
      <div className={cn("flex flex-col", isMobile ? "gap-0" : "gap-[1px]")}>
        <FloatingOwnRow
          row={highlightSlug ? rows.find((r) => r.slug === highlightSlug) : undefined}
          mode={mode}
          variant={variant}
          stickyTop={stickyTop}
          pinMode={ownRowPin.pinMode}
          onScrollToRow={ownRowPin.scrollToRow}
        />
        {rows.map((r) => {
          const open = openSlug === r.slug;
          const expandable = !!renderExpanded && (rowExpandable?.(r) ?? true);
          const href = playerHref?.(r) ?? null;
          const mine = !!highlightSlug && r.slug === highlightSlug;
          return (
            <div
              key={r.slug}
              ref={mine ? ownRowPin.setRowEl : undefined}
              onMouseEnter={onRowPrefetch ? () => onRowPrefetch(r) : undefined}
              onFocus={onRowPrefetch ? () => onRowPrefetch(r) : undefined}
              className={cn(
                "transition-colors",
                isMobile && "border-b border-border",
                open ? "bg-surface2" : mine ? "bg-surface" : isMobile ? "bg-transparent" : "bg-surface",
                (expandable || href) && !isMobile && "hover:bg-surface2",
                mine && !open && "bg-[linear-gradient(rgba(46,232,92,0.07),rgba(46,232,92,0.07))]",
                mine && "shadow-[inset_3px_0_0_0_#2ee85c,inset_-3px_0_0_0_#2ee85c]",
              )}
            >
              {isMobile ? (
                <MobileRow
                  row={r}
                  mode={mode}
                  nameQuery={nameQuery}
                  href={href}
                  onToggle={expandable ? () => setOpenSlug(open ? null : r.slug) : undefined}
                />
              ) : (
                <DesktopRow
                  row={r}
                  mode={mode}
                  nameQuery={nameQuery}
                  href={href}
                  onToggle={expandable ? () => setOpenSlug(open ? null : r.slug) : undefined}
                />
              )}
              {renderExpanded && expandable && (
                <div
                  className={cn(
                    "grid transition-[grid-template-rows] duration-200 ease-out",
                    open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                  )}
                  aria-hidden={!open}
                >
                  <div className="overflow-hidden">{renderedSlug === r.slug && renderExpanded(r)}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FloatingOwnRow({
  row,
  mode,
  variant,
  stickyTop,
  pinMode,
  onScrollToRow,
}: {
  row: LeaderboardTableRow | undefined;
  mode: BoardMode;
  variant: "desktop" | "mobile";
  stickyTop: number;
  pinMode: PinMode;
  onScrollToRow: () => void;
}) {
  if (!row) {
    return null;
  }
  return (
    <PinnedOwnRow
      pinMode={pinMode}
      stickyTop={stickyTop}
      onClick={onScrollToRow}
      className={cn(
        "bg-surface",
        variant === "mobile" ? "border-b border-border" : pinMode !== "inflow" && "border-b border-bg",
        "bg-[linear-gradient(rgba(46,232,92,0.07),rgba(46,232,92,0.07))]",
        "shadow-[inset_3px_0_0_0_#2ee85c,inset_-3px_0_0_0_#2ee85c]",
      )}
    >
      {variant === "mobile" ? <MobileRow row={row} mode={mode} /> : <DesktopRow row={row} mode={mode} />}
    </PinnedOwnRow>
  );
}

// ─── Column header ─────────────────────────────────────────────────────────
// Exported so pages that want to put it inside their own sticky chrome (mobile
// leaderboard) can render it themselves and pass `showHeader={false}` to the table.

export interface PlayerSearch {
  query: string;
  onChange: (next: string) => void;
}

export function LeaderboardColumnHeader({
  variant,
  mode = "points",
  sort,
  onSort,
  playerSearch,
}: {
  variant: "desktop" | "mobile";
  mode?: BoardMode;
  sort?: SortState;
  onSort?: (key: SortKey) => void;
  playerSearch?: PlayerSearch;
}) {
  const playerHeader = playerSearch ? (
    <PlayerHeaderSearch
      search={playerSearch}
      cellPadding={variant === "mobile" ? "-my-1.5 py-1.5" : "-my-2.5 py-2.5"}
    />
  ) : (
    <span>PLAYER</span>
  );
  if (variant === "mobile") {
    return (
      <div
        className="grid gap-3 py-1.5 pl-2 pr-3.5 font-display text-[10px] tracking-[0.2em] text-muted border-b border-border"
        style={{ gridTemplateColumns: COLS_MOBILE[mode] }}
      >
        <span className="text-center">#</span>
        {playerHeader}
        {mode === "lcq" && <SortHeader label="$" sortKey="earnings" sort={sort} onSort={onSort} />}
        <SortHeader label="TR" sortKey="trophies" sort={sort} onSort={onSort} />
        {(mode === "points" || mode === "lcq") && <ScoringSortHeader label="PTS" sort={sort} onSort={onSort} />}
        {mode === "pod" && (
          <>
            <SortHeader label="RECORD" sortKey="record" sort={sort} onSort={onSort} />
            <ScoringSortHeader label="PTS" sort={sort} onSort={onSort} />
          </>
        )}
        {mode === "direct" && (
          <>
            <SortHeader label="RECORD" sortKey="record" sort={sort} onSort={onSort} align="center" />
            <SortHeader label="BOXES" sortKey="boxes" sort={sort} onSort={onSort} />
          </>
        )}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "grid gap-x-5 py-2.5 pl-2 pr-5 font-display text-[11px] tracking-[0.2em] text-muted",
        "xl:text-[13px] xl:leading-[13px] xl:tracking-[0.14em]",
      )}
      style={{ gridTemplateColumns: COLS_DESKTOP[mode] }}
    >
      <span className="text-center">RANK</span>
      {playerHeader}
      {mode === "lcq" && <SortHeader label="$" sortKey="earnings" sort={sort} onSort={onSort} />}
      <SortHeader label="TROPHIES" sortKey="trophies" sort={sort} onSort={onSort} />
      <SortHeader label="EVENTS" sortKey="events" sort={sort} onSort={onSort} />
      <SortHeader label="RECORD" sortKey="record" sort={sort} onSort={onSort} align="center" />
      <SortHeader label="WIN %" sortKey="winPct" sort={sort} onSort={onSort} />
      {(mode === "points" || mode === "lcq" || mode === "pod") && (
        <ScoringSortHeader label="POINTS" sort={sort} onSort={onSort} />
      )}
      {mode === "direct" && <SortHeader label="BOXES" sortKey="boxes" sort={sort} onSort={onSort} />}
    </div>
  );
}

function PlayerHeaderSearch({ search, cellPadding }: { search: PlayerSearch; cellPadding: string }) {
  const [open, setOpen] = useState(search.query !== "");
  const [text, setText] = useState(search.query);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(search.query);
    if (search.query !== "") {
      setOpen(true);
    }
  }, [search.query]);

  const update = (next: string) => {
    setText(next);
    search.onChange(next);
  };
  const close = () => {
    update("");
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
        aria-label="Search players"
        className={cn(
          "group/search flex w-full items-center gap-1.5 text-left cursor-pointer tracking-[inherit]",
          "hover:text-green transition-colors",
          cellPadding,
        )}
      >
        PLAYER
        <Search size={13} strokeWidth={2.5} />
      </button>
    );
  }
  return (
    <div className="flex items-center gap-1.5 min-w-0 -my-1">
      <Search size={13} strokeWidth={2.5} className="shrink-0 text-green" />
      <input
        ref={inputRef}
        type="search"
        value={text}
        onChange={(e) => update(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            close();
          }
        }}
        placeholder="SEARCH PLAYERS"
        aria-label="Search players"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        className={cn(
          "min-w-0 flex-1 bg-transparent border-0 p-0 outline-none font-display text-[14px] leading-none",
          "tracking-[0.12em] text-text placeholder:text-muted [&::-webkit-search-cancel-button]:hidden",
        )}
      />
      <button
        type="button"
        onClick={close}
        aria-label="Clear search"
        className="shrink-0 flex h-5 w-5 items-center justify-center cursor-pointer text-green"
      >
        <X size={14} strokeWidth={2.5} />
      </button>
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  inline = false,
  align = "right",
}: {
  label: string;
  sortKey: SortKey;
  sort?: SortState;
  onSort?: (key: SortKey) => void;
  inline?: boolean;
  align?: "right" | "center";
}) {
  const centered = align === "center";
  if (!onSort) {
    return <span className={centered ? "block w-full text-center" : "text-right"}>{label}</span>;
  }
  return (
    <SortHeaderButton
      label={label}
      active={sort?.key === sortKey}
      dir={sort?.dir ?? "desc"}
      onClick={() => onSort(sortKey)}
      align={align}
      inline={inline}
    />
  );
}

// The POINTS / PTS header with the scoring "(?)" affordance to the left of the
// sortable label, kept together at the column's right edge.
function ScoringSortHeader({
  label,
  sort,
  onSort,
}: {
  label: string;
  sort?: SortState;
  onSort?: (key: SortKey) => void;
}) {
  return (
    <div className="flex items-center justify-end gap-1.5">
      <ScoringInfoButton />
      <SortHeader label={label} sortKey="score" sort={sort} onSort={onSort} inline />
    </div>
  );
}

// ─── Row variants ──────────────────────────────────────────────────────────

const rankLabel = (rank: number): string => (rank > 0 ? String(rank) : "—");

const EmptyStat = () => <span className="font-num text-right text-[13px] text-dim">—</span>;

function DesktopRow({
  row,
  mode,
  nameQuery = "",
  onToggle,
  href,
}: {
  row: LeaderboardTableRow;
  mode: BoardMode;
  nameQuery?: string;
  onToggle?: () => void;
  href?: string | null;
}) {
  const cols = COLS_DESKTOP[mode];
  const rowLinked = !!href && !onToggle;
  const body = (
    <>
      <span className="font-num text-[13px] text-muted text-center">{rankLabel(row.rank)}</span>
      <PlayerCell row={row} avatarSize={30} nameSize={18} linked={rowLinked} nameQuery={nameQuery} />
      {mode === "lcq" && <EarningsCell earnings={row.earnings ?? 0} />}
      <TrophyCell trophies={row.trophies} compact={false} large={mode === "pod"} />
      {row.events > 0 ? (
        <span className="font-num text-right text-[13px] text-muted">{row.events}</span>
      ) : (
        <EmptyStat />
      )}
      {row.events > 0 ? (
        <Record centered className="font-num text-[13px] w-full" wins={row.wins} losses={row.losses} />
      ) : (
        <EmptyStat />
      )}
      {row.events > 0 ? (
        <span className="font-num text-right text-[13px] text-muted">{winPct(row.wins, row.losses)}%</span>
      ) : (
        <EmptyStat />
      )}
      {(mode === "points" || mode === "lcq" || mode === "pod") && (
        <ScoreCell score={row.score ?? 0} large unranked={row.rank === 0} />
      )}
      {mode === "direct" && <BoxesCell boxes={row.boxes ?? 0} large />}
    </>
  );
  return (
    <RowShell
      href={href}
      onToggle={onToggle}
      className="grid items-center gap-x-5 py-2.5 pl-2 pr-5"
      style={{ gridTemplateColumns: cols }}
    >
      {body}
    </RowShell>
  );
}

function MobileRow({
  row,
  mode,
  nameQuery = "",
  onToggle,
  href,
}: {
  row: LeaderboardTableRow;
  mode: BoardMode;
  nameQuery?: string;
  onToggle?: () => void;
  href?: string | null;
}) {
  const cols = COLS_MOBILE[mode];
  const rowLinked = !!href && !onToggle;
  const body = (
    <>
      <span className="font-num text-[12px] text-muted text-center">{rankLabel(row.rank)}</span>
      <PlayerCell row={row} avatarSize={26} nameSize={17} linked={rowLinked} nameQuery={nameQuery} />
      {mode === "lcq" && <EarningsCell earnings={row.earnings ?? 0} compact />}
      <TrophyCell trophies={row.trophies} compact large={mode === "pod"} />
      {(mode === "points" || mode === "lcq") &&
        (row.rank === 0 ? (
          <span className="font-num text-right text-[13px] text-dim">—</span>
        ) : (
          <span className="font-display text-right text-[18px] tracking-[0.02em] tabular-nums leading-none">
            {fmtPts(row.score ?? 0)}
          </span>
        ))}
      {mode === "pod" && (
        <>
          <Record className="font-num text-[13px] block text-right" wins={row.wins} losses={row.losses} />
          {row.rank === 0 ? (
            <span className="font-num text-right text-[13px] text-dim">—</span>
          ) : (
            <span className="font-display text-right text-[18px] tracking-[0.02em] tabular-nums leading-none">
              {fmtPts(row.score ?? 0)}
            </span>
          )}
        </>
      )}
      {mode === "direct" && (
        <>
          <Record centered className="font-num text-[13px] w-full" wins={row.wins} losses={row.losses} />
          <BoxesCell boxes={row.boxes ?? 0} />
        </>
      )}
    </>
  );
  return (
    <RowShell
      href={href}
      onToggle={onToggle}
      className="py-[9px] pl-2 pr-3.5 grid gap-3 items-center"
      style={{ gridTemplateColumns: cols }}
    >
      {body}
    </RowShell>
  );
}

const RowShell = ({
  href,
  onToggle,
  className,
  style,
  children,
}: {
  href?: string | null;
  onToggle?: () => void;
  className: string;
  style: React.CSSProperties;
  children: React.ReactNode;
}) => {
  if (!href) {
    return (
      <div onClick={onToggle} className={cn(className, onToggle && "cursor-pointer")} style={style}>
        {children}
      </div>
    );
  }
  const expandOnPlainClick = (event: React.MouseEvent) => {
    if (!onToggle || !isPlainClick(event)) {
      return;
    }
    event.preventDefault();
    onToggle();
  };
  return (
    <Link
      to={href}
      onClick={expandOnPlainClick}
      className={cn(className, "cursor-pointer no-underline text-inherit", !onToggle && "group/row")}
      style={style}
    >
      {children}
    </Link>
  );
};

// ─── Subcells ──────────────────────────────────────────────────────────────

function PlayerCell({
  row,
  avatarSize,
  nameSize,
  linked = false,
  nameQuery = "",
}: {
  row: LeaderboardTableRow;
  avatarSize: number;
  nameSize: number;
  linked?: boolean;
  nameQuery?: string;
}) {
  const name = row.displayName.toUpperCase();
  const match = playerNameMatch(name, nameQuery);
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <AAvatar displayName={row.displayName} avatarUrl={row.avatarUrl} size={avatarSize} />
      <div
        className={cn(
          "font-display leading-none tracking-[0.04em] whitespace-nowrap overflow-hidden text-ellipsis",
          linked && "transition-colors group-hover/row:text-green",
        )}
        style={{ fontSize: nameSize }}
      >
        {match ? (
          <>
            {name.slice(0, match.start)}
            <mark className="bg-transparent text-green">{name.slice(match.start, match.end)}</mark>
            {name.slice(match.end)}
          </>
        ) : (
          name
        )}
      </div>
    </div>
  );
}

export function TrophyCell({
  trophies,
  compact,
  large = false,
}: {
  trophies: number;
  compact: boolean;
  large?: boolean;
}) {
  const iconSize = compact ? 15 : 18;
  const textSize = compact ? (large ? "text-[18px]" : "text-[15px]") : "text-[18px]";
  return (
    <div className={cn("text-right flex items-center justify-end", compact ? "gap-1" : "gap-1.5")}>
      {trophies > 0 ? (
        <>
          <Trophy size={iconSize} color="#ffc63a" />
          <span className={cn("font-display tracking-[0.02em] tabular-nums leading-none", textSize)}>{trophies}</span>
        </>
      ) : (
        <span className={cn("font-display text-dim tabular-nums leading-none", textSize)}>—</span>
      )}
    </div>
  );
}

export function ScoreCell({ score, large, unranked }: { score: number; large?: boolean; unranked?: boolean }) {
  if (unranked) {
    return <span className="font-num text-right text-[13px] text-dim">—</span>;
  }
  return (
    <div
      className={cn(
        "text-right font-display tracking-[0.02em] tabular-nums",
        large ? "text-[24px] leading-none" : "text-[18px] leading-none",
      )}
    >
      {fmtPts(score)}
    </div>
  );
}

function EarningsCell({ earnings, compact = false }: { earnings: number; compact?: boolean }) {
  if (earnings <= 0) {
    return <span className="font-num text-right text-[13px] text-dim">—</span>;
  }
  return (
    <span
      className={cn(
        "text-right font-display tracking-[0.02em] tabular-nums leading-none text-green",
        compact ? "text-[16px]" : "text-[18px]",
      )}
    >
      ${earnings / 1000}K
    </span>
  );
}

function BoxesCell({ boxes, large = false }: { boxes: number; large?: boolean }) {
  return (
    <div className={cn("flex items-center justify-end", large ? "gap-1.5" : "gap-1")}>
      <span className={cn("leading-none", large ? "text-[15px]" : "text-[11px]")} aria-hidden="true">
        📦
      </span>
      <span
        className={cn(
          "font-display tracking-[0.02em] tabular-nums leading-none",
          large ? "text-[24px]" : "text-[18px]",
          boxes === 0 && "text-dim",
        )}
      >
        {boxes}
      </span>
    </div>
  );
}

// ─── States ────────────────────────────────────────────────────────────────

function LoadingRows({ variant }: { variant: "desktop" | "mobile" }) {
  return (
    <div className={variant === "mobile" ? "py-2 px-3.5" : "py-3 px-3.5"}>
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="grid gap-2.5 py-2.5 border-b border-border items-center"
          style={{ gridTemplateColumns: "32px 1fr 60px" }}
        >
          <div className="h-8 bg-surface2" />
          <div className="h-3.5 bg-surface2 animate-pulse" style={{ width: `${50 + i * 8}%` }} />
          <div className="h-3.5 bg-surface2" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ title = "NO EVENTS YET", children }: { title?: string; children?: React.ReactNode }) {
  return (
    <div className="p-10 text-center">
      <div className="font-display text-[22px] tracking-[0.04em] text-text">{title}</div>
      <div className="font-mono text-[12px] text-muted mt-2">
        {children ?? "NO PLAYER DATA FOR THIS SET / FILTER YET. CHECK BACK SOON."}
      </div>
    </div>
  );
}
