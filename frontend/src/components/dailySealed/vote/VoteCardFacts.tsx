import { Fragment, type ReactNode } from "react";

import { Pips } from "../../ManaPips";
import { cn } from "../../../lib/utils";
import { isBasicIndex, mainColors, type DailySealedBuild, type DailySealedPool } from "../../../data/dailySealed";
import { playedIndexes } from "../../../data/dailySealedBallot";

export interface CardFacts {
  byColors: ColorShare[];
  day: Share;
}

interface Share {
  played: number;
  total: number;
}

interface ColorShare extends Share {
  colors: string;
}

export class VoteCardFacts {
  private readonly colorPlays: { colors: string; plays: Set<number>[] }[];
  private readonly dayPlays: Set<number>[];

  constructor(pool: DailySealedPool, dayBuilds: DailySealedBuild[]) {
    this.dayPlays = dayBuilds.map((build) => playedIndexes(pool, build));
    const byColors = new Map<string, Set<number>[]>();
    dayBuilds.forEach((build, position) => {
      const colors = mainColors(build.colors);
      byColors.set(colors, [...(byColors.get(colors) ?? []), this.dayPlays[position]]);
    });
    this.colorPlays = [...byColors.entries()].map(([colors, plays]) => ({ colors, plays }));
  }

  of(index: number): CardFacts | null {
    if (isBasicIndex(index)) {
      return null;
    }
    const byColors = this.colorPlays
      .map(({ colors, plays }) => ({ colors, ...shareOf(plays, index) }))
      .filter((share) => share.played > 0)
      .sort((a, b) => b.played - a.played || b.total - a.total);
    return {
      byColors,
      day: shareOf(this.dayPlays, index),
    };
  }
}

export const VoteCardPanel = ({ facts }: { facts: CardFacts }) => (
  <div
    data-preview-keep
    className="grid w-full grid-cols-[1fr_auto_auto] items-center gap-x-6 gap-y-1.5 rounded-md border border-border2 bg-surface px-4 py-3 text-[14px] text-text"
  >
    <HeaderCell>Colors</HeaderCell>
    <HeaderCell centered>Builds</HeaderCell>
    <HeaderCell centered>Picked</HeaderCell>
    {facts.byColors.map((share) => (
      <Fragment key={share.colors}>
        <span className="flex items-center">
          <Pips colors={share.colors} size={14} />
        </span>
        <CountCell value={share.total} />
        <CountCell value={share.played} />
      </Fragment>
    ))}
    {facts.byColors.length > 1 && (
      <>
        <span className="border-t border-border2 pt-1.5 text-subtle">All colors</span>
        <CountCell value={facts.day.total} footer />
        <CountCell value={facts.day.played} footer />
      </>
    )}
  </div>
);

const HeaderCell = ({ children, centered = false }: { children: ReactNode; centered?: boolean }) => (
  <span className={cn("text-[12px] uppercase tracking-[0.12em] text-subtle", centered && "text-center")}>
    {children}
  </span>
);

const CountCell = ({ value, footer = false }: { value: number; footer?: boolean }) => (
  <span className={cn("text-center font-num", footer && "border-t border-border2 pt-1.5")}>{value}</span>
);

export const VoteCardHint = ({ facts }: { facts: CardFacts }) => (
  <span className="flex items-center gap-3 py-0.5 text-[14px] text-text">
    {facts.byColors.slice(0, HINT_COLOR_ROWS).map((share, position) => (
      <Fragment key={share.colors}>
        {position > 0 && <span className="h-4 w-px bg-border2" />}
        <span className="flex items-center gap-2">
          <span className="font-num">
            {share.total === 1 ? `${share.played}x` : `${share.played} of ${share.total}`}
          </span>
          <Pips colors={share.colors} size={14} />
        </span>
      </Fragment>
    ))}
  </span>
);

const HINT_COLOR_ROWS = 2;

const shareOf = (plays: Set<number>[], index: number): Share => {
  let played = 0;
  for (const indexes of plays) {
    if (indexes.has(index)) {
      played += 1;
    }
  }
  return { played, total: plays.length };
};
