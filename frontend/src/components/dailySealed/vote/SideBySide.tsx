import { useMemo, useRef, useState, type ReactNode } from "react";

import { Pips } from "../../ManaPips";

import {
  COLORS,
  EMPTY_BASICS,
  isBasicIndex,
  isLand,
  sameBuild,
  type Basics,
  type DailySealedBuild,
  type DailySealedPool,
  type PoolCard,
  type PoolEntry,
} from "../../../data/dailySealed";
import { playedIndexes, type PairBallot } from "../../../data/dailySealedBallot";
import { signatureCards, splashColors } from "../../../data/dailySealedGrouping";
import type { Pile } from "../../../data/dailySealedLayout";
import type { BuilderView } from "../../../pages/DailySealedPage";
import { alignedZone, fittedBoardCardWidth } from "../Breakdown";
import { CardPreview, PHONE_PILE_WIDTH, type CardActions } from "../cards";
import { useWidth } from "../elementSize";
import { PILE_GAP, PileBoard } from "../piles";
import { cn } from "../../../lib/utils";
import { entriesOf, HeaderLabel, OversizeTag, TypeTally, VoteButton, VoteDock } from "./ballotParts";
import { VoteCardFacts, VoteCardHint, VoteCardPanel } from "./VoteCardFacts";

export const SideBySide = ({
  view,
  ballot,
  pairmates,
  phone,
}: {
  view: BuilderView;
  ballot: PairBallot;
  pairmates: DailySealedBuild[];
  phone: boolean;
}) => {
  const { pool } = view;
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const builds = ballot.builds;
  const total = builds.length;
  const single = total === 1 && pairmates.length > 0;
  const shared = single
    ? sharedWithPair(pool, builds[0], pairmates)
    : [...ballot.playedCounts.entries()]
        .filter(([slot, count]) => count === total && !isBasicIndex(slot))
        .map(([slot]) => slot);
  const sharedSet = new Set(shared);
  const sharedBasics = typicalBasics(builds.map((build) => build.basics));
  const signature = new Set(single ? [] : signatureCards(pool, builds, pairmates, splashColors(ballot.pair)).plays);
  const sharedRows = alignedZone(pool.cards, shared, "mana", false, LAND_PILE).map((row) =>
    row.map((pile) => notableInFront(pile, signature)),
  );
  const cardWidth = phone
    ? PHONE_PILE_WIDTH
    : Math.min(
        fittedBoardCardWidth(width, sharedRows, false),
        Math.floor((width - PILE_GAP * builds.length) / Math.max(1, builds.length)),
      );
  const [previewed, setPreviewed] = useState<PoolEntry | null>(null);
  const facts = useMemo(() => new VoteCardFacts(pool, view.results.builds), [pool, view.results.builds]);
  const hintFor = (entry: PoolEntry) => {
    const cardFacts = facts.of(entry.index);
    return cardFacts && <VoteCardHint facts={cardFacts} />;
  };
  const actions: CardActions = { onPick: setPreviewed, onPreview: setPreviewed, hint: hintFor };
  const previewFacts = previewed && facts.of(previewed.index);
  const preview = previewed && (
    <CardPreview entry={previewed} onClose={() => setPreviewed(null)}>
      {previewFacts && <VoteCardPanel facts={previewFacts} />}
    </CardPreview>
  );

  if (total === 1) {
    const build = builds[0];
    const notable = new Set([...playedIndexes(pool, build)].filter((index) => !sharedSet.has(index)));
    const played = [...playedIndexes(pool, build)];
    const rows = alignedZone(pool.cards, played, "mana", false, LAND_PILE).map((row) =>
      row.map((pile) => notableInFront(pile, notable)),
    );
    const notableLands = played.filter((index) => notable.has(index) && isLand(pool.cards[index]));
    const landTail = [...view.basicCardsOf(build.basics), ...entriesOf(view, notableLands)];
    const singleWidth = phone ? PHONE_PILE_WIDTH : fittedBoardCardWidth(width, rows, false);
    return (
      <div ref={ref} className="flex flex-col gap-4">
        <div className={cn("flex min-h-9 items-center gap-5", phone && "pl-3")}>
          <Pips colors={build.colors} size={17} />
          <TypeTally entries={[...entriesOf(view, played), ...view.basicCardsOf(build.basics)]} />
          <OversizeTag build={build} />
          {view.yourBuild && sameBuild(view.yourBuild, build) && (
            <HeaderLabel className="ml-auto text-gold">YOURS</HeaderLabel>
          )}
        </div>
        <CardsScroll phone={phone}>
          <PileBoard
            zone="side"
            setCode={pool.setCode}
            rows={rows}
            cards={pool.cards}
            width={singleWidth}
            visible={null}
            actions={{ ...actions, outline: (entry) => (notable.has(entry.index) ? "added" : null) }}
            dragging={null}
            basics={{ row: rows.length - 1, pileKey: LAND_PILE, entries: landTail, at: 0 }}
            readOnly
          />
        </CardsScroll>
        {preview}
        {!(view.yourBuild && sameBuild(view.yourBuild, build)) && (
          <VoteDock view={view} buildKey={build.buildKey} phone={phone} />
        )}
      </div>
    );
  }

  return (
    <div ref={ref} className="flex flex-col gap-4">
      <div className={cn("flex min-h-9 items-center gap-5", phone && "pl-3")}>
        <Pips colors={groupColorNotation(builds)} size={17} />
        <TypeTally entries={[...entriesOf(view, shared), ...view.basicCardsOf(sharedBasics)]} />
        <span className="flex items-baseline gap-1.5 rounded border border-border2 bg-surface px-2.5 py-1">
          <span className="font-num text-[15px] text-text">{shared.length + basicTotal(sharedBasics)}</span>
          <HeaderLabel>SHARED</HeaderLabel>
        </span>
      </div>
      <CardsScroll phone={phone} className="flex flex-col gap-4">
        <div className="mb-4 w-max">
          <PileBoard
            zone="side"
            setCode={pool.setCode}
            rows={sharedRows}
            cards={pool.cards}
            width={cardWidth}
            visible={null}
            actions={{ ...actions, outline: (entry) => (signature.has(entry.index) ? "added" : null) }}
            dragging={null}
            basics={{ row: sharedRows.length - 1, pileKey: LAND_PILE, entries: view.basicCardsOf(sharedBasics), at: 0 }}
            readOnly
          />
        </div>
        <div className="flex items-start" style={{ gap: PILE_GAP }}>
          {builds.map((build) => (
            <BuildPile
              key={build.buildKey}
              view={view}
              build={build}
              own={ownCards(pool.cards, playedIndexes(pool, build), sharedSet)}
              basics={basicsMissingFrom(build.basics, sharedBasics)}
              width={cardWidth}
              actions={actions}
            />
          ))}
        </div>
      </CardsScroll>
      {preview}
    </div>
  );
};

