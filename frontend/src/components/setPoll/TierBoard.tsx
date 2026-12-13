import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { RotateCcw } from "lucide-react";
import type { CardImages } from "../../data/cardImages";
import { SET_POLL_YEAR } from "../../data/setPollMeta";
import {
  POLL_SETS,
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
import { prefersReducedMotion } from "../../lib/reduced-motion";
import { cn } from "../../lib/utils";
import { TabButton } from "../TabButton";
import { COMMUNITY_WIDTH, CommunityColumn, type CommunityNotice } from "./CommunityRanking";
import { SetArt, SetWordmark } from "./parts";
import { ShareButton, ShareTierListModal, useTierListImage } from "./ShareTierList";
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

  const boardRows = skippedSets.length > 0 ? [...TIERS, SKIP_TIER] : TIERS;
  const trayShown = !complete || !results;
  const skipCornerShown = !trayShown && skippedSets.length === 0;
  const membersOf = (tier: Tier) => {
    if (tier === SKIP_TIER) {
      return skippedSets;
    }
    const members = POLL_SETS.filter((set) => ballot[set.code] && tierOfScore(ballot[set.code]).label === tier.label);
    return members.sort((a, b) => rankInOrder(order, a.code) - rankInOrder(order, b.code));
  };

  function place(code: string, target: DropTarget | null) {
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
    const others = membersOf(tier).filter((set) => set.code !== code);
    const index = Math.min(target.index, others.length);
    onPlace(code, tier.score, others[index]?.code ?? null, others[index - 1]?.code ?? null);
  }

  const reset = () => {
    setHeld(null);
    onReset();
  };

  const shareImage = useTierListImage(
    boardRows.map((tier) => ({ tier, sets: membersOf(tier) })),
    images,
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
      sizeClass={sizeClass}
      set={set}
      images={images}
      held={held === set.code}
      lifted={dragged?.code === set.code}
      onPointerDown={(event) => startDrag(set.code, event)}
      onKeyPick={() => setHeld((current) => (current === set.code ? null : set.code))}
    />
  );

  const rowEntries = (tier: Tier) => {
    const members = membersOf(tier);
    const staying = members.filter((set) => set.code !== dragged?.code);
    const gapAt = target?.zone === tier.label ? target.index : null;
    const entries = staying.map((set) => tile(set, BOARD_TILE));
    if (gapAt !== null) {
      entries.splice(Math.min(gapAt, staying.length), 0, <Placeholder key={PLACEHOLDER} tier={tier} />);
    }
    const liftedHere = members.find((set) => set.code === dragged?.code);
    return liftedHere ? [...entries, tile(liftedHere, BOARD_TILE)] : entries;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 lg:gap-4">
      <div className="relative flex shrink-0 items-center gap-3">
        {complete ? (
          <ShareButton iconOnly onClick={() => setSharing(true)} className="absolute right-0 lg:hidden" />
        ) : null}
        <div className="flex flex-1 items-center gap-4">
          <h1 className="flex-1 font-display text-[28px] leading-none tracking-[0.06em] text-text max-lg:text-center lg:flex-none lg:text-[34px] xl:text-[44px]">
            RANK THE SETS OF <span className="text-green">{SET_POLL_YEAR}</span>
          </h1>
          {complete && results ? (
            <span className="hidden flex-1 justify-center lg:flex">
              <ShareButton iconOnly onClick={() => setSharing(true)} className="min-[1400px]:hidden" />
              <ShareButton onClick={() => setSharing(true)} className="max-[1399px]:hidden" />
            </span>
          ) : null}
        </div>
        {results ? (
          <div className={cn("hidden items-center justify-between lg:flex lg:shrink-0", COMMUNITY_WIDTH)}>
            <h2 className="font-display text-[26px] leading-none tracking-[0.08em] text-text xl:text-[32px]">COMMUNITY</h2>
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
          className={cn(
            "flex min-h-0 flex-1 flex-col gap-[5px]",
            showingCommunity && "max-lg:hidden",
          )}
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
              {rowEntries(tier)}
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
      {drag && dragged ? <DragGhost set={dragged} drag={dragRef.current ?? drag} ghostRef={ghostRef} images={images} /> : null}
      {voted ? <ResetButton onReset={reset} /> : null}
      {shareImage.stage}
      {sharing ? <ShareTierListModal image={shareImage} onClose={() => setSharing(false)} /> : null}
    </div>
  );
}

function TierRow({
  tier,
  targeted,
  choosing,
  onClick,
  corner,
  children,
}: {
  tier: Tier;
  targeted: boolean;
  choosing: boolean;
  onClick: () => void;
  corner: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-drop={tier.label}
      onClick={onClick}
      className={cn(
        "relative flex min-h-0 flex-[1_1_auto] bg-surface transition-colors",
        choosing && "cursor-pointer",
        targeted && "bg-surface2",
      )}
      style={targeted ? { boxShadow: `inset 0 0 0 2px ${tierColor(tier)}` } : undefined}
    >
      <span
        className={cn(
          "flex w-11 shrink-0 items-center justify-center font-display text-bg lg:w-24",
          tier === SKIP_TIER ? "text-[14px] tracking-[0.06em] lg:text-[28px]" : "text-[26px] lg:text-[52px]",
        )}
        style={{ backgroundColor: tierColor(tier) }}
      >
        {tier.label}
      </span>
      <GlideBox
        className="m-1 flex min-h-[calc(var(--tile-h)+4px)] flex-1 flex-wrap content-center gap-1 rounded-[2px] border border-dashed p-px transition-colors lg:m-1.5 lg:gap-1.5"
        style={{ borderColor: choosing && !targeted ? tierColor(tier, 0.9) : "transparent" }}
      >
        {children}
      </GlideBox>
      {corner}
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
        ...(targeted ? { backgroundColor: tierColor(SKIP_TIER, 0.35), boxShadow: `inset 0 0 0 1px ${tierColor(SKIP_TIER)}` } : {}),
      }}
    >
      {children}
      <span
        className={cn(
          "absolute inset-0 flex items-center justify-center font-display text-[14px] tracking-[0.14em] lg:text-[17px]",
          targeted && "text-text",
        )}
        style={targeted ? undefined : { color: tierColor(SKIP_TIER) }}
      >
        SKIP
      </span>
    </div>
  );
}

