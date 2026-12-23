import { useEffect, useRef, type RefObject } from "react";

import { useIsLandscapePhone } from "../../lib/use-is-mobile";
import { usePreference } from "../../lib/use-preference";

const PHONE_ZOOM_KEY = "daily-sealed:phone-zoom";
const PHONE_ZOOM_LEVELS = [
  { poolColumns: 4, landscapePoolColumns: 8, pileWidth: 80 },
  { poolColumns: 3, landscapePoolColumns: 6, pileWidth: 104 },
  { poolColumns: 2, landscapePoolColumns: 4, pileWidth: 150 },
  { poolColumns: 1, landscapePoolColumns: 3, pileWidth: 210 },
];
const DEFAULT_LEVEL = 1;
const PINCH_STEP_RATIO = 1.3;

export const usePhoneCardZoom = (areaRef: RefObject<HTMLElement | null>) => {
  const landscape = useIsLandscapePhone();
  const [stored, setStored] = usePreference<string>(PHONE_ZOOM_KEY, String(DEFAULT_LEVEL));
  const storedLevel = Number(stored);
  const level = PHONE_ZOOM_LEVELS[storedLevel] ? storedLevel : DEFAULT_LEVEL;
  usePinchSteps(areaRef, (dir) => {
    const next = level + dir;
    if (PHONE_ZOOM_LEVELS[next]) {
      setStored(String(next));
    }
  });
  const zoom = PHONE_ZOOM_LEVELS[level];
  return { poolColumns: landscape ? zoom.landscapePoolColumns : zoom.poolColumns, pileWidth: zoom.pileWidth };
};

const usePinchSteps = (areaRef: RefObject<HTMLElement | null>, onStep: (dir: 1 | -1) => void) => {
  const stepRef = useRef(onStep);
  stepRef.current = onStep;
  useEffect(() => {
    const area = areaRef.current;
    if (!area) {
      return;
    }
    let anchor: number | null = null;
    const onTouchStart = (event: TouchEvent) => {
      anchor = event.touches.length === 2 ? fingerGap(event.touches) : null;
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 2 || anchor === null) {
        return;
      }
      event.preventDefault();
      const gap = fingerGap(event.touches);
      if (gap / anchor >= PINCH_STEP_RATIO) {
        stepRef.current(1);
        anchor = gap;
      } else if (anchor / gap >= PINCH_STEP_RATIO) {
        stepRef.current(-1);
        anchor = gap;
      }
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        anchor = null;
      }
    };
    const blockPageZoom = (event: Event) => event.preventDefault();
    area.addEventListener("touchstart", onTouchStart, { passive: true });
    area.addEventListener("touchmove", onTouchMove, { passive: false });
    area.addEventListener("touchend", onTouchEnd, { passive: true });
    area.addEventListener("touchcancel", onTouchEnd, { passive: true });
    area.addEventListener("gesturestart", blockPageZoom);
    return () => {
      area.removeEventListener("touchstart", onTouchStart);
      area.removeEventListener("touchmove", onTouchMove);
      area.removeEventListener("touchend", onTouchEnd);
      area.removeEventListener("touchcancel", onTouchEnd);
      area.removeEventListener("gesturestart", blockPageZoom);
    };
  }, [areaRef]);
};

const fingerGap = (touches: TouchList) =>
  Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
