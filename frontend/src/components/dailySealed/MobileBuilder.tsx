import { useRef, useState, type ReactNode } from "react";
import { Check, LayoutGrid, Rows2, Share2, SlidersHorizontal, Trophy, Undo2, X } from "lucide-react";
import { Link } from "react-router-dom";

import { LLU_LOGO_SRC, SetGlyph } from "../Brand";
import { useIsLandscapePhone } from "../../lib/use-is-mobile";
import { cn } from "../../lib/utils";
import { groupByColor, type CardGroup, type PoolEntry } from "../../data/dailySealed";
import type { BuilderView, PhoneTab } from "../../pages/DailySealedPage";
import { chipClass } from "../pod/review/reviewControls";
import { BASICS_PILE_KEY } from "../../data/dailySealedLayout";
import { CardGrid, CardPreview, ColumnRow, StripList, type CardActions } from "./cards";
import {
  BasicsRow,
  ColorToggles,
  DeckCount,
  DeckSummary,
  AutoLandsToggle,
  FilterToggle,
  PoolFilterBar,
  RarityToggles,
} from "./controls";
import { FilterGroup } from "../TierFilterBar";
import { PhoneBreakdown, setAnchor } from "./Breakdown";
import { deckGroupRows } from "./deckGroups";
import { ShareDeckModal, ShareImageWarmup } from "./ShareDeckModal";
import { useHeight, useWidth } from "./elementSize";
import {
  canGoVote,
  DayNav,
  GREEN_CTA,
  PreviewMove,
  SAVE_TONES,
  SaveButton,
  Toast,
  TodayPoolLink,
  VoteLink,
} from "./shared";
import { usePreference } from "../../lib/use-preference";
import { DECK_LAYOUT_KEY, type DeckLayout } from "./deckLayout";
import { usePhoneCardZoom } from "./usePhoneCardZoom";
import { VoteScreen } from "./vote/VoteScreen";
import { VOTE_TAB_ANCHOR, voteAnchored } from "./vote/voteAnchor";

type Tab = PhoneTab | "results" | "vote";

