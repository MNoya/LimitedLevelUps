import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  LoaderCircle,
  LogIn,
  RotateCw,
  Share2,
  Trophy,
  Vote,
} from "lucide-react";

import { cn } from "../../lib/utils";
import { VOTE_TAB_ANCHOR, voteAnchored } from "./vote/voteAnchor";
import { DECK_SIZE, type PoolEntry, type Zone } from "../../data/dailySealed";
import type { BuilderView } from "../../pages/DailySealedPage";

export const DayNav = ({
  view,
  withToday = true,
  shortWeekday = false,
  dateClassName,
}: {
  view: BuilderView;
  withToday?: boolean;
  shortWeekday?: boolean;
  dateClassName?: string;
}) => (
  <DayNavBar
    day={view.pool.day}
    shortWeekday={shortWeekday}
    older={view.neighbors.older?.day}
    newer={view.neighbors.newer?.day}
    showToday={withToday && !view.isToday}
    dateClassName={dateClassName}
    trailing={withToday && view.voteLink && <VoteLink link={view.voteLink} className="ml-2 self-center" />}
  />
);

export const DayNavBar = ({
  day,
  older,
  newer,
  showToday = false,
  shortWeekday = false,
  dateClassName,
  trailing,
}: {
  day: string;
  shortWeekday?: boolean;
  older?: string;
  newer?: string;
  showToday?: boolean;
  dateClassName?: string;
  trailing?: ReactNode;
}) => (
  <span className="flex items-center gap-2 whitespace-nowrap">
    <NavArrow to={older} label="Older pool">
      <ChevronLeft size={18} />
    </NavArrow>
    <span className={cn("text-center", shortWeekday ? "w-[6.2em]" : "w-[8.6em]", dateClassName)}>
      {formatDay(day, shortWeekday ? "short" : "long")}
    </span>
    <NavArrow to={newer} label="Newer pool">
      <ChevronRight size={18} />
    </NavArrow>
    {showToday && <TodayPoolLink className="ml-2 self-center" />}
    {trailing}
  </span>
);

export const GREEN_CTA =
  "rounded-md border border-green/60 bg-green/10 font-display text-[13px] tracking-[0.12em] text-green transition-colors hover:bg-green/20 active:bg-green/30";

export const TodayPoolLink = ({ className }: { className?: string }) => (
  <Link
    to="/daily-sealed"
    className={cn(
      "flex h-8 items-center justify-center gap-1.5 whitespace-nowrap px-3 tablet-touch:h-[44px] landscape-phone:h-9",
      GREEN_CTA,
      className,
    )}
  >
    TODAY'S POOL
    <ArrowRight size={14} />
  </Link>
);

export const VoteLink = ({ link, className }: { link: NonNullable<BuilderView["voteLink"]>; className?: string }) => (
  <Link
    to={`/daily-sealed/${link.day}#vote`}
    className={cn(
      "flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-3 tablet-touch:h-[44px] landscape-phone:h-9",
      "font-display text-[13px] tracking-[0.12em] transition-colors",
      link.voted
        ? "border-border bg-surface2 text-subtle hover:border-white/40 hover:text-text"
        : "border-gold/70 bg-gold/15 text-gold hover:bg-gold/25",
      className,
    )}
  >
    {link.voted ? <Check size={14} /> : <Vote size={15} />}
    {link.voted ? "VOTED ON TODAY'S POOL" : "VOTE ON TODAY'S POOL"}
  </Link>
);

const NAV_ARROW =
  "flex h-8 w-8 shrink-0 items-center justify-center self-center rounded-md border border-border bg-surface2 tablet-touch:h-[44px] tablet-touch:w-[44px] landscape-phone:h-9 landscape-phone:w-9";

const NavArrow = ({ to, label, children }: { to: string | undefined; label: string; children: ReactNode }) => {
  const navigate = useNavigate();
  if (!to) {
    return <span className={cn(NAV_ARROW, "text-subtle opacity-30")}>{children}</span>;
  }
  return (
    <Link
      to={`/daily-sealed/${to}`}
      onClick={(event) => {
        if (voteAnchored()) {
          event.preventDefault();
          navigate(`/daily-sealed/${to}#${VOTE_TAB_ANCHOR}`);
        }
      }}
      aria-label={label}
      className={cn(NAV_ARROW, "text-subtle transition-colors hover:border-white/40 hover:bg-white/10 hover:text-text")}
    >
      {children}
    </Link>
  );
};

export const formatDay = (day: string, weekday: "long" | "short" = "long") => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date))
    .toLocaleDateString("en-US", { weekday, month: "short", day: "numeric", timeZone: "UTC" })
    .replace(",", "")
    .toUpperCase();
};

export const SaveButton = ({ view, wide = false }: { view: BuilderView; wide?: boolean }) => {
  const status = saveStatus(view.submitState);
  return (
    <button
      type="button"
      onClick={view.submitState.run}
      disabled={!status.actionable}
      className={cn(
        "flex h-10 items-center justify-center gap-2 rounded border px-3 font-display text-[14px] tracking-[0.14em]",
        wide && "flex-1",
        SAVE_TONES[status.tone],
      )}
    >
      {status.icon}
      <ReservedLabel label={status.label} widest={status.label.length > SAVING.length ? status.label : SAVING} />
    </button>
  );
};

export const canGoVote = (view: BuilderView) =>
  view.submitState.saved && view.votes.phase === "voting" && !view.votes.ownVote;