function GlideBox({ className, style, children }: { className: string; style?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) {
      return;
    }
    const still = prefersReducedMotion();
    const next = new Map<string, { x: number; y: number }>();
    for (const tile of box.querySelectorAll<HTMLElement>(`[${TILE_ATTR}]:not([${LIFTED_ATTR}])`)) {
      const key = tile.getAttribute(TILE_ATTR)!;
      const now = { x: tile.offsetLeft, y: tile.offsetTop };
      const before = positions.current.get(key);
      next.set(key, now);
      if (still || !before || (before.x === now.x && before.y === now.y)) {
        continue;
      }
      tile.animate(
        [{ transform: `translate(${before.x - now.x}px, ${before.y - now.y}px)` }, { transform: "translate(0, 0)" }],
        { duration: GLIDE_MS, easing: "ease-out" },
      );
    }
    positions.current = next;
  });
  return (
    <div ref={ref} data-tiles className={cn("relative", className)} style={style}>
      {children}
    </div>
  );
}

function Placeholder({ tier }: { tier: Tier }) {
  return (
    <span
      className={cn(BOARD_TILE, "shrink-0 border-2 border-dashed bg-white/5")}
      style={{ borderColor: tierColor(tier) }}
    />
  );
}

function ResetButton({ onReset }: { onReset: () => void }) {
  if (!import.meta.env.DEV) {
    return null;
  }
  return (
    <button
      type="button"
      onClick={onReset}
      className="fixed bottom-16 right-3 z-[100] flex h-8 items-center gap-1.5 rounded border border-border2 bg-bg/90 px-3 font-display text-[14px] tracking-[0.14em] text-subtle transition-colors hover:border-red hover:text-red"
    >
      <RotateCcw size={14} />
      RESET
    </button>
  );
}

const LAST_TIER = TIERS[TIERS.length - 1];
const TRAY = "tray";
const PLACEHOLDER = "placeholder";
const TILE_ATTR = "data-tile";
const LIFTED_ATTR = "data-lifted";
const GLIDE_MS = 150;
const DRAG_THRESHOLD_PX = 6;
const TRAY_TILE = "aspect-[1.7] w-full lg:aspect-auto lg:h-[88px] lg:w-[156px] xl:h-[104px] xl:w-[176px]";
const BOARD_TILE = "h-[var(--tile-h)] w-[calc(var(--tile-h)*1.7)]";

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

interface DropTarget {
  zone: string;
  index: number;
}

interface DragState {
  code: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  active: boolean;
  target: DropTarget | null;
}

