import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

export const WRAPPED_VARS = {
  "--w-num": "#e6ecf5",
  "--w-big": "#2ee85c",
  "--w-gold": "#ffc63a",
  "--w-accent": "#2ee85c",
  "--w-bar": "#2ee85c",
  "--w-radius": "0px",
  "--w-bar-radius": "0px",
  "--w-frame-radius": "0px",
  "--w-clip": "polygon(9px 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%, 0 9px)",
  "--w-progress": "#2ee85c",
  "--w-pill": "0px",
  "--w-tile": "#14181f",
  "--w-tile-border": "#2a3142",
} as CSSProperties;

export const WRAPPED_BACKDROP =
  "radial-gradient(120% 70% at 20% 0%, rgba(120,130,150,0.16), transparent 65%), radial-gradient(90% 60% at 100% 100%, rgba(120,130,150,0.07), transparent 70%), #0a0c10";

export interface LabState {
  revisedDeck: boolean;
  variant: (slideId: string, fallback?: number) => number;
  set: (key: string, value: string | null) => void;
}

export function useLabState(): LabState {
  const [params, setParams] = useSearchParams();
  const revisedDeck = params.get("deck") === "revised";
  const variant = (slideId: string, fallback = 0) => {
    const chosen = params.get(`v-${slideId}`);
    return chosen === null ? fallback : Number(chosen) || 0;
  };
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  return { revisedDeck, variant, set };
}

const LabContext = createContext<LabState | null>(null);

export function LabProvider({ lab, children }: { lab: LabState; children: ReactNode }) {
  return <LabContext.Provider value={lab}>{children}</LabContext.Provider>;
}

export function useLab(): LabState {
  const lab = useContext(LabContext);
  if (!lab) {
    throw new Error("useLab outside LabProvider");
  }
  return lab;
}

export function LabBar({ slideId, variants, current }: { slideId: string; variants: string[]; current: number }) {
  const lab = useLab();
  if (variants.length < 2) {
    return null;
  }
  return (
    <div
      data-share-hide
      className="absolute bottom-2 inset-x-2 z-30 flex items-center gap-1.5 overflow-x-auto rounded-full bg-black/75 border border-white/15 p-1.5 text-[12px]"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
    >
      {variants.map((name, i) => (
        <Chip key={name} active={i === current} onClick={() => lab.set(`v-${slideId}`, String(i))}>
          {name}
        </Chip>
      ))}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 h-7 px-3 rounded-full border ${active ? "bg-white text-black border-white" : "border-white/25 text-subtle"}`}
    >
      {children}
    </button>
  );
}
