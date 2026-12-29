import {
  Fragment,
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ALL_TIERS, SKIP_TIER, TIERS } from "../../data/setPoll";
import { MOUSE_HOVERS } from "../../lib/pointer";
import { useAddedSets } from "../../data/addedSets";
import { nonArenaSet, withPlacedNonArena } from "../../data/setHistory";
import { isPlaced, tierMembers, type SetTiers, type SetTiersEdit } from "../../data/setTiers";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsLandscapePhone, useIsMobile } from "../../lib/use-is-mobile";
import { cn } from "../../lib/utils";
import type { SetSummary } from "../../types/leaderboard";
import {
  DragGhost,
  SetTile,
  TRAY,
  TierRow,
  dropNeighbors,
  rowEntries,
  usePointerDrag,
  type DropTarget,
  type StartDrag,
  type Swipe,
} from "../setPoll/tierParts";
import { useTileFit } from "./boardTileFit";
import { DIDNT_PLAY_CAPTION, GlyphFace } from "./parts";
import { HeadingRow } from "./SetTiersHeading";
import { SetNameTooltip } from "./SetNameTooltip";
import { SetTray, type TrayLayout } from "./SetTray";
import { setsByYear } from "./setGroups";

export interface VotingTile {
  set: SetSummary;
  tooltipOff: boolean;
  startDrag: StartDrag;
}

interface BoardVoting {
  onVote: (code: string, score: number) => void;
  renderTile: (tile: VotingTile) => ReactNode;
  skipCaption: ReactNode;
  lastTile: ReactNode;
}