export const MobileBuilder = ({ view }: { view: BuilderView }) => {
  const [voting, setVoting] = useState(voteAnchored);
  const leaveVote = () => {
    if (voting) {
      setAnchor(null);
    }
    setVoting(false);
  };
  const openVote = () => {
    setVoting(true);
    if (!voteAnchored()) {
      setAnchor(VOTE_TAB_ANCHOR);
    }
    view.showBreakdown();
    window.scrollTo({ top: 0 });
  };
  const tab: Tab = !view.showingBreakdown ? view.phoneTab : voting ? "vote" : "results";
  const barRef = useRef<HTMLDivElement>(null);
  const barHeight = useHeight(barRef);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [voteSlot, setVoteSlot] = useState<HTMLElement | null>(null);
  const landscape = useIsLandscapePhone();
  const { builder } = view;
  const poolLinks = (
    <span className="flex flex-1 justify-center">
      {!view.isToday && <TodayPoolLink className="px-2.5" />}
      {view.voteLink && <VoteLink link={view.voteLink} className="px-2.5" />}
    </span>
  );
  const dayNav = (
    <span className="shrink-0 font-display text-[13px] tracking-[0.14em] text-subtle">
      <DayNav view={view} withToday={false} shortWeekday />
    </span>
  );
  return (
    <div className="flex flex-col pb-[60px]">
      {!landscape && (
        <div className="flex items-center gap-2 px-2 pt-2 font-display text-[13px] tracking-[0.14em] text-subtle">
          <PoolTitle setName={view.setName} poolNumber={view.pool.poolNumber} />
          {poolLinks}
          {dayNav}
        </div>
      )}
      <div ref={barRef} className="sticky top-0 z-40 flex items-center gap-2 border-b border-border bg-bg px-2 py-1.5">
        {landscape && (
          <Link to="/tools" aria-label="Back to Tools" className="flex h-9 w-9 shrink-0 items-center justify-center">
            <img src={LLU_LOGO_SRC} alt="" className="h-7 w-7" />
          </Link>
        )}
        <SetGlyph code={view.pool.setCode} size={22} />
        <div
          className={cn(
            "grid gap-1",
            landscape ? "w-[420px] shrink-0" : "flex-1",
            view.results.available
              ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(max-content,1.5fr)_minmax(0,1fr)]"
              : "grid-cols-2",
          )}
        >
          <TabButton
            active={tab === "pool"}
            onClick={() => {
              leaveVote();
              view.showBuild("pool");
            }}
            label="POOL"
            count={builder.side.length}
          />
          <TabButton
            active={tab === "deck"}
            onClick={() => {
              leaveVote();
              view.showBuild("deck");
            }}
            label="DECK"
            count={builder.deckSize}
          />
          {view.results.available && (
            <TabButton
              active={tab === "results"}
              onClick={() => {
                leaveVote();
                view.showBreakdown();
                window.scrollTo({ top: 0 });
              }}
              label="CARD BREAKDOWN"
              count={null}
            />
          )}
          {view.results.available && (
            <TabButton
              active={tab === "vote"}
              onClick={openVote}
              label={view.votes.ownVote ? "VOTED" : "VOTE"}
              count={null}
              voted={!!view.votes.ownVote}
            />
          )}
        </div>
        {landscape && (
          <>
            {poolLinks}
            {dayNav}
          </>
        )}
      </div>
      {view.notice && <Toast notice={view.notice} phone />}
      {sharing && <ShareDeckModal view={view} onClose={() => setSharing(false)} />}
      {view.submits > 0 && <ShareImageWarmup key={view.submits} view={view} />}
      {tab === "pool" && <PoolTab view={view} onOpenFilters={() => setFiltersOpen(true)} />}
      {tab === "deck" && <DeckTab view={view} />}
      {tab === "vote" && <VoteScreen view={view} phone />}
      {tab === "results" && (
        <div className="px-2">
          <PhoneBreakdown view={view} stickyTop={barHeight} voteSlot={voteSlot} />
        </div>
      )}
      <BottomBar
        view={view}
        building={tab !== "results" && tab !== "vote"}
        landscape={landscape}
        onShare={() => setSharing(true)}
        onVote={openVote}
        voteSlotRef={setVoteSlot}
      />
      {filtersOpen && (
        <FilterSheet onClose={() => setFiltersOpen(false)}>
          <PoolFilterBar
            stacked
            setCode={view.pool.setCode}
            cards={view.pool.cards}
            filters={view.filters}
            onChange={view.setFilters}
            ratings={view.ratings}
            onToggleRatings={view.toggleRatings}
            ratingsAvailable={view.ratingsAvailable}
            ratingsLoading={view.ratingsLoading}
          />
        </FilterSheet>
      )}
      {view.preview && (
        <CardPreview entry={view.preview} onClose={view.closePreview} step={view.previewStep}>
          <PreviewMove view={view} entry={view.preview} canHide={false} />
        </CardPreview>
      )}
    </div>
  );
};

const PoolTab = ({ view, onOpenFilters }: { view: BuilderView; onOpenFilters: () => void }) => {
  const [layout, setLayout] = usePreference<"strips" | "cards">("daily-sealed:pool-view", "cards");
  const areaRef = useRef<HTMLDivElement>(null);
  const zoom = usePhoneCardZoom(areaRef);
  const fullCards = layout === "cards";
  const groups = groupByColor(view.sideEntries);
  const ratingsOffered = view.ratingsAvailable || view.ratingsLoading;
  return (
    <div ref={areaRef} className="flex flex-col gap-3 px-2 pt-2" style={{ touchAction: PAN_ONLY }}>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <FilterGroup stacked joined>
            <ColorToggles
              filters={view.filters}
              onChange={view.setFilters}
              compact
              withColorless
              toggleClassName={SMALL_PHONE_TOGGLE}
              extraTogglesClassName="max-[429px]:hidden"
            />
          </FilterGroup>
          <FilterGroup stacked joined>
            <RarityToggles
              setCode={view.pool.setCode}
              filters={view.filters}
              onChange={view.setFilters}
              compact
              toggleClassName={SMALL_PHONE_TOGGLE}
            />
          </FilterGroup>
          <div className="ml-auto flex gap-1 min-[375px]:gap-2">
            {ratingsOffered && (
              <FilterToggle
                small
                active={view.ratings}
                onClick={view.toggleRatings}
                disabled={!view.ratingsAvailable}
                label="Show GIH WR"
                className={SMALL_PHONE_TOGGLE}
              >
                <span className="font-display text-[12px] tracking-[0.1em]">GIH</span>
              </FilterToggle>
            )}
            <FilterToggle small active={false} onClick={onOpenFilters} label="Filters" className={SMALL_PHONE_TOGGLE}>
              <SlidersHorizontal size={14} />
            </FilterToggle>
            <FilterToggle
              small
              active={fullCards}
              onClick={() => setLayout(fullCards ? "strips" : "cards")}
              label="Show full cards"
              className={SMALL_PHONE_TOGGLE}
            >
              <LayoutGrid size={14} />
            </FilterToggle>
          </div>
        </div>
        {view.sideEntries.length !== view.listedCount && (
          <PoolCount shown={view.sideEntries.length} total={view.listedCount} />
        )}
      </div>
      {groups.length === 0 && (
        <span className="py-6 text-center text-[13px] text-muted">No cards match these filters</span>
      )}
      {groups.map((group) =>
        fullCards ? (
          <CardGrid key={group.key} entries={group.entries} actions={view.sideActions} columns={zoom.poolColumns} />
        ) : (
          <StripList key={group.key} entries={group.entries} actions={view.sideActions} />
        ),
      )}
    </div>
  );
};

