import {
  useCallback,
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
import { SKIP_TIER, tierColor, type Tier } from "../../data/setPoll";
import { prefersReducedMotion } from "../../lib/reduced-motion";
import { cn } from "../../lib/utils";

export const BOARD_TILE = "h-[var(--tile-h)] w-[calc(var(--tile-h)*1.7)]";
export const TRAY = "tray";

export function TierRow({
  tier,
  caption = tier.label,
  targeted,
  choosing: boardChoosing,
  droppable = true,
  onClick,
  corner,
  evenGaps = false,
  children,
}: {
  tier: Tier;
  caption?: ReactNode;
  targeted: boolean;
  choosing: boolean;
  droppable?: boolean;
  onClick: () => void;
  corner?: ReactNode;
  evenGaps?: boolean;
  children: ReactNode;
}) {
  const choosing = boardChoosing && droppable;
  const Label = choosing ? "button" : "span";
  return (
    <div
      data-drop={droppable ? tier.label : undefined}
      onClick={onClick}
      className={cn(
        "relative flex select-none bg-surface transition-colors",
        evenGaps ? "flex-[1_0_auto]" : "min-h-0 flex-[1_1_auto]",
        choosing && "cursor-pointer",
        targeted && "bg-surface2",
      )}
      style={targeted ? { boxShadow: `inset 0 0 0 2px ${tierColor(tier)}` } : undefined}
    >
      <Label
        {...(choosing ? { type: "button", "aria-label": `Place in ${tier.label}` } : {})}
        className={cn(
          "flex w-11 shrink-0 items-center justify-center font-display lg:w-24",
          tier === SKIP_TIER
            ? "border border-border2 text-center text-[12px] leading-[1.1] text-muted lg:text-[22px]"
            : "text-[26px] leading-none text-bg lg:text-[52px]",
        )}
        style={tier === SKIP_TIER ? undefined : { backgroundColor: tierColor(tier) }}
      >
        {caption}
      </Label>
      <GlideBox
        className={cn(
          "flex min-h-[calc(var(--tile-h)+4px)] flex-1 flex-wrap content-center gap-1 rounded-[2px] border border-dashed p-px transition-colors lg:gap-1.5",
          evenGaps ? "m-0.5 lg:m-1" : "m-1 lg:m-1.5",
        )}
        style={{ borderColor: choosing && !targeted ? tierColor(tier, 0.9) : "transparent" }}
      >
        {children}
      </GlideBox>
      {corner}
    </div>
  );
}

export function ResetButton({ onReset }: { onReset: () => void }) {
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

export function dropNeighbors(members: { code: string }[], code: string, index: number) {
  const others = members.filter((member) => member.code !== code);
  const at = Math.min(index, others.length);
  return { before: others[at]?.code ?? null, after: others[at - 1]?.code ?? null };
}

export function rowEntries<S extends { code: string }>({
  tier,
  members,
  draggedCode,
  target,
  tile,
  sizeClass,
}: {
  tier: Tier;
  members: S[];
  draggedCode: string | undefined;
  target: DropTarget | null;
  tile: (set: S) => ReactNode;
  sizeClass: string;
}): ReactNode[] {
  const staying = members.filter((set) => set.code !== draggedCode);
  const entries = staying.map(tile);
  if (target?.zone === tier.label) {
    entries.splice(
      Math.min(target.index, staying.length),
      0,
      <Placeholder key={PLACEHOLDER} tier={tier} sizeClass={sizeClass} />,
    );
  }
  const liftedHere = members.find((set) => set.code === draggedCode);
  return liftedHere ? [...entries, tile(liftedHere)] : entries;
}

export function GlideBox({
  className,
  style,
  children,
}: {
  className: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) {
      return;
    }
    const still = prefersReducedMotion();
    const next = new Map<string, { x: number; y: number }>();
    const moves: { tile: HTMLElement; dx: number; dy: number }[] = [];
    for (const tile of box.querySelectorAll<HTMLElement>(`[${TILE_ATTR}]:not([${LIFTED_ATTR}])`)) {
      const key = tile.getAttribute(TILE_ATTR)!;
      const now = { x: tile.offsetLeft, y: tile.offsetTop };
      const before = positions.current.get(key);
      next.set(key, now);
      if (!still && before && (before.x !== now.x || before.y !== now.y)) {
        moves.push({ tile, dx: before.x - now.x, dy: before.y - now.y });
      }
    }
    for (const { tile, dx, dy } of moves) {
      tile.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], {
        duration: GLIDE_MS,
        easing: "ease-out",
      });
    }
    positions.current = next;
  });
  return (
    <div ref={ref} data-tiles className={cn("relative", className)} style={style}>
      {children}
    </div>
  );
}

export function Placeholder({ tier, sizeClass }: { tier: Tier; sizeClass: string }) {
  return (
    <span
      className={cn(sizeClass, "shrink-0 border-2 border-dashed bg-white/5")}
      style={{ borderColor: tierColor(tier) }}
    />
  );
}