function usePointerDrag({
  onDrop,
  onTap,
}: {
  onDrop: (code: string, target: DropTarget | null) => void;
  onTap: (code: string) => void;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onDrop, onTap });
  handlers.current = { onDrop, onTap };
  const dragging = drag !== null;

  const update = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  useEffect(() => {
    if (!dragging) {
      return;
    }
    let frame = 0;
    const settle = () => {
      frame = 0;
      const current = dragRef.current;
      if (!current) {
        return;
      }
      if (ghostRef.current) {
        ghostRef.current.style.transform = ghostTransform(current);
      }
      const moved = Math.hypot(current.x - current.startX, current.y - current.startY);
      const active = current.active || moved > DRAG_THRESHOLD_PX;
      const target = active ? dropTargetAt(current.x, current.y) : null;
      if (active !== current.active || !sameTarget(target, current.target)) {
        update({ ...current, active, target });
      }
    };
    const onMove = (event: PointerEvent) => {
      const current = dragRef.current!;
      dragRef.current = { ...current, x: event.clientX, y: event.clientY };
      frame ||= requestAnimationFrame(settle);
    };
    const onUp = (event: PointerEvent) => {
      const current = dragRef.current!;
      update(null);
      if (current.active) {
        handlers.current.onDrop(current.code, dropTargetAt(event.clientX, event.clientY));
      } else {
        handlers.current.onTap(current.code);
      }
    };
    const onCancel = () => update(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [dragging]);

  const startDrag = (code: string, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    update({
      code,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      active: false,
      target: null,
    });
  };

  return { drag, dragRef, ghostRef, startDrag };
}

const sameTarget = (a: DropTarget | null, b: DropTarget | null) => a?.zone === b?.zone && a?.index === b?.index;

const ghostTransform = (drag: DragState) =>
  `translate(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px) scale(1.08) rotate(-2deg)`;

function dropTargetAt(x: number, y: number): DropTarget | null {
  const zone = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]");
  if (!zone) {
    return null;
  }
  const box = zone.querySelector<HTMLElement>("[data-tiles]");
  if (!box) {
    return { zone: zone.dataset.drop!, index: 0 };
  }
  const origin = box.getBoundingClientRect();
  const tiles = box.querySelectorAll<HTMLElement>(`[${TILE_ATTR}]:not([${LIFTED_ATTR}])`);
  let index = 0;
  for (const tile of tiles) {
    const left = origin.left + tile.offsetLeft;
    const top = origin.top + tile.offsetTop;
    const above = y < top;
    const beforeMiddle = y <= top + tile.offsetHeight && x < left + tile.offsetWidth / 2;
    if (above || beforeMiddle) {
      return { zone: zone.dataset.drop!, index };
    }
    index += 1;
  }
  return { zone: zone.dataset.drop!, index };
}

function DragGhost({
  set,
  drag,
  ghostRef,
  images,
}: {
  set: PollSet;
  drag: DragState;
  ghostRef: RefObject<HTMLDivElement>;
  images: CardImages;
}) {
  return (
    <div
      ref={ghostRef}
      className="pointer-events-none fixed left-0 top-0 z-[200] overflow-hidden border border-gold shadow-[0_16px_40px_rgba(0,0,0,0.7)] will-change-transform"
      style={{ width: drag.width, height: drag.height, transform: ghostTransform(drag) }}
    >
      <TileFace set={set} images={images} />
    </div>
  );
}

function SetTile({
  set,
  sizeClass,
  images,
  held,
  lifted,
  onPointerDown,
  onKeyPick,
}: {
  set: PollSet;
  sizeClass: string;
  images: CardImages;
  held: boolean;
  lifted: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onKeyPick: () => void;
}) {
  return (
    <button
      type="button"
      {...{ [TILE_ATTR]: set.code }}
      {...(lifted ? { [LIFTED_ATTR]: "" } : {})}
      onPointerDown={onPointerDown}
      onClick={(event) => {
        event.stopPropagation();
        if (event.detail === 0) {
          onKeyPick();
        }
      }}
      className={cn(
        sizeClass,
        "relative shrink-0 cursor-grab touch-none select-none overflow-hidden border transition-[transform,box-shadow,filter,border-color] duration-150 ease-out lg:hover:z-10 lg:hover:scale-[1.04] lg:hover:border-white/60 lg:hover:shadow-[0_6px_18px_rgba(0,0,0,0.55)] lg:hover:brightness-110",
        held ? "border-gold ring-2 ring-gold" : "border-black/40",
        lifted && "pointer-events-none absolute left-0 top-0 opacity-0",
      )}
    >
      <TileFace set={set} images={images} />
    </button>
  );
}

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
