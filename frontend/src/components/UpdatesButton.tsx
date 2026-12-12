import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { cn } from "../lib/utils";
import { WHATS_NEW_ENTRIES, markWhatsNewSeen, useWhatsNewUnseen } from "../data/whatsNew";
import { ArrowRight, Megaphone } from "./Icons";
import { WhatsNewItemRow } from "./WhatsNewItemRow";

const PREVIEW_ENTRY_COUNT = 3;
const HOVER_CLOSE_DELAY_MS = 150;

export const UpdatesButton = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const unseen = useWhatsNewUnseen();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number>();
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
    document.addEventListener("pointerdown", closeOnOutsideTap);
    return () => document.removeEventListener("pointerdown", closeOnOutsideTap);
  }, [open]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  if (entries.length === 0) {
    return null;
  }

  const openOnHover = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") {
      return;
    }
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const closeOnLeave = (event: React.PointerEvent) => {
    if (event.pointerType !== "mouse") {
      return;
    }
    closeTimer.current = window.setTimeout(() => setOpen(false), HOVER_CLOSE_DELAY_MS);
  };
  const handleClick = () => {
    if (window.matchMedia("(hover: hover)").matches) {
      navigate("/whats-new");
      return;
    }
    setOpen(!open);
  };

  return (
    <div ref={ref} className="relative" onPointerEnter={openOnHover} onPointerLeave={closeOnLeave}>
      <button
        type="button"
        onClick={handleClick}
        aria-label="What's New"
        aria-expanded={open}
        className={cn(
          "relative w-12 h-12 shrink-0 flex items-center justify-center cursor-pointer transition-colors",
          open ? "bg-surface text-green" : "text-text bg-transparent hover:bg-surface hover:text-green",
        )}
      >
        <Megaphone size={22} />
        {unseen && !open && <WhatsNewDot />}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 pt-2">
          <div className="w-[360px] max-w-[calc(100vw-24px)] bg-surface border border-border2 rounded-lg shadow-xl shadow-black/40 animate-fadeUpIn">
            <div className="px-4 pt-3 pb-2 border-b border-border font-display text-[16px] tracking-[0.14em] text-text">
              WHAT'S NEW
            </div>
            <div className="max-h-[60vh] overflow-y-auto">
              {entries.map((entry) => (
                <section key={entry.date} className="px-4 py-3 border-b border-border">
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
              className="flex items-center gap-1.5 px-4 py-2.5 font-display text-[15px] tracking-[0.08em] text-green no-underline transition-colors hover:text-green-2"
            >
              See all updates <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};

export function WhatsNewDot() {
  return <span aria-hidden className="absolute top-1 right-1 h-3 w-3 rounded-full border-2 border-bg bg-green" />;
}