export function SetTile({
  code,
  sizeClass,
  held,
  lifted,
  swipe,
  onPointerDown,
  onKeyPick,
  children,
}: {
  code: string;
  sizeClass: string;
  held: boolean;
  lifted: boolean;
  swipe?: Swipe;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onKeyPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={held}
      {...{ [TILE_ATTR]: code }}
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
        "relative shrink-0 cursor-grab select-none overflow-hidden border transition-[transform,box-shadow,filter,border-color] duration-150 ease-out lg:hover:z-10 lg:hover:scale-[1.04] lg:hover:border-white/60 lg:hover:shadow-[0_6px_18px_rgba(0,0,0,0.55)] lg:hover:brightness-110",
        swipe ? SWIPE_CLASS[swipe] : "touch-none",
        held ? "border-gold ring-2 ring-gold" : "border-black/40",
        lifted && "pointer-events-none absolute left-0 top-0 opacity-0",
      )}
    >
      {children}
    </button>
  );
}

export function DragGhost({
  drag,
  ghostRef,
  children,
}: {
  drag: DragState;
  ghostRef: RefObject<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      ref={ghostRef}
      className="pointer-events-none fixed left-0 top-0 z-[200] overflow-hidden border border-gold shadow-[0_16px_40px_rgba(0,0,0,0.7)] will-change-transform"
      style={{ width: drag.width, height: drag.height, transform: ghostTransform(drag) }}
    >
      {children}
    </div>
  );
}

export interface DropTarget {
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
  scrollAxis: Swipe | null;
  onTap?: () => void;
}

export type Swipe = "x" | "y";

interface DragSource {
  swipe?: Swipe;
  onTap?: () => void;
}

export type StartDrag = (code: string, event: ReactPointerEvent<HTMLElement>, source?: DragSource) => void;

export function usePointerDrag({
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

  const update = useCallback((next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  }, []);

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
      const active =
        current.active || (current.scrollAxis ? movedAcross(current, current.scrollAxis) : hasMoved(current));
      const under = active ? document.elementFromPoint(current.x, current.y) : null;
      const target = dropTargetAt(under, current.x, current.y);
      if (ghostRef.current) {
        ghostRef.current.style.transform = ghostTransform(current);
      }
      if (scrollNearEdge(under, current.y)) {
        frame = requestAnimationFrame(settle);
      }
      if (active !== current.active || !sameTarget(target, current.target)) {
        update({ ...current, active, target });
      }
    };
    const onMove = (event: PointerEvent) => {
      const current = dragRef.current!;
      dragRef.current = { ...current, x: event.clientX, y: event.clientY };
      frame ||= requestAnimationFrame(settle);
    };
    const onHold = () => {
      const current = dragRef.current;
      if (current?.scrollAxis && !hasMoved(current)) {
        update({ ...current, active: true });
      }
    };
    const onUp = (event: PointerEvent) => {
      const current = { ...dragRef.current!, x: event.clientX, y: event.clientY };
      update(null);
      if (current.active && !(current.scrollAxis && !hasMoved(current))) {
        const under = document.elementFromPoint(event.clientX, event.clientY);
        handlers.current.onDrop(current.code, dropTargetAt(under, event.clientX, event.clientY));
      } else if (current.onTap) {
        current.onTap();
      } else {
        handlers.current.onTap(current.code);
      }
    };
    const onCancel = () => update(null);
    const holdTimer = window.setTimeout(onHold, HOLD_MS);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(holdTimer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [dragging, update]);

  useEffect(() => {
    const keepDragging = (event: TouchEvent) => {
      if (dragRef.current?.active && event.cancelable) {
        event.preventDefault();
      }
    };
    window.addEventListener("touchmove", keepDragging, { passive: false });
    return () => window.removeEventListener("touchmove", keepDragging);
  }, []);

  const startDrag: StartDrag = useCallback(
    (code, event, source = {}) => {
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
        scrollAxis: event.pointerType === "touch" ? (source.swipe ?? null) : null,
        onTap: source.onTap,
      });
    },
    [update],
  );

  return { drag, dragRef, ghostRef, startDrag };
}

const hasMoved = (drag: DragState) => Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > DRAG_THRESHOLD_PX;

const movedAcross = (drag: DragState, scrollAxis: Swipe) => {
  const sideways = Math.abs(drag.x - drag.startX);
  const upright = Math.abs(drag.y - drag.startY);
  const [across, along] = scrollAxis === "y" ? [sideways, upright] : [upright, sideways];
  return across > DRAG_THRESHOLD_PX && across > along;
};

const sameTarget = (a: DropTarget | null, b: DropTarget | null) => a?.zone === b?.zone && a?.index === b?.index;

const ghostTransform = (drag: DragState) =>
  `translate(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px) scale(1.08) rotate(-2deg)`;

function dropTargetAt(under: Element | null, x: number, y: number): DropTarget | null {
  const zone = under?.closest<HTMLElement>("[data-drop]");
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

const scrollNearEdge = (under: Element | null, y: number): boolean => {
  const box = under?.closest<HTMLElement>("[data-drag-scroll]");
  if (!box) {
    return false;
  }
  const edge = 36;
  const speed = 6;
  const { top, bottom } = box.getBoundingClientRect();
  const before = box.scrollTop;
  if (y < top + edge) {
    box.scrollTop -= speed;
  } else if (y > bottom - edge) {
    box.scrollTop += speed;
  }
  return box.scrollTop !== before;
};

const SWIPE_CLASS = { x: "touch-pan-x", y: "touch-pan-y" };
const PLACEHOLDER = "placeholder";
export const TILE_ATTR = "data-tile";
export const LIFTED_ATTR = "data-lifted";
const GLIDE_MS = 150;
const DRAG_THRESHOLD_PX = 6;
const HOLD_MS = 300;
