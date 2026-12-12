import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "../lib/use-body-scroll-lock";

export function CardImageModal({
  src, alt, onError, onClose,
}: { src: string; alt: string; onError: () => void; onClose: () => void }) {
  useBodyScrollLock();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <img
        src={src}
        alt={alt}
        onError={onError}
        className="max-h-[85vh] w-auto rounded-2xl shadow-2xl"
        style={{ aspectRatio: "488 / 680" }}
      />
    </div>,
    document.body,
  );
}
