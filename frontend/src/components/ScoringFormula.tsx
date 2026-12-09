import type { ReactNode } from "react";
import { cn } from "../lib/utils";

export const FormulaBox = ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => (
  <div className="bg-surface border border-border2 px-2.5 py-4 md:px-6 md:py-5 font-mono tracking-tight">
    <div
      className="flex flex-wrap md:flex-nowrap items-center justify-center md:justify-start gap-y-3 whitespace-nowrap"
      style={{ fontSize: "clamp(9px, 2.8vw, 17px)" }}
    >
      {children}
    </div>
    {footer && <div className="mt-5 pt-4 border-t border-border font-body tracking-normal">{footer}</div>}
  </div>
);

export const FormulaSum = ({ over }: { over: string }) => (
  <span className="relative inline-block mr-[0.4em] align-middle">
    <span className="relative -top-[0.1em] text-text text-[2em] leading-none">Σ</span>
    <span className="absolute left-1/2 -translate-x-1/2 top-full -mt-[0.1em] text-green text-[0.6em] tracking-normal leading-none">
      {over}
    </span>
  </span>
);

export const FormulaTerm = ({ children }: { children: ReactNode }) => <span className="text-text">{children}</span>;

export const FormulaOp = ({ children, large = false }: { children: ReactNode; large?: boolean }) => (
  <span className={cn("text-green mx-[0.35em]", large && "text-[1.3em] align-middle")}>{children}</span>
);
