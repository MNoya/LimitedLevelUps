import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { cn } from "../lib/utils";
import {
  LATEST_FEATURE,
  LATEST_FEATURE_HREF,
  WHATS_NEW_ENTRIES,
  markWhatsNewSeen,
  plainText,
  useWhatsNewUnseen,
} from "../data/whatsNew";
import { ArrowRight, Megaphone } from "./Icons";
import { Tooltip } from "./Tooltip";
import { WhatsNewItemRow } from "./WhatsNewItemRow";

const PREVIEW_ENTRY_COUNT = 3;

export const UpdatesButton = () => {
  const location = useLocation();
  const unseen = useWhatsNewUnseen();
  const [open, setOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const entries = WHATS_NEW_ENTRIES.slice(0, PREVIEW_ENTRY_COUNT);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }
    markWhatsNewSeen();
    const closeOnOutsideTap = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideTap);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideTap);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  if (entries.length === 0) {
    return null;
  }

  return (
    <div ref={ref} className="relative">
      <Tooltip label="What's New" side="bottom" open={tooltipOpen && !open} onOpenChange={setTooltipOpen}>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-label="What's New"
          aria-expanded={open}
          className={cn(
            "relative w-12 h-12 shrink-0 flex items-center justify-center cursor-pointer transition-colors",
            open ? "bg-surface text-green" : "text-text bg-transparent hover:bg-surface hover:text-green",
          )}
        >
          <Megaphone size={22} />
          {unseen && !open && !LATEST_FEATURE_HREF && <WhatsNewDot />}
        </button>
      </Tooltip>
      {unseen && !open && <LatestFeatureTip />}
      {open && (
        <div className="absolute right-0 top-full z-50 pt-2">
          <div className="w-[360px] max-w-[calc(100vw-24px)] bg-surface border border-border2 rounded-lg shadow-xl shadow-black/40 animate-fadeUpIn">
            <div className="flex items-center justify-between pl-4 pr-2 pt-2 pb-1.5 border-b border-border">
              <span className="font-display text-[16px] tracking-[0.14em] text-text">WHAT'S NEW</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded text-subtle cursor-pointer transition-colors hover:bg-bg hover:text-text"
              >
                <X size={18} />
              </button>
            </div>
            <div className="menu-scrollbar max-h-[60vh] overflow-y-auto">
              {entries.map((entry) => (
                <section key={entry.date} className="px-4 py-3 border-b border-border last:border-b-0">
                  <div className="pb-2 text-[13px] text-subtle">{entry.label}</div>
                  <ul className="flex flex-col gap-2.5">
                    {entry.items.map((item) => (
                      <WhatsNewItemRow key={item.text} item={item} compact onNavigate={() => setOpen(false)} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <Link
              to="/whats-new"
              onClick={() => setOpen(false)}
              className="flex items-center gap-1.5 rounded-b-lg border-t border-border px-4 py-2.5 font-display text-[15px] tracking-[0.08em] text-green no-underline transition-colors hover:bg-surface2"
            >
              See all updates <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};

const LatestFeatureTip = () => {
  if (!LATEST_FEATURE || !LATEST_FEATURE_HREF) {
    return null;
  }
  return (
    <div role="status" className="absolute right-0 top-full z-40 mt-3 w-max max-w-[260px] font-body">
      <div className="relative animate-fadeUpIn">
        <span
          aria-hidden
          className="absolute -top-[6px] right-[18px] h-3 w-3 rotate-45 border-l border-t border-green bg-surface"
        />
        <div className="flex items-start gap-1 rounded-md border border-green bg-surface py-2 pl-3 pr-1 shadow-xl shadow-black/40">
          <Link
            to={LATEST_FEATURE_HREF}
            onClick={markWhatsNewSeen}
            className="py-0.5 text-[14px] leading-snug text-text no-underline hover:text-green"
          >
            <span className="mr-1.5 font-semibold text-green">New</span>
            {plainText(LATEST_FEATURE.text)}
          </Link>
          <button
            type="button"
            onClick={markWhatsNewSeen}
            aria-label="Dismiss"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-subtle transition-colors hover:bg-surface2 hover:text-text"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};

export function WhatsNewDot() {
  return <span aria-hidden className="absolute top-1 right-1 h-3 w-3 rounded-full border-2 border-bg bg-green" />;
}
