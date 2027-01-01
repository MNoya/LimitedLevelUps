import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight, Layers } from "lucide-react";

import { Pip, Pips } from "../../ManaPips";
import { PreviewShell, previewAnchorFor, type PreviewAnchor } from "../../TierGrid";
import { cn } from "../../../lib/utils";
import { mainColors, sameBuild, type Color, type PoolCard } from "../../../data/dailySealed";
import type { PairBallot } from "../../../data/dailySealedBallot";
import { groupBuilds, railCrops, splashColors } from "../../../data/dailySealedGrouping";
import { scryfallWebp } from "../../../data/scryfallImage";
import type { BuilderView } from "../../../pages/DailySealedPage";
import { setAnchor } from "../Breakdown";
import { VoteSkeleton } from "../BuilderSkeleton";
import { BuildTypeTally, RAIL_WIDTH } from "./ballotParts";
import { SideBySide } from "./SideBySide";
import { VoteCardFacts, VoteCardPanel, type CardFacts } from "./VoteCardFacts";
import { anchoredBuildKey, VOTE_TAB_ANCHOR, voteBuildAnchor } from "./voteAnchor";

export const VoteScreen = ({ view, phone = false }: { view: BuilderView; phone?: boolean }) => {
  const { pool } = view;
  const builds = view.results.builds;
  const ballots = useMemo(() => groupBuilds(pool, builds), [pool, builds]);
  const options = useMemo(() => railOptions(ballots), [ballots]);
  const cardFacts = useMemo(() => new VoteCardFacts(pool, builds), [pool, builds]);
  const [chosenKey, setChosenKey] = useState<string | null>(anchoredBuildKey);
  const option =
    options.find((candidate) => candidate.key === chosenKey) ??
    options.find((candidate) => candidate.ballot.builds.some((build) => build.buildKey === chosenKey)) ??
    options.find((candidate) => holdsVote(view, candidate)) ??
    options[0] ??
    null;
  const choose = (next: RailOption) => {
    setChosenKey(next.key);
    setAnchor(next.ballot.builds.length > 1 ? VOTE_TAB_ANCHOR : voteBuildAnchor(next.key));
  };
  useArrowSteps(view, options, option, choose);

  if (!option) {
    return view.results.loading ? (
      <VoteSkeleton phone={phone} railWidth={RAIL_WIDTH} />
    ) : (
      <div className="p-6 text-[15px] text-subtle">No builds yet</div>
    );
  }
  const pairmates = options
    .filter((candidate) => candidate.section === option.section && candidate !== option)
    .flatMap((candidate) => candidate.ballot.builds);

  const deck = <SideBySide view={view} ballot={option.ballot} pairmates={pairmates} phone={phone} />;

  return (
    <div className={cn("flex flex-1 flex-col", !phone && "min-h-0")}>
      <div
        className={cn("grid flex-1", phone ? "grid-cols-1" : "min-h-0")}
        style={phone ? undefined : { gridTemplateColumns: `${RAIL_WIDTH}px minmax(0, 1fr)` }}
      >
        <aside
          {...{ [RAIL_ATTR]: "" }}
          className={cn(
            "flex flex-col gap-2 border-border p-3",
            phone ? "pb-40" : "thin-scrollbar min-h-0 overflow-y-auto border-r",
          )}
        >
          {phone && <YourVote view={view} options={options} onChoose={choose} />}
          <AccordionRail
            view={view}
            options={options}
            chosen={option}
            onChoose={choose}
            cardFacts={cardFacts}
            phoneDeck={phone ? deck : null}
          />
        </aside>
        {!phone && (
          <div className="thin-scrollbar flex min-h-0 flex-col gap-3 overflow-y-auto px-6 py-3 pb-28">{deck}</div>
        )}
      </div>
    </div>
  );
};

const useArrowSteps = (
  view: BuilderView,
  options: RailOption[],
  chosen: RailOption | null,
  choose: (option: RailOption) => void,
) => {
  const previewOpen = !!view.preview;
  useEffect(() => {
    if (!chosen || previewOpen) {
      return;
    }
    const step = (event: KeyboardEvent) => {
      const offset = STEP_KEYS[event.key];
      const inRail = event.target instanceof Element && event.target.closest(`[${RAIL_ATTR}]`) !== null;
      if (!offset || !inRail) {
        return;
      }
      const next = options[options.indexOf(chosen) + offset];
      if (next) {
        event.preventDefault();
        choose(next);
      }
    };
    window.addEventListener("keydown", step);
    return () => window.removeEventListener("keydown", step);
  }, [options, chosen, choose, previewOpen]);
};

const RAIL_ATTR = "data-vote-rail";
const STEP_KEYS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

interface RailOption {
  key: string;
  ballot: PairBallot;
  section: number;
}

