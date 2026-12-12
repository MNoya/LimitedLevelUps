import { useEffect, type RefObject } from "react";
import { findScrollable } from "../lib/use-wheel-trap";

const DIRECTION_SLOP = 8;
const FRICTION_PER_FRAME = 0.95;
const FRAME_MS = 16;
const MIN_GLIDE_SPEED = 0.02;

export function useTouchScrollRelay(
  surfaceRef: RefObject<HTMLElement>,
  panelRef: RefObject<HTMLElement>,
  enabled: boolean,
) {
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!enabled || !surface) {
      return;
    }
    let list: HTMLElement | null = null;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocity = 0;
    let vertical = false;
    let glideFrame = 0;

    const stopGlide = () => {
      cancelAnimationFrame(glideFrame);
      glideFrame = 0;
    };

    const glide = (previousTime: number) => {
      glideFrame = requestAnimationFrame((now) => {
        if (!list) {
          return;
        }
        const elapsed = now - previousTime;
        const before = list.scrollTop;
        list.scrollTop += velocity * elapsed;
        velocity *= FRICTION_PER_FRAME ** (elapsed / FRAME_MS);
        if (Math.abs(velocity) > MIN_GLIDE_SPEED && list.scrollTop !== before) {
          glide(now);
        }
      });
    };

    const onTouchStart = (event: TouchEvent) => {
      stopGlide();
      vertical = false;
      list = null;
      const panel = panelRef.current;
      if (event.touches.length !== 1 || !panel) {
        return;
      }
      const target = findScrollable(panel);
      if (!target || target.contains(event.target as Node)) {
        return;
      }
      list = target;
      const touch = event.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      lastY = touch.clientY;
      lastTime = event.timeStamp;
      velocity = 0;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!list) {
        return;
      }
      const touch = event.touches[0];
      if (!vertical) {
        const dx = Math.abs(touch.clientX - startX);
        const dy = Math.abs(touch.clientY - startY);
        if (dx < DIRECTION_SLOP && dy < DIRECTION_SLOP) {
          return;
        }
        if (dx >= dy) {
          list = null;
          return;
        }
        vertical = true;
      }
      event.preventDefault();
      const delta = touch.clientY - lastY;
      const elapsed = Math.max(1, event.timeStamp - lastTime);
      list.scrollTop -= delta;
      velocity = 0.8 * (-delta / elapsed) + 0.2 * velocity;
      lastY = touch.clientY;
      lastTime = event.timeStamp;
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (!list || !vertical) {
        return;
      }
      const sinceLastMove = event.timeStamp - lastTime;
      if (sinceLastMove < 100 && Math.abs(velocity) > MIN_GLIDE_SPEED) {
        glide(performance.now());
      }
    };

    surface.addEventListener("touchstart", onTouchStart, { passive: true });
    surface.addEventListener("touchmove", onTouchMove, { passive: false });
    surface.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      stopGlide();
      surface.removeEventListener("touchstart", onTouchStart);
      surface.removeEventListener("touchmove", onTouchMove);
      surface.removeEventListener("touchend", onTouchEnd);
    };
  }, [enabled, surfaceRef, panelRef]);
}
