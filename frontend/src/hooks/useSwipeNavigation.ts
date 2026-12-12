import { useEffect, useRef } from "react";

const MIN_DISTANCE = 50;
const MAX_DURATION_MS = 600;
const HORIZONTAL_RATIO = 1.5;

export function useSwipeNavigation<T extends HTMLElement>(
  enabled: boolean,
  onPrev: (() => void) | undefined,
  onNext: (() => void) | undefined,
) {
  const ref = useRef<T>(null);
  const handlers = useRef({ onPrev, onNext });
  handlers.current = { onPrev, onNext };

  useEffect(() => {
    const surface = ref.current;
    if (!enabled || !surface) {
      return;
    }
    let start: { x: number; y: number; time: number } | null = null;

    const onTouchStart = (event: TouchEvent) => {
      event.stopPropagation();
      if (event.touches.length !== 1) {
        start = null;
        return;
      }
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
    };

    const onTouchEnd = (event: TouchEvent) => {
      event.stopPropagation();
      if (!start) {
        return;
      }
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const quick = event.timeStamp - start.time <= MAX_DURATION_MS;
      start = null;
      if (!quick || Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * HORIZONTAL_RATIO) {
        return;
      }
      if (dx < 0) {
        handlers.current.onNext?.();
      } else {
        handlers.current.onPrev?.();
      }
    };

    const onTouchCancel = () => {
      start = null;
    };

    surface.addEventListener("touchstart", onTouchStart, { passive: true });
    surface.addEventListener("touchend", onTouchEnd, { passive: true });
    surface.addEventListener("touchcancel", onTouchCancel, { passive: true });
    return () => {
      surface.removeEventListener("touchstart", onTouchStart);
      surface.removeEventListener("touchend", onTouchEnd);
      surface.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [enabled]);

  return ref;
}