const DeckTab = ({ view }: { view: BuilderView }) => {
  const { builder } = view;
  const [deckLayout, setDeckLayout] = usePreference<DeckLayout>(DECK_LAYOUT_KEY, "piles");
  const areaRef = useRef<HTMLDivElement>(null);
  const zoom = usePhoneCardZoom(areaRef);
  const basicsKey = BASICS_PILE_KEY[builder.sort.deck];
  const runs = deckGroupRows(view);
  return (
    <div ref={areaRef} className="flex flex-col gap-3 px-2 pt-2" style={{ touchAction: PAN_ONLY }}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 landscape-phone:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] landscape-phone:items-center">
        <div className="rounded border border-border bg-surface px-2.5 py-2">
          <DeckSummary builder={builder} />
        </div>
        <div className="flex flex-col gap-3">
          <BasicsRow builder={builder} readOnly={false} />
          <DeckToggles builder={builder} deckLayout={deckLayout} onDeckLayout={setDeckLayout} />
        </div>
      </div>
      {builder.deck.length === 0 && view.basicCards.length === 0 && (
        <span className="py-6 text-center text-[13px] text-muted">Tap cards in the Pool to add them</span>
      )}
      {deckLayout === "names" && (
        <div className="flex flex-col gap-3">
          {landsLast(runs.flat(), basicsKey).map((group) => (
            <StripList key={group.key} entries={group.entries} actions={view.deckActions} />
          ))}
        </div>
      )}
      {runs.map((groups, run) => {
        const filled = groups.filter((group) => group.entries.length > 0);
        if (filled.length === 0 || deckLayout === "names") {
          return null;
        }
        return (
          <div key={run} className="-mx-2 overflow-x-auto px-2 pb-1">
            <div className="w-max">
              <ColumnRow
                groups={filled}
                setCode={view.pool.setCode}
                width={zoom.pileWidth}
                actions={view.deckActions}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

const DeckToggles = ({
  builder,
  deckLayout,
  onDeckLayout,
}: {
  builder: BuilderView["builder"];
  deckLayout: DeckLayout;
  onDeckLayout: (layout: DeckLayout) => void;
}) => (
  <div className="flex items-center gap-1 [&>*:first-child]:flex-1">
    <AutoLandsToggle builder={builder} />
    <FilterToggle small active={builder.split} onClick={builder.toggleSplit} label="Split creatures">
      <Rows2 size={15} />
    </FilterToggle>
    <FilterToggle
      small
      active={deckLayout === "piles"}
      onClick={() => onDeckLayout(deckLayout === "piles" ? "names" : "piles")}
      label="Show full cards"
    >
      <LayoutGrid size={15} />
    </FilterToggle>
  </div>
);

const PoolTitle = ({ setName, poolNumber }: { setName: string; poolNumber: number }) => {
  const slotRef = useRef<HTMLSpanElement>(null);
  const fullRef = useRef<HTMLSpanElement>(null);
  const slotWidth = useWidth(slotRef);
  const fullWidth = useWidth(fullRef);
  const fits = fullWidth <= slotWidth;
  return (
    <span ref={slotRef} className="relative min-w-0 flex-1 overflow-hidden whitespace-nowrap">
      <span ref={fullRef} aria-hidden className="invisible absolute">
        {setName.toUpperCase()} #{poolNumber}
      </span>
      {fits && <>{setName.toUpperCase()} </>}
      <span className="text-green">#{poolNumber}</span>
    </span>
  );
};

const PAN_ONLY = "pan-x pan-y";
const SMALL_PHONE_TOGGLE = "max-[374px]:min-w-[24px] max-[374px]:px-0";

const landsLast = (groups: CardGroup[], basicsKey: string) => {
  const isLandGroup = (group: CardGroup) => group.key === basicsKey || group.key === "land";
  const filled = groups.filter((group) => group.entries.length > 0);
  return [...filled.filter((group) => !isLandGroup(group)), ...filled.filter(isLandGroup)];
};

const PoolCount = ({ shown, total }: { shown: number; total: number }) => (
  <span className="flex items-baseline gap-1.5 font-num text-[13px] text-subtle">
    <span className="line-through">{total}</span>
    <span className="text-text">{shown}</span>
    <span>cards</span>
  </span>
);

const BottomBar = ({
  view,
  building,
  landscape,
  onShare,
  onVote,
  voteSlotRef,
}: {
  view: BuilderView;
  building: boolean;
  landscape: boolean;
  onShare: () => void;
  onVote: () => void;
  voteSlotRef: (slot: HTMLElement | null) => void;
}) => {
  const shareReady = !view.submitState.visible || view.submitState.saved;
  const shareFills = landscape && view.submitState.visible;
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex items-center gap-1.5 border-t border-border bg-surface px-2 py-2">
      {building && (
        <>
          <DeckCount size={view.builder.deckSize} />
          <IconButton label="Undo" onClick={view.builder.undo} disabled={!view.builder.canUndo}>
            <Undo2 size={16} />
          </IconButton>
        </>
      )}
      {building && canGoVote(view) ? (
        <button
          type="button"
          onClick={onVote}
          className={cn(
            "flex h-10 flex-1 items-center justify-center gap-2 rounded border font-display text-[14px] tracking-[0.14em]",
            SAVE_TONES.vote,
          )}
        >
          <Trophy size={16} />
          VOTE
        </button>
      ) : view.submitState.visible ? (
        <SaveButton view={view} wide={!shareFills} />
      ) : (
        <span ref={voteSlotRef} className="flex flex-1" />
      )}
      <button
        type="button"
        aria-label="Share"
        onClick={onShare}
        className={cn(
          "flex h-10 items-center justify-center gap-2 px-3 font-display text-[14px] tracking-[0.14em]",
          shareFills ? "flex-1" : "shrink-0",
          shareReady ? GREEN_CTA : "rounded border border-border bg-surface2 text-subtle",
        )}
      >
        <Share2 size={16} />
        SHARE
      </button>
    </div>
  );
};

const TabButton = ({
  active,
  onClick,
  label,
  count,
  voted = false,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number | string | null;
  voted?: boolean;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      "flex h-9 items-center justify-center gap-1.5 whitespace-nowrap px-2 text-[13px] tracking-[0.1em]",
      chipClass(active),
    )}
  >
    <span className={cn("inline-flex items-baseline gap-1.5 leading-none", voted && "text-gold")}>
      {voted && <Check size={13} strokeWidth={3} className="self-center" />}
      {label}
      {count !== null && <span className="font-num text-[13px]">{count}</span>}
    </span>
  </button>
);

const IconButton = ({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    onClick={onClick}
    disabled={disabled}
    className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-border2 text-subtle disabled:opacity-40"
  >
    {children}
  </button>
);

const FilterSheet = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => (
  <div className="fixed inset-0 z-[90] flex items-end bg-black/60" onClick={onClose}>
    <div
      className="max-h-[80vh] w-full overflow-y-auto rounded-t-lg border-t border-border bg-surface p-3"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-display text-[14px] tracking-[0.2em] text-subtle">FILTERS</h2>
        <IconButton label="Close" onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      {children}
    </div>
  </div>
);