const CardsScroll = ({ phone, className, children }: { phone: boolean; className?: string; children: ReactNode }) =>
  phone ? (
    <div className={cn("-mx-3 overflow-x-auto px-3", className)}>{children}</div>
  ) : (
    <div className={className}>{children}</div>
  );

const BuildPile = ({
  view,
  build,
  own,
  basics,
  width,
  actions,
}: {
  view: BuilderView;
  build: DailySealedBuild;
  own: number[];
  basics: Basics;
  width: number;
  actions: CardActions;
}) => {
  const key = `own-${build.buildKey}`;
  return (
    <div className="flex flex-col items-center gap-2" style={{ width }}>
      {view.yourBuild && sameBuild(view.yourBuild, build) ? (
        <HeaderLabel className="flex h-9 items-center text-gold">YOURS</HeaderLabel>
      ) : (
        <VoteButton view={view} buildKey={build.buildKey} voted={view.votes.ownVote === build.buildKey} />
      )}
      <OversizeTag build={build} />
      <PileBoard
        zone="side"
        setCode={view.pool.setCode}
        rows={[[{ key, label: null, cards: own }]]}
        cards={view.pool.cards}
        width={width}
        visible={null}
        actions={actions}
        dragging={null}
        basics={{ row: 0, pileKey: key, entries: view.basicCardsOf(basics), at: 0 }}
        headers={false}
        readOnly
      />
    </div>
  );
};

const LAND_PILE = "land";

const notableInFront = (pile: Pile, notable: Set<number>): Pile => {
  const kept = pile.cards.filter((index) => !notable.has(index));
  if (pile.key === LAND_PILE) {
    return { ...pile, cards: kept };
  }
  return { ...pile, cards: [...kept, ...pile.cards.filter((index) => notable.has(index))] };
};

const ownCards = (cards: PoolCard[], played: Set<number>, shared: Set<number>) =>
  [...played]
    .filter((index) => !shared.has(index))
    .sort(
      (a, b) =>
        Number(isLand(cards[a])) - Number(isLand(cards[b])) ||
        cards[a].cmc - cards[b].cmc ||
        cards[a].name.localeCompare(cards[b].name),
    );

const sharedWithPair = (pool: DailySealedPool, build: DailySealedBuild, pairmates: DailySealedBuild[]) => {
  const counts = new Map<number, number>();
  for (const pairmate of pairmates) {
    for (const index of playedIndexes(pool, pairmate)) {
      counts.set(index, (counts.get(index) ?? 0) + 1);
    }
  }
  return [...playedIndexes(pool, build)].filter((index) => (counts.get(index) ?? 0) * 2 > pairmates.length);
};

const groupColorNotation = (builds: DailySealedBuild[]) => {
  const main = COLORS.filter((color) => builds.some((build) => build.colors.includes(color)));
  const splash = COLORS.filter(
    (color) => !main.includes(color) && builds.some((build) => build.colors.includes(color.toLowerCase())),
  );
  return `${main.join("")}${splash.join("").toLowerCase()}`;
};

const typicalBasics = (all: Basics[]): Basics => {
  const typical = { ...EMPTY_BASICS };
  for (const color of COLORS) {
    const counts = all.map((basics) => basics[color] ?? 0).sort((a, b) => a - b);
    typical[color] = counts[Math.floor((counts.length - 1) / 2)];
  }
  return typical;
};

const basicsMissingFrom = (basics: Basics, shared: Basics): Basics => {
  const splash = { ...EMPTY_BASICS };
  for (const color of COLORS) {
    splash[color] = shared[color] === 0 ? (basics[color] ?? 0) : 0;
  }
  return splash;
};

const basicTotal = (basics: Basics) => COLORS.reduce((sum, color) => sum + basics[color], 0);
