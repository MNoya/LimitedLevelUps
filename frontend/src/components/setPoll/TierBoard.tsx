import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { CardImages } from "../../data/cardImages";
import { SET_POLL_YEAR } from "../../data/setPollMeta";
import {
  POLL_SETS,
  ALL_TIERS,
  SKIP_TIER,
  TIERS,
  ballotComplete,
  tierColor,
  tierOfScore,
  type Ballot,
  type CommunityResult,
  type PollSet,
  type Tier,
} from "../../data/setPoll";
import { cn } from "../../lib/utils";
import { TabButton } from "../TabButton";
import { COMMUNITY_WIDTH, CommunityColumn, type CommunityNotice } from "./CommunityRanking";
import { SetArt, SetWordmark } from "./parts";
import { ShareButton, ShareTierListModal, usePollShareSpec, useTierListImage } from "./ShareTierList";
import {
  BOARD_TILE,
  DragGhost,
  GlideBox,
  ResetButton,
  SetTile,
  TRAY,
  TierRow,
  dropNeighbors,
  rowEntries,
  usePointerDrag,
  type DropTarget,
} from "./tierParts";
import { fitTileHeight } from "./tileFit";

export function TierBoard({
  ballot,
  order,
  skipped,
  onPlace,
  onSkip,
  onClear,
  onReset,
  results,
  voters,
  notice,
  onSignIn,
  images,
  headerAction,
}: {
  ballot: Ballot;
  order: string[];
  skipped: string[];
  onPlace: (code: string, score: number, before: string | null, after: string | null) => void;
  onSkip: (code: string) => void;
  onClear: (code: string) => void;
  onReset: () => void;
  results: CommunityResult[] | null;
  voters: number | null;
  notice: CommunityNotice | null;
  onSignIn: (() => void) | null;
  images: CardImages;
  headerAction: ReactNode;
}) {
  const [held, setHeld] = useState<string | null>(null);
  const { drag, dragRef, ghostRef, startDrag } = usePointerDrag({
    onDrop: (code, target) => place(code, target),
    onTap: (code) => setHeld((current) => (current === code ? null : code)),
  });
  const skippedSets = POLL_SETS.filter((set) => !ballot[set.code] && skipped.includes(set.code));
  const unplaced = POLL_SETS.filter((set) => !ballot[set.code] && !skipped.includes(set.code));
  const [phoneView, setPhoneView] = useState<"mine" | "community">("mine");
  const [sharing, setSharing] = useState(false);
  const complete = ballotComplete(ballot, skipped);
  const voted = unplaced.length < POLL_SETS.length;

  useEffect(() => {
    setPhoneView(complete ? "community" : "mine");
  }, [complete]);

  const boardRows = skippedSets.length > 0 ? ALL_TIERS : TIERS;
  const trayShown = !complete || !results;
  const skipCornerShown = !trayShown && skippedSets.length === 0;
  const membersOf = (tier: Tier) => {
    if (tier === SKIP_TIER) {
      return skippedSets;
    }
    const members = POLL_SETS.filter((set) => ballot[set.code] && tierOfScore(ballot[set.code]).label === tier.label);
    return members.sort((a, b) => rankInOrder(order, a.code) - rankInOrder(order, b.code));
  };

  const place = (code: string, target: DropTarget | null) => {
    setHeld(null);
    if (!target) {
      return;
    }
    if (target.zone === TRAY) {
      onClear(code);
      return;
    }
    if (target.zone === SKIP_TIER.label) {
      onSkip(code);
      return;
    }
    const tier = TIERS.find((candidate) => candidate.label === target.zone)!;
    const { before, after } = dropNeighbors(membersOf(tier), code, target.index);
    onPlace(code, tier.score, before, after);
  };

  const reset = () => {
    setHeld(null);
    onReset();
  };

  const shareSpec = usePollShareSpec(images);
  const shareImage = useTierListImage(
    boardRows.map((tier) => ({ tier, sets: membersOf(tier) })),
    shareSpec,
    complete,
  );

  const showingCommunity = results !== null && phoneView === "community";
  const target = drag?.active ? drag.target : null;
  const choosing = held !== null || Boolean(drag?.active);
  const dragged = drag?.active ? POLL_SETS.find((set) => set.code === drag.code) : undefined;
  const { boardRef, tileHeight } = useBoardTileFit(
    boardRows.map(
      (tier) =>
        membersOf(tier).filter((set) => set.code !== dragged?.code).length + (target?.zone === tier.label ? 1 : 0),
    ),
  );

  const skipZoneProps = {
    targeted: target?.zone === SKIP_TIER.label,
    choosing,
    onClick: () => held && place(held, { zone: SKIP_TIER.label, index: 0 }),
  };

  const tile = (set: PollSet, sizeClass = TRAY_TILE) => (
    <SetTile
      key={set.code}
      code={set.code}
      sizeClass={sizeClass}
      held={held === set.code}
      lifted={dragged?.code === set.code}
      onPointerDown={(event) => startDrag(set.code, event)}
      onKeyPick={() => setHeld((current) => (current === set.code ? null : set.code))}
    >
      <TileFace set={set} images={images} />
    </SetTile>
  );

  const rowEntriesFor = (tier: Tier) =>
    rowEntries({
      tier,
      members: membersOf(tier),
      draggedCode: dragged?.code,
      target,
      tile: (set) => tile(set, BOARD_TILE),
      sizeClass: BOARD_TILE,
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 lg:gap-4">
      <div className="relative flex shrink-0 items-center gap-3">
        {complete ? (
          <ShareButton iconOnly onClick={() => setSharing(true)} className="absolute right-0 lg:hidden" />
        ) : null}
        {complete && headerAction ? <span className="absolute left-0 lg:hidden">{headerAction}</span> : null}
        <div className="flex flex-1 items-center gap-4">
          <h1 className="flex-1 font-display text-[28px] leading-none tracking-[0.06em] text-text max-lg:text-center lg:flex-none lg:text-[34px] xl:text-[44px]">
            RANK THE SETS OF <span className="text-green">{SET_POLL_YEAR}</span>
          </h1>
          {complete && results ? (
            <span className="hidden flex-1 justify-center gap-3 lg:flex">
              <ShareButton onClick={() => setSharing(true)} />
              {headerAction}
            </span>
          ) : null}
        </div>
        {results ? (
          <div className={cn("hidden items-center justify-between lg:flex lg:shrink-0", COMMUNITY_WIDTH)}>
            <h2 className="font-display text-[26px] leading-none tracking-[0.08em] text-text xl:text-[32px]">
              COMMUNITY
            </h2>
            {voters !== null ? (
              <span className="font-display text-[15px] tracking-[0.14em] text-subtle">{voters} VOTERS</span>
            ) : null}
          </div>
        ) : null}
      </div>
      {results ? (
        <div className="flex shrink-0 lg:hidden">
          <TabButton active={phoneView === "mine"} onClick={() => setPhoneView("mine")}>
            YOURS
          </TabButton>
          <TabButton active={phoneView === "community"} onClick={() => setPhoneView("community")}>
            COMMUNITY
          </TabButton>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col gap-2 lg:h-[calc(100dvh-266px)] lg:min-h-[460px] lg:flex-none lg:flex-row lg:gap-3">
        <div
          ref={boardRef}
          className={cn("flex min-h-0 flex-1 flex-col gap-[5px]", showingCommunity && "max-lg:hidden")}
          style={{ "--tile-h": `${tileHeight}px` } as CSSProperties}
        >
          {boardRows.map((tier) => (
            <TierRow
              key={tier.label}
              tier={tier}
              targeted={target?.zone === tier.label}
              choosing={choosing}
              onClick={() => held && place(held, { zone: tier.label, index: Number.MAX_SAFE_INTEGER })}
              corner={
                skipCornerShown && choosing && tier === LAST_TIER ? (
                  <SkipZone
                    {...skipZoneProps}
                    className="absolute inset-y-1.5 right-1.5 w-24 lg:inset-y-2 lg:right-2 lg:w-40"
                  />
                ) : null
              }
            >
              {rowEntriesFor(tier)}
            </TierRow>
          ))}
        </div>
        {trayShown ? (
          <div
            data-drop={TRAY}
            onClick={() => held && place(held, { zone: TRAY, index: 0 })}
            className={cn(
              "flex shrink-0 flex-col gap-1.5 border border-border bg-surface p-2 lg:w-[380px] lg:gap-2 lg:p-3",
              target?.zone === TRAY && "border-green",
            )}
          >
            <span className="font-display text-[14px] tracking-[0.14em] text-subtle lg:text-[17px] lg:text-text">
              DRAG EACH SET INTO A TIER
            </span>
            <GlideBox className="grid grid-cols-4 gap-1 lg:grid-cols-2 lg:gap-1.5">
              {unplaced.map((set) => tile(set))}
            </GlideBox>
            <SkipZone {...skipZoneProps} className="relative mt-auto grid grid-cols-4 gap-1 lg:grid-cols-2 lg:gap-1.5">
              <span className={cn(TRAY_TILE, "invisible")} />
            </SkipZone>
          </div>
        ) : null}
        {results ? (
          <CommunityColumn
            results={results}
            voters={voters}
            notice={notice}
            onSignIn={onSignIn}
            images={images}
            className={cn("max-lg:min-h-0 max-lg:flex-1", !showingCommunity && "max-lg:hidden")}
          />
        ) : null}
      </div>
      {drag && dragged ? (
        <DragGhost drag={dragRef.current ?? drag} ghostRef={ghostRef}>
          <TileFace set={dragged} images={images} />
        </DragGhost>
      ) : null}
      {voted ? <ResetButton onReset={reset} /> : null}
      {shareImage.stage}
      {sharing ? <ShareTierListModal image={shareImage} onClose={() => setSharing(false)} /> : null}
    </div>
  );
}

function SkipZone({
  targeted,
  choosing,
  onClick,
  className,
  children,
}: {
  targeted: boolean;
  choosing: boolean;
  onClick: () => void;
  className: string;
  children?: ReactNode;
}) {
  return (
    <div
      data-drop={SKIP_TIER.label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        "border transition-colors",
        targeted ? "border-solid" : "border-dashed bg-surface",
        choosing && "cursor-pointer",
        className,
      )}
      style={{
        borderColor: tierColor(SKIP_TIER, targeted || choosing ? 1 : 0.6),
        ...(targeted
          ? { backgroundColor: tierColor(SKIP_TIER, 0.35), boxShadow: `inset 0 0 0 1px ${tierColor(SKIP_TIER)}` }
          : {}),
      }}
    >
      {children}
      <span
        className={cn(
          "absolute inset-0 flex items-center justify-center text-center font-display text-[14px] tracking-[0.14em] lg:text-[17px]",
          targeted ? "text-text" : "text-muted",
        )}
      >
        {SKIP_TIER.label}
      </span>
    </div>
  );
}

const LAST_TIER = TIERS[TIERS.length - 1];
const TRAY_TILE = "aspect-[1.7] w-full lg:aspect-auto lg:h-[88px] lg:w-[156px] xl:h-[104px] xl:w-[176px]";

function useBoardTileFit(counts: number[]) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [tileHeight, setTileHeight] = useState(0);
  const key = counts.join(",");
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) {
      return;
    }
    const measure = () => {
      const box = board.querySelector<HTMLElement>("[data-tiles]");
      if (!box || board.clientHeight === 0) {
        return;
      }
      const style = getComputedStyle(box);
      setTileHeight(
        fitTileHeight({
          boardHeight: board.clientHeight,
          rowGap: parseFloat(getComputedStyle(board).rowGap) || 0,
          boxWidth: box.clientWidth - 2,
          boxChrome: parseFloat(style.marginTop) + parseFloat(style.marginBottom) + 4,
          tileGap: parseFloat(style.rowGap) || 0,
          counts: key.split(",").map(Number),
        }),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    return () => observer.disconnect();
  }, [key]);
  return { boardRef, tileHeight };
}

const rankInOrder = (order: string[], code: string) => {
  const index = order.indexOf(code);
  return index === -1 ? order.length + POLL_SETS.findIndex((set) => set.code === code) : index;
};

const TileFace = memo(function TileFace({ set, images }: { set: PollSet; images: CardImages }) {
  return (
    <>
      <SetArt set={set} images={images} className="pointer-events-none absolute inset-0" />
      <span className="pointer-events-none absolute inset-0 bg-black/30" />
      <SetWordmark
        set={set}
        className="pointer-events-none absolute inset-1 h-[calc(100%-8px)] w-[calc(100%-8px)] lg:inset-1.5 lg:h-[calc(100%-12px)] lg:w-[calc(100%-12px)]"
      />
    </>
  );
});