export const BuildDock = ({
  view,
  onShare,
  onVote,
}: {
  view: BuilderView;
  onShare: () => void;
  onVote: () => void;
}) => {
  if (!view.submitState.visible) {
    return null;
  }
  const share = <DockButton tone="action" onClick={onShare} icon={<Share2 size={18} />} label="SHARE" />;
  const status = saveStatus(view.submitState);
  if (status.done) {
    return (
      <Dock>
        <span className="flex items-center gap-1.5 rounded-md bg-bg/85 px-2.5 py-1.5 font-display text-[14px] tracking-[0.14em] text-green">
          <Check size={16} strokeWidth={2.5} />
          SAVED
        </span>
        {share}
        {canGoVote(view) && <DockButton tone="vote" onClick={onVote} icon={<Trophy size={18} />} label="VOTE" />}
      </Dock>
    );
  }
  return (
    <Dock>
      <DockButton
        tone={status.tone}
        onClick={view.submitState.run}
        disabled={!status.actionable}
        icon={status.icon}
        label={status.label}
      />
    </Dock>
  );
};

export const Dock = ({ children }: { children: ReactNode }) => (
  <div className="pointer-events-none fixed bottom-9 right-8 z-30 flex items-center gap-3 [&>*]:pointer-events-auto">
    {children}
  </div>
);

export const DockButton = ({
  tone,
  onClick,
  disabled = false,
  icon,
  label,
  compact = false,
}: {
  tone: SaveTone;
  onClick: () => void;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  compact?: boolean;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={cn(
      "flex items-center whitespace-nowrap rounded-md border font-display tracking-[0.14em]",
      compact ? "h-10 gap-2 px-4 text-[14px]" : "h-12 gap-2.5 px-6 text-[17px]",
      "shadow-[0_8px_24px_rgba(0,0,0,0.6)] transition-[filter] enabled:hover:brightness-110",
      SAVE_TONES[tone],
    )}
  >
    {icon}
    {label}
  </button>
);

const SAVING = "SAVING";

export type SaveTone = "action" | "saved" | "short" | "over" | "quiet" | "vote" | "voted";

export const SAVE_TONES: Record<SaveTone, string> = {
  action: "border-green bg-green text-bg",
  saved: "border-green/60 bg-green/15 text-green",
  short: "border-red/60 bg-surface2 text-red",
  over: "border-gold/60 bg-surface2 text-gold",
  quiet: "border-border bg-surface2 text-muted",
  vote: "border-gold bg-gold text-bg",
  voted: "border-gold bg-surface2 text-gold",
};

const saveStatus = (state: BuilderView["submitState"]) => {
  const cards = (count: number) => (count === 1 ? "1 CARD" : `${count} CARDS`);
  if (!state.signedIn) {
    return { label: "SIGN IN TO SAVE", tone: "action" as SaveTone, actionable: true, icon: <LogIn size={16} /> };
  }
  if (state.missing > 0) {
    const tone: SaveTone = state.missing === DECK_SIZE ? "quiet" : "short";
    return { label: `ADD ${cards(state.missing)}`, tone, actionable: false, icon: null };
  }
  if (state.failed) {
    return { label: "SAVE AGAIN", tone: "action" as SaveTone, actionable: true, icon: <RotateCw size={16} /> };
  }
  if (state.saving || state.loading) {
    const icon = <LoaderCircle size={16} className="animate-spin" />;
    return { label: SAVING, tone: "quiet" as SaveTone, actionable: false, icon };
  }
  if (state.missing < 0 && !state.saved) {
    return {
      label: `SAVE ${cards(DECK_SIZE - state.missing)}`,
      tone: "over" as SaveTone,
      actionable: true,
      icon: null,
    };
  }
  const icon = <Check size={16} strokeWidth={2.5} />;
  return { label: "SAVED", tone: "saved" as SaveTone, actionable: false, icon, done: true };
};

export const ReservedLabel = ({ label, widest }: { label: string; widest: string }) => (
  <span className="grid">
    <span className="invisible col-start-1 row-start-1">{widest}</span>
    <span className="col-start-1 row-start-1 text-center">{label}</span>
  </span>
);

export const PreviewMove = ({
  view,
  entry,
  canHide = true,
}: {
  view: BuilderView;
  entry: PoolEntry;
  canHide?: boolean;
}) => {
  const zone = view.builder.zoneOf(entry.index);
  const move = (target: Zone) => {
    view.builder.move([entry.index], target);
    view.closePreview();
  };
  return (
    <>
      {zone !== "deck" && <PreviewButton onClick={() => move("deck")}>Add to Deck</PreviewButton>}
      {zone !== "side" && <PreviewButton onClick={() => move("side")}>Move to Sideboard</PreviewButton>}
      {zone === "side" && canHide && <PreviewButton onClick={() => move("hidden")}>Hide</PreviewButton>}
    </>
  );
};

export const PreviewButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    onClick={onClick}
    className="h-10 rounded border border-border2 bg-surface px-3 text-[13px] text-subtle hover:text-text"
  >
    {children}
  </button>
);

export interface Notice {
  text: string;
  tone: "ok" | "error";
}

export const Toast = ({ notice, phone }: { notice: Notice; phone: boolean }) => {
  const ok = notice.tone === "ok";
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed left-1/2 z-[95] flex -translate-x-1/2 items-center gap-2 rounded-md border bg-surface2",
        "px-4 py-2.5 text-[14px] font-medium text-text shadow-[0_8px_24px_rgba(0,0,0,0.5)]",
        phone ? "bottom-[72px]" : "top-[96px]",
        ok ? "border-green/70" : "border-red/70",
      )}
    >
      {ok ? (
        <Check size={16} strokeWidth={3} className="shrink-0 text-green" />
      ) : (
        <CircleAlert size={16} className="shrink-0 text-red" />
      )}
      {notice.text}
    </div>
  );
};