export function SetTiersBoard({
  sets,
  tiers,
  edit,
  header,
  footer,
  voting,
}: {
  sets: SetSummary[];
  tiers: SetTiers;
  edit: SetTiersEdit | null;
  header: ReactNode;
  footer?: ReactNode;
  voting?: BoardVoting;
}) {
  const [held, setHeld] = useState<string | null>(null);
  const [added, setAdded] = useAddedSets();
  const toggleHeld = useCallback((code: string) => setHeld((current) => (current === code ? null : code)), []);
  const { drag, dragRef, ghostRef, startDrag } = usePointerDrag({
    onDrop: (code, target) => place(code, target),
    onTap: toggleHeld,
  });
  const phone = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);
  const landscape = useIsLandscapePhone() && phone;
  const layout: TrayLayout = landscape ? "side" : phone ? "dock" : "desktop";
  const members = useMemo(() => tierMembers(withPlacedNonArena(sets, tiers), tiers), [sets, tiers]);
  const dragging = Boolean(drag?.active);
  const tooltipOff = dragging && MOUSE_HOVERS;
  const target = dragging ? drag!.target : null;
  const choosing = held !== null || dragging;
  const draggedCode = drag?.active ? drag.code : undefined;
  const dragged = draggedCode === undefined ? undefined : setByCode(sets, draggedCode);
  const moved = voting ? undefined : dragged;
  const rows = edit || members.get(SKIP_TIER)!.length > 0 ? ALL_TIERS : TIERS;

  const place = useCallback(
    (code: string, target: DropTarget | null) => {
      setHeld(null);
      if (!target) {
        return;
      }
      const tier = ALL_TIERS.find((candidate) => candidate.label === target.zone);
      if (voting && tier) {
        voting.onVote(code, tier.score);
      }
      if (!edit) {
        return;
      }
      if (!tier) {
        edit.clear(code);
        if (!sets.some((set) => set.code === code)) {
          setAdded((current) => (current.includes(code) ? current : [...current, code]));
        }
        return;
      }
      const { before, after } = dropNeighbors(members.get(tier)!, code, target.index);
      edit.place(code, tier.score, before, after);
    },
    [voting, edit, sets, members, setAdded],
  );

  const editableTile = useCallback(
    (set: SetSummary, swipe?: Swipe) => (
      <EditableTile
        key={set.code}
        set={set}
        held={held === set.code}
        lifted={draggedCode === set.code}
        swipe={swipe}
        tooltipOff={tooltipOff}
        startDrag={startDrag}
        onPick={toggleHeld}
      />
    ),
    [held, draggedCode, tooltipOff, startDrag, toggleHeld],
  );

  const readOnlyTile = (set: SetSummary) => (
    <Fragment key={set.code}>
      {voting ? (
        voting.renderTile({ set, tooltipOff, startDrag })
      ) : (
        <ReadOnlyTile set={set}>
          <SetNameTooltip set={set} />
        </ReadOnlyTile>
      )}
    </Fragment>
  );

  const trayTile = useCallback(
    (set: SetSummary) => {
      const swipe = TRAY_SWIPE[layout];
      if (isPlaced(tiers, set.code)) {
        return <PlacedSlot key={set.code} set={set} tooltipOff={tooltipOff} />;
      }
      return (
        <Fragment key={set.code}>
          {draggedCode === set.code ? <LiftedSlot /> : null}
          {editableTile(set, swipe)}
        </Fragment>
      );
    },
    [layout, tiers, draggedCode, tooltipOff, editableTile],
  );
  const returnHeld = useCallback(() => held && place(held, { zone: TRAY, index: 0 }), [held, place]);
  const startPickerDrag = useCallback(
    (code: string, event: PointerEvent<HTMLElement>, onTap: () => void) =>
      startDrag(code, event, { swipe: "y", onTap }),
    [startDrag],
  );

  const rowCounts = rows.map(
    (tier) =>
      members.get(tier)!.filter((set) => set.code !== moved?.code).length +
      (moved && target?.zone === tier.label ? 1 : 0) +
      (voting && tier === SKIP_TIER ? 1 : 0),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const tileFit = useTileFit(
    rootRef,
    rowsRef,
    rowCounts,
    setsByYear(sets).map(([, yearSets]) => yearSets.length),
    edit !== null,
    phone,
  );

  const board = (
    <div
      ref={rootRef}
      className={cn(
        "flex min-h-0 flex-1 select-none gap-2 [--tile-h:46px] lg:flex-row lg:gap-4 lg:[--tile-h:52px]",
        !landscape && "flex-col",
      )}
      style={
        tileFit ? ({ "--tile-h": `${tileFit.tray}px`, "--tier-h": `${tileFit.tier}px` } as CSSProperties) : undefined
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 lg:gap-[14px]">
        <HeadingRow>{header}</HeadingRow>
        <div
          ref={rowsRef}
          data-drag-scroll
          className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain max-lg:[&>*]:shrink-0 lg:gap-[5px]"
          style={tileFit ? ({ "--tile-h": "var(--tier-h)" } as CSSProperties) : undefined}
        >
          {rows.map((tier) => (
            <TierRow
              key={tier.label}
              tier={tier}
              caption={tier === SKIP_TIER ? (voting?.skipCaption ?? DIDNT_PLAY_CAPTION) : tier.label}
              targeted={target?.zone === tier.label}
              choosing={choosing}
              droppable={!(voting && tier === SKIP_TIER)}
              evenGaps
              onClick={() => held && place(held, { zone: tier.label, index: Number.MAX_SAFE_INTEGER })}
            >
              {rowEntries({
                tier,
                members: members.get(tier)!,
                draggedCode: moved?.code,
                target: voting ? null : target,
                tile: (set) => (edit ? editableTile(set) : readOnlyTile(set)),
                sizeClass: SQUARE_TILE,
              })}
              {tier === SKIP_TIER ? voting?.lastTile : null}
            </TierRow>
          ))}
        </div>
      </div>
      {edit ? (
        <div className="flex shrink-0 lg:h-full">
          <SetTray
            layout={layout}
            sets={sets}
            tiers={tiers}
            targeted={target?.zone === TRAY}
            holding={held !== null}
            tile={trayTile}
            onReturn={returnHeld}
            onRemove={edit.clear}
            added={added}
            onAddedChange={setAdded}
            dragging={dragging}
            onPickerPointerDown={startPickerDrag}
          />
        </div>
      ) : null}
      {drag && dragged ? (
        <DragGhost drag={dragRef.current ?? drag} ghostRef={ghostRef}>
          <BoardFace set={dragged} />
        </DragGhost>
      ) : null}
    </div>
  );
  return (
    <>
      {board}
      {landscape ? null : footer}
    </>
  );
}

const EditableTile = memo(
  ({
    set,
    held,
    lifted,
    swipe,
    tooltipOff,
    startDrag,
    onPick,
  }: {
    set: SetSummary;
    held: boolean;
    lifted: boolean;
    swipe?: Swipe;
    tooltipOff: boolean;
    startDrag: StartDrag;
    onPick: (code: string) => void;
  }) => (
    <SetTile
      code={set.code}
      sizeClass={SQUARE_TILE}
      held={held}
      lifted={lifted}
      swipe={swipe}
      onPointerDown={(event) => startDrag(set.code, event, { swipe })}
      onKeyPick={() => onPick(set.code)}
    >
      <BoardFace set={set} />
      <SetNameTooltip set={set} disabled={tooltipOff} />
    </SetTile>
  ),
);

export function ReadOnlyTile({ set, children }: { set: SetSummary; children?: ReactNode }) {
  return (
    <span className={cn(SQUARE_TILE, "relative shrink-0 overflow-hidden border border-black/40")}>
      <BoardFace set={set} />
      {children}
    </span>
  );
}

function BoardFace({ set }: { set: SetSummary }) {
  return (
    <GlyphFace
      set={set}
      glyphSize="calc(var(--tile-h) * 0.46)"
      codeStyle={{
        fontSize: "max(var(--code-min), calc(var(--tile-h) * 0.17))",
        position: "relative",
        top: "max(0px, calc((var(--tile-h) - 56px) * 0.12))",
      }}
      className="pointer-events-none absolute inset-0 [--code-min:12px] lg:[--code-min:14px]"
    />
  );
}

function LiftedSlot() {
  return <span className={cn(SQUARE_TILE, "shrink-0 border-2 border-dashed border-border2")} />;
}

const PlacedSlot = memo(({ set, tooltipOff }: { set: SetSummary; tooltipOff: boolean }) => (
  <span className={cn(SQUARE_TILE, "relative shrink-0 overflow-hidden border border-dashed border-border2 opacity-30")}>
    <BoardFace set={set} />
    <SetNameTooltip set={set} disabled={tooltipOff} />
  </span>
));

const setByCode = (arenaSets: SetSummary[], code: string): SetSummary =>
  arenaSets.find((set) => set.code === code) ?? nonArenaSet(code);

const TRAY_SWIPE: Partial<Record<TrayLayout, Swipe>> = { dock: "x", side: "y" };
const SQUARE_TILE = "size-[var(--tile-h)]";