const railOptions = (ballots: PairBallot[]): RailOption[] =>
  byPairAccordion(
    ballots.map((ballot, position) => ({
      key: ballot.builds.length > 1 ? `group-${position}` : ballot.builds[0].buildKey,
      ballot,
      section: 0,
    })),
  );

const byPairAccordion = (options: RailOption[]): RailOption[] => {
  const pairs = new Map<string, RailOption[]>();
  for (const option of options) {
    const pair = mainColors(option.ballot.pair);
    pairs.set(pair, [...(pairs.get(pair) ?? []), option]);
  }
  const buildsIn = (pairOptions: RailOption[]) =>
    pairOptions.reduce((sum, option) => sum + option.ballot.builds.length, 0);
  return [...pairs.values()]
    .sort((a, b) => buildsIn(b) - buildsIn(a))
    .flatMap((pairOptions, section) => pairOptions.map((option) => ({ ...option, section })));
};

const AccordionRail = ({
  view,
  options,
  chosen,
  onChoose,
  cardFacts,
  phoneDeck,
}: {
  view: BuilderView;
  options: RailOption[];
  chosen: RailOption;
  onChoose: (option: RailOption) => void;
  cardFacts: VoteCardFacts;
  phoneDeck: ReactNode;
}) => {
  const phone = phoneDeck !== null;
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const toggled = (set: Set<string>, pair: string, on: boolean) => {
    const next = new Set(set);
    if (on) {
      next.add(pair);
    } else {
      next.delete(pair);
    }
    return next;
  };
  const sections: RailOption[][] = [];
  for (const option of options) {
    sections[option.section] = [...(sections[option.section] ?? []), option];
  }
  return (
    <>
      {sections.map((pairOptions) => {
        const pair = mainColors(pairOptions[0].ballot.pair);
        const holdsChosen = pairOptions.includes(chosen);
        const open = !folded.has(pair) && (holdsChosen || (!phone && opened.has(pair)));
        const showsCrops = open && (!phone || pairOptions.length > 1);
        const deckUnderHeader = phone && open && holdsChosen;
        const tallied = deckUnderHeader && chosen.ballot.builds.length === 1 ? chosen.ballot.builds[0] : null;
        const builds = pairOptions.reduce((sum, option) => sum + option.ballot.builds.length, 0);
        const fold = () => {
          setFolded((current) => toggled(current, pair, true));
          setOpened((current) => toggled(current, pair, false));
        };
        const toggle = () => {
          if (open && holdsChosen) {
            fold();
            return;
          }
          if (!open) {
            setFolded((current) => toggled(current, pair, false));
            setOpened((current) => toggled(current, pair, true));
          }
          if (!holdsChosen) {
            onChoose(pairOptions[0]);
          }
        };
        return (
          <Fragment key={pair}>
            <div
              className={cn(
                "overflow-hidden rounded-md border transition-colors",
                holdsChosen ? "border-green/60 bg-green/[0.04]" : "border-border bg-surface hover:border-white/30",
              )}
            >
              <button type="button" onClick={toggle} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
                <span
                  className="flex w-4 justify-center text-subtle hover:text-text"
                  onClick={(event) => {
                    if (open) {
                      event.stopPropagation();
                      fold();
                    }
                  }}
                >
                  {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </span>
                <span className="shrink-0">
                  <Pips colors={pairOptions.length > 1 ? pair : pairOptions[0].ballot.pair} size={17} />
                </span>
                {tallied && (
                  <BuildTypeTally
                    view={view}
                    build={tallied}
                    className="min-w-0 flex-1 flex-wrap justify-end gap-x-3 gap-y-0.5"
                  />
                )}
                <span className="ml-auto shrink-0">
                  <span className="relative flex items-center">
                    {!open && pairOptions.some((option) => holdsVote(view, option)) && <VotedMark />}
                    <CountPill count={builds} active={holdsChosen} />
                  </span>
                </span>
              </button>
              {showsCrops && (
                <div className="flex flex-col border-t border-border/70 bg-bg/40 py-1">
                  {pairOptions.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => onChoose(option)}
                      className={cn(
                        "relative flex items-center gap-2.5 py-1.5 pl-6 pr-3 text-left transition-colors",
                        option === chosen
                          ? "bg-green/10"
                          : holdsYours(view, option)
                            ? "bg-gold/15"
                            : "hover:bg-white/5",
                        option === chosen && holdsYours(view, option) && "bg-gold/20",
                      )}
                    >
                      {option === chosen && <span className="absolute inset-y-1 left-0 w-[3px] rounded-r bg-green" />}
                      <SignatureCrops view={view} option={option} siblings={pairOptions} cardFacts={cardFacts} />
                      <span className="ml-auto">
                        <span className="relative flex items-center">
                          {holdsVote(view, option) && <VotedMark />}
                          <CountPill count={option.ballot.builds.length} active={option === chosen} />
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {deckUnderHeader && <div className="pb-2">{phoneDeck}</div>}
          </Fragment>
        );
      })}
    </>
  );
};

const YourVote = ({
  view,
  options,
  onChoose,
}: {
  view: BuilderView;
  options: RailOption[];
  onChoose: (option: RailOption) => void;
}) => {
  const votedKey = view.votes.ownVote;
  const holder = votedKey ? options.find((option) => holdsVote(view, option)) : undefined;
  const votedBuild = holder?.ballot.builds.find((build) => build.buildKey === votedKey);
  if (!holder || !votedBuild) {
    return null;
  }
  return (
    <button
      type="button"
      onClick={() => onChoose(holder)}
      className="flex items-center gap-2.5 rounded-md border border-gold/60 bg-gold/10 px-3 py-2.5 text-left transition-colors hover:bg-gold/15"
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-bg">
        <Check size={15} strokeWidth={3.5} />
      </span>
      <span className="font-display text-[14px] tracking-[0.12em] text-gold">YOU VOTED</span>
      <span className="ml-auto">
        <Pips colors={votedBuild.colors} size={17} />
      </span>
    </button>
  );
};

const SignatureCrops = ({
  view,
  option,
  siblings,
  cardFacts,
}: {
  view: BuilderView;
  option: RailOption;
  siblings: RailOption[];
  cardFacts: VoteCardFacts;
}) => {
  const others = siblings.filter((sibling) => sibling !== option).flatMap((sibling) => sibling.ballot.builds);
  const splash = splashColors(option.ballot.pair);
  const { indexes, skipping } = railCrops(view.pool, option.ballot.builds, others, splash);
  return (
    <span className="flex shrink-0 gap-1.5">
      {indexes
        .map((index) => view.pool.cards[index])
        .map((card, position) => (
          <SignatureArt
            key={card.name}
            card={card}
            facts={cardFacts.of(indexes[position])}
            art={scryfallWebp(card.image, "art")}
            splash={skipping ? [] : splash.filter((color) => card.identity.includes(color))}
            skipped={skipping}
          />
        ))}
    </span>
  );
};

const SignatureArt = ({
  card,
  facts,
  art,
  splash,
  skipped,
}: {
  card: PoolCard;
  facts: CardFacts | null;
  art: string | null;
  splash: Color[];
  skipped: boolean;
}) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<PreviewAnchor | null>(null);
  return (
    <span
      ref={ref}
      className="relative block h-10 w-[54px] shrink-0"
      onMouseEnter={() => ref.current && setAnchor(previewAnchorFor(ref.current))}
      onMouseLeave={() => setAnchor(null)}
    >
      <span className="block h-full w-full overflow-hidden rounded bg-surface2">
        {art && (
          <img
            src={art}
            alt={card.name}
            loading="lazy"
            draggable={false}
            className={cn("h-full w-full scale-[1.35] object-cover", skipped && "opacity-75 grayscale-[60%]")}
            style={{ objectPosition: "center 22%" }}
          />
        )}
        {skipped && <span className="pointer-events-none absolute inset-0 rounded bg-red/25" />}
      </span>
      {splash.length > 0 && (
        <span className="absolute -bottom-0.5 left-0.5 flex gap-0.5 rounded-full bg-bg p-px">
          {splash.map((color) => (
            <Pip key={color} c={color} size={13} />
          ))}
        </span>
      )}
      {anchor &&
        createPortal(
          <PreviewShell anchor={anchor}>
            <img
              src={card.image}
              alt={card.name}
              className="w-full rounded-[4.75%]"
              style={{ aspectRatio: "488 / 680" }}
            />
            {facts && (
              <span className="mt-1.5 block">
                <VoteCardPanel facts={facts} />
              </span>
            )}
          </PreviewShell>,
          document.body,
        )}
    </span>
  );
};

const CountPill = ({ count, active }: { count: number; active: boolean }) => (
  <span
    className={cn(
      "flex h-7 min-w-[44px] items-center justify-center gap-1.5 rounded-full border px-2.5 font-num text-[14px]",
      active ? "border-green/50 bg-green/15 text-green" : "border-border2 bg-surface2 text-text",
    )}
  >
    <Layers size={13} />
    {count}
  </span>
);

const holdsYours = (view: BuilderView, option: RailOption) => {
  const yours = view.yourBuild;
  return !!yours && option.ballot.builds.some((build) => sameBuild(yours, build));
};

const holdsVote = (view: BuilderView, option: RailOption) =>
  !!view.votes.ownVote && option.ballot.builds.some((build) => build.buildKey === view.votes.ownVote);

const VotedMark = () => (
  <span
    className="absolute right-full mr-2 flex h-6 w-6 items-center justify-center rounded-full bg-gold text-bg"
    aria-label="Your vote"
  >
    <Check size={15} strokeWidth={3.5} />
  </span>
);
