import type { ReactNode } from "react";
import { AAvatar, ALogo } from "../Brand";
import type { WrappedContext } from "./context";
import { SetLattice } from "./parts";
import { MANA_TONES, pairLinesOf } from "./revisedSlides";

export const CARD_W = 360;
export const CARD_H = 450;

export interface CardTones {
  from: string;
  to: string;
}

export function cardTonesOf(context: WrappedContext): CardTones {
  const pair = pairLinesOf(context)[0];
  if (!pair) {
    return { from: "#5fae62", to: "#8361bd" };
  }
  return { from: MANA_TONES[pair.from], to: MANA_TONES[pair.to] };
}

function toneGradient(tones: CardTones, angle = 90): string {
  return `linear-gradient(${angle}deg, ${tones.from} 0%, ${tones.to} 100%)`;
}

export function CardCanvas({
  context,
  tones,
  children,
}: {
  context: WrappedContext;
  tones: CardTones;
  children: ReactNode;
}) {
  return (
    <div
      className="relative overflow-hidden flex flex-col text-white"
      style={{
        width: CARD_W,
        height: CARD_H,
        backgroundColor: "#0b0e14",
        backgroundImage: [
          `radial-gradient(70% 55% at 0% 0%, ${tones.from}38 0%, transparent 100%)`,
          `radial-gradient(75% 22% at 100% 100%, ${tones.to}38 0%, transparent 100%)`,
        ].join(", "),
      }}
    >
      <SetLattice dense codes={context.seasonSets.map((set) => set.code)} />
      <span className="absolute inset-x-0 top-0 h-[6px]" style={{ backgroundImage: toneGradient(tones) }} />
      {children}
    </div>
  );
}

export function CardHeader({ context, tones }: { context: WrappedContext; tones: CardTones }) {
  const { identity } = context;
  return (
    <div className="flex items-center gap-3">
      <AAvatar displayName={identity.displayName} avatarUrl={identity.avatarUrl} size={46} />
      <span
        className="flex-1 min-w-0 font-display uppercase leading-[0.9] tracking-[0.02em] [overflow-wrap:anywhere] pt-[3px]"
        style={{ fontSize: nameSize(identity.displayName) }}
      >
        {identity.displayName}
      </span>
      <YearTag year={context.year} tones={tones} />
    </div>
  );
}

const NAME_WIDTH = 190;
const NAME_MAX_SIZE = 34;
const NAME_MIN_SIZE = 24;
const BEBAS_CHAR_WIDTH = 0.42;

function nameSize(name: string): number {
  const fit = Math.floor(NAME_WIDTH / (name.length * BEBAS_CHAR_WIDTH));
  return Math.max(NAME_MIN_SIZE, Math.min(NAME_MAX_SIZE, fit));
}

function YearTag({ year, tones, size = 24 }: { year: number; tones: CardTones; size?: number }) {
  return (
    <span
      className="shrink-0 font-display leading-none text-[#0b0e14] px-2.5 pt-[5px] pb-[3px]"
      style={{ fontSize: size, backgroundImage: toneGradient(tones), clipPath: CHAMFER }}
    >
      {year}
    </span>
  );
}

export const CHAMFER = "polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)";

export function CardFooter() {
  return (
    <div className="flex items-center justify-center gap-2">
      <ALogo size={22} />
      <DisplayUrl text={WRAPPED_DISPLAY_URL} capitalSize={22} />
    </div>
  );
}

export function DisplayUrl({ text, capitalSize }: { text: string; capitalSize: number }) {
  const smallSize = Math.round((capitalSize * 17) / 22);
  return (
    <span className="flex items-baseline font-display uppercase leading-none tracking-[0.04em] text-white pt-[3px]">
      {[...text].map((char, i) => (
        <span key={i} style={{ fontSize: isCapital(char) ? capitalSize : smallSize }}>
          {char}
        </span>
      ))}
    </span>
  );
}

function isCapital(char: string): boolean {
  return char !== char.toLowerCase();
}

export const WRAPPED_DISPLAY_URL = "LimitedLevelUps.com/Wrapped";
