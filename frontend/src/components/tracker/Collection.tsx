import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { collectionCardName, frontFace } from "../../lib/cardSlug";
import { cn } from "../../lib/utils";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsMobile } from "../../lib/use-is-mobile";
import { Tooltip } from "../Tooltip";
import { CardImageModal } from "../CardImageModal";
import { ManaCost } from "../ManaPips";
import { PreviewShell, previewAnchorFor, type PreviewAnchor } from "../TierGrid";
import { useFallbackImage } from "../pod/review/ReviewCard";
import { usePageTitleOverride } from "../DocumentTitle";
import { SetGlyph } from "../Brand";
import { cardImageSources, cardImagesFromUrls } from "../../data/cardImages";
import { PLAYSET } from "../../data/collectionSets";
import { useSetCardPool } from "../../data/setCards";
import type { SetCard, SetCardPool } from "../../data/setCardPool";
import { useDraftRates } from "../../data/trackerDrafts";
import { CompletionPanel, type CompletionStats, type ProjectionLedger } from "./CompletionPanel";
import {
  fetchCollection,
  fetchSetEconomy,
  fetchUnlockedPrintings,
  saveCollectionCounts,
  saveSetEconomy,
  EMPTY_ECONOMY,
  type CollectionCount,
} from "../../data/trackerApi";
import {
  draftsToMythicComplete,
  draftsToRareComplete,
  mythicSinglesOutlook,
  mythicsToComplete,
  packsToRareComplete,
  rareSinglesOutlook,
  projectCompletion,
  remainingMasteryPacks,
  setPackRulesFor,
  type CopyHistogram,
  type MythicCompletionMath,
  type RareCompletionMath,
} from "../../data/collectionProjection";
const SUBLABEL_CLS = "font-display text-[13px] tracking-[0.08em] text-muted";

const COLOR_HEX: Record<string, string> = {
  W: "#f5efd6", U: "#4aa8ff", B: "#a98eff", R: "#ff5e5e", G: "#34a865", M: "#ffc63a", C: "#8a93a5",
  L: "#c49a6c",
};

const RARITY_STYLE = {
  rare: { color: "#A58E4A", gradient: "linear-gradient(90deg, #876a3b 0%, #dfbd6b 50%, #876a3b 100%)" },
  mythic: { color: "#BF4427", gradient: "linear-gradient(90deg, #9E3620 0%, #D2603C 50%, #9E3620 100%)" },
};

type RarityStyle = (typeof RARITY_STYLE)["rare"];

function collectionLookup(
  counts: CollectionCount[] | undefined,
  setCodes: Map<string, string>,
): (name: string) => number {
  const owned = new Map<string, number>();
  for (const count of counts ?? []) {
    if (setCodes.get(count.cardName) === count.setCode) {
      owned.set(count.cardName, count.owned);
    }
  }
  return (name) => owned.get(collectionCardName(name)) ?? 0;
}

function printingSetCodes(setCode: string, pool: SetCardPool | undefined): Map<string, string> {
  const setCodes = new Map<string, string>();
  for (const card of pool?.specialGuests ?? []) {
    setCodes.set(collectionCardName(card.name), pool!.specialGuestsSetCode);
  }
  for (const card of pool?.alchemy ?? []) {
    setCodes.set(collectionCardName(card.name), `Y${setCode}`);
  }
  for (const card of pool?.cards ?? []) {
    setCodes.set(collectionCardName(card.name), setCode);
  }
  return setCodes;
}

/** owned counts copies so a playset is `cards * PLAYSET`, held counts cards with at least one copy */
function tallySections(sections: ColorSection[], lookup: (name: string) => number) {
  const cards = sections.flatMap((s) => s.cards);
  const copies: CopyHistogram = [0, 0, 0, 0, 0];
  for (const card of cards) {
    copies[Math.min(lookup(card), PLAYSET)] += 1;
  }
  const owned = cards.reduce((n, c) => n + lookup(c), 0);
  const held = cards.reduce((n, c) => n + (lookup(c) > 0 ? 1 : 0), 0);
  return {
    cards: cards.length,
    copies,
    owned,
    held,
    pct: cards.length ? Math.round((owned / (cards.length * PLAYSET)) * 100) : 0,
    heldPct: cards.length ? Math.round((held / cards.length) * 100) : 0,
  };
}

export function Collection({
  slug, setCode, accountId, narrow = false,
}: { slug: string | undefined; setCode: string; accountId: number | null; narrow?: boolean }) {
  const qc = useQueryClient();
  const isMobile = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);
  usePageTitleOverride(`Tracker ${setCode}`);

  const { data: pool, isLoading, error } = useSetCardPool(setCode);
  const lists = useMemo(() => pool && collectionLists(pool), [pool]);
  const { data: counts } = useQuery({
    queryKey: ["tracker-collection", setCode],
    queryFn: () => fetchCollection([setCode, `Y${setCode}`, pool!.specialGuestsSetCode]),
    staleTime: 60_000,
    enabled: Boolean(pool),
  });

  const setCodes = useMemo(() => printingSetCodes(setCode, pool), [setCode, pool]);
  const lookup = useMemo(() => collectionLookup(counts, setCodes), [counts, setCodes]);
  const { setCount, syncFailed } = useCollectionSync(setCode, setCodes);

  const cardImages = useMemo(
    () => cardImagesFromUrls(
      setCode,
      [...(pool?.cards ?? []), ...(pool?.specialGuests ?? []), ...(pool?.alchemy ?? [])],
    ),
    [pool, setCode],
  );
  const { data: economy } = useQuery({
    queryKey: ["tracker-economy", setCode],
    queryFn: () => fetchSetEconomy(setCode),
    staleTime: 0,
  });
  const saveEconomy = async (patch: Parameters<typeof saveSetEconomy>[1]) => {
    await saveSetEconomy(setCode, patch);
    qc.invalidateQueries({ queryKey: ["tracker-economy", setCode] });
  };
  const [preview, setPreview] = useState<HoveredCard | null>(null);
  const clearPreview = useCallback(() => setPreview(null), []);
  const showPreview = useCallback(
    (el: HTMLElement, card: string) =>
      setPreview({
        card,
        setCode: setCodes.get(collectionCardName(card)) ?? setCode,
        sources: cardImageSources(card, setCode, cardImages),
        anchor: previewAnchorFor(el),
      }),
    [setCode, setCodes, cardImages],
  );
  const [opened, setOpened] = useState<{ card: string; sources: string[] } | null>(null);
  const closeOpened = useCallback(() => setOpened(null), []);
  const openCard = useCallback(
    (card: string) => {
      setPreview(null);
      setOpened({ card, sources: cardImageSources(card, setCode, cardImages) });
    },
    [setCode, cardImages],
  );
  const draftRates = useDraftRates(slug, setCode, accountId);
  const [copiesMode, setCopiesMode] = useState<"playset" | "singles">("playset");
  const [shownRarity, setShownRarity] = useState<"rare" | "mythic">("rare");

  if (isLoading) return <div className="px-5 md:px-10 py-8 text-muted text-[14px]">Loading {setCode} cards</div>;
  if (error || !lists || lists.rares.length + lists.mythics.length === 0) return <div className="px-5 md:px-10 py-8 text-red text-[14px]">Scryfall has no rares or mythics for {setCode}</div>;

  const rare = tallySections(lists.rares, lookup);
  const myth = tallySections(lists.mythics, lookup);
  const eco = economy ?? EMPTY_ECONOMY;
  const packRules = setPackRulesFor(setCode);
  const projection = packRules && projectCompletion(eco, rare, myth, packRules);
  // Side by side the way the spreadsheet tab held them, stacked on a phone
  const columnsCls = isMobile ? "grid-cols-1" : narrow ? "grid-cols-2" : "grid-cols-2 xl:grid-cols-4";
  const sectionsCls = isMobile || narrow ? "grid-cols-1" : "grid-cols-1 xl:grid-cols-2";
  const passPacksLeft = packRules && remainingMasteryPacks(eco.masteryLevel, packRules.track, eco.passUnlocked);
  const futurePacks = passPacksLeft == null ? null : passPacksLeft + eco.rankedSeasonPacks;
  const packsToOpen = futurePacks == null ? null : eco.packsOwned + futurePacks;
  const rareMath = packRules && packsToRareComplete(eco, rare, packRules);
  const playsets = copiesMode === "playset";
  const toggleCopiesMode = () => setCopiesMode(playsets ? "singles" : "playset");
  const columns = [
    {
      key: "rare" as const, label: "RARES", sections: lists.rares, rarity: RARITY_STYLE.rare,
      owned: playsets ? rare.owned : rare.held,
      total: playsets ? rare.cards * PLAYSET : rare.cards,
      pct: playsets ? rare.pct : rare.heldPct,
      projected: playsets ? projection?.rarePct ?? null : null,
      stats: {
        rarity: "Rare",
        accent: RARITY_STYLE.rare.color,
        singlesMissing: rare.cards - rare.held,
        draftsToComplete: packRules && draftsToRareComplete(eco, rare, draftRates, packRules),
        copiesToComplete: null,
        outlook: packRules && rareSinglesOutlook(eco, rare.copies, packRules),
        ledger: playsets && rareMath ? rareLedger(rareMath) : null,
      } satisfies CompletionStats,
    },
    {
      key: "mythic" as const, label: "MYTHICS", sections: lists.mythics, rarity: RARITY_STYLE.mythic,
      owned: playsets ? myth.owned : myth.held,
      total: playsets ? myth.cards * PLAYSET : myth.cards,
      pct: playsets ? myth.pct : myth.heldPct,
      projected: playsets ? projection?.mythicPct ?? null : null,
      stats: {
        rarity: "Mythic",
        accent: RARITY_STYLE.mythic.color,
        singlesMissing: myth.cards - myth.held,
        draftsToComplete: packRules && draftsToMythicComplete(eco, myth, draftRates, packRules),
        copiesToComplete: packRules && mythicsToComplete(eco, myth, packRules),
        outlook: packRules && mythicSinglesOutlook(eco, myth.copies, packRules),
        ledger: playsets && projection ? mythicLedger(projection.mythicMath) : null,
      } satisfies CompletionStats,
    },
  ];

  const sectionProps = {
    lookup,
    playsets,
    costs: isMobile ? lists.costs : undefined,
    touch: isMobile,
    onSet: setCount,
    onOpen: openCard,
    onHover: isMobile ? undefined : showPreview,
    onLeave: clearPreview,
  };

  return (
    <div className="p-4">
      {syncFailed && (
        <div className="border border-red/40 bg-red/10 text-red text-[13px] px-3 py-1.5 mb-3">
          Some counts failed to save and reverted to the last saved value
        </div>
      )}
      <div className="border border-border bg-surface mb-4">
        <div className="grid gap-[1px] bg-border auto-rows-fr"
             style={{ gridTemplateColumns: "2fr 1fr 2fr 1fr" }}>
          <EconomyCell label="PACKS OWNED" value={eco.packsOwned} tooltip="Unopened Packs you own"
                       onCommit={(n) => saveEconomy({ packsOwned: n })} />
          <EconomyCell label="GOLDEN PACKS" value={eco.goldenPacks} tooltip="Worth 4.3 Rares + 1.7 Mythics each"
                       onCommit={(n) => saveEconomy({ goldenPacks: n })} />
          <EconomyCell label="PASS LVL" value={eco.masteryLevel}
                       tooltip="Your Mastery Pass level"
                       onCommit={(n) => saveEconomy({ masteryLevel: n })} />
          <EconomyCell label="RANKED PACKS" value={eco.rankedSeasonPacks}
                       tooltip="Packs from Ranked Season Rewards"
                       onCommit={(n) => saveEconomy({ rankedSeasonPacks: n })} />
          <DerivedCell label="PASS PACKS" value={passPacksLeft}
                       tooltip="Pass Packs left on the track"
                       accessory={<PassUnlockedCheckbox checked={eco.passUnlocked}
                                                          onChange={(checked) => saveEconomy({ passUnlocked: checked })} />} />
          <DerivedCell label="FUTURE PACKS" value={futurePacks}
                       tooltip="Pass Packs plus Ranked Packs" />
          <DerivedCell label="TO OPEN" value={packsToOpen}
                       tooltip="Packs you own plus every Future Pack" />
          <DerivedCell label="PACKS NEEDED" value={rareMath && rareMath.packsNeeded}
                       tooltip="Extra Packs you need for a full Rare Playset" />
        </div>
      </div>

      {/* One list at a time on a phone, so reaching the mythics costs a tap and not 60 rows of scroll */}
      {isMobile && (
        <div className="grid grid-cols-2 gap-2 mb-3">
          {columns.map((col) => (
            <div
              key={col.key}
              className={cn("border",
                col.key === shownRarity ? "border-border2 bg-surface2" : "border-border bg-surface")}
            >
              <CompletionBar
                label={col.label} owned={col.owned} total={col.total} pct={col.pct} projected={col.projected}
                rarity={col.rarity} stats={col.stats}
                onToggleMode={() => (col.key === shownRarity ? toggleCopiesMode() : setShownRarity(col.key))}
              />
            </div>
          ))}
        </div>
      )}

      <div className={cn("grid gap-4 items-start", columnsCls)}>
        {columns
          .filter((col) => !isMobile || col.key === shownRarity)
          .map(({ key, label, sections, rarity, owned, total, pct, projected, stats }) => (
          <div key={key} className={cn(!narrow && !isMobile && "xl:col-span-2")}>
            {!isMobile && (
              <div className="border border-border bg-surface mb-3">
                <CompletionBar label={label} owned={owned} total={total} pct={pct} projected={projected}
                               rarity={rarity} stats={stats}
                               onToggleMode={toggleCopiesMode} />
              </div>
            )}
            <div className={cn("grid gap-4", sectionsCls)}>
              {sections.map((section) => (
                <CardSection
                  key={`${key}-${section.color}`}
                  label={section.label}
                  background={COLOR_HEX[section.color] ?? COLOR_HEX.C}
                  cards={section.cards}
                  identities={section.color === "M" || section.color === "L" ? lists.identities : undefined}
                  {...sectionProps}
                />
              ))}
            </div>
            {key === "mythic" && lists.specialGuests.length > 0 && (
              <div className="mt-4">
                <CardSection
                  label={lists.specialGuestsLabel}
                  background={RARITY_STYLE.mythic.gradient}
                  cards={lists.specialGuests}
                  identities={lists.identities}
                  {...sectionProps}
                />
              </div>
            )}
            {key === "mythic" && lists.alchemy.map((section) => (
              <div key={section.label} className="mt-4">
                <CardSection
                  label={section.label}
                  background={section.background}
                  cards={section.cards}
                  identities={lists.identities}
                  {...sectionProps}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
      {preview && <CardPreview {...preview} />}
      {opened && <OpenedCard {...opened} onClose={closeOpened} />}
    </div>
  );
}

const COLLECTION_SYNC_DELAY_MS = 700;

// A click updates the cached count immediately and queues a background upsert, so a burst of edits
// flushes as one batch after the clicks stop
function useCollectionSync(setCode: string, setCodes: Map<string, string>) {
  const qc = useQueryClient();
  const pending = useRef(new Map<string, CollectionCount>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (pending.current.size === 0) return;
    const batch = [...pending.current.values()];
    pending.current.clear();
    try {
      await saveCollectionCounts(batch);
      setSyncFailed(false);
    } catch {
      setSyncFailed(true);
      qc.invalidateQueries({ queryKey: ["tracker-collection", setCode] });
    }
  }, [setCode, qc]);

  const setCount = useCallback((card: string, owned: number) => {
    const cardName = collectionCardName(card);
    const count = { setCode: setCodes.get(cardName) ?? setCode, cardName, owned };
    qc.setQueryData<CollectionCount[]>(["tracker-collection", setCode], (old) => {
      const next = (old ?? []).filter((c) => c.cardName !== cardName || c.setCode !== count.setCode);
      next.push(count);
      return next;
    });
    pending.current.set(`${count.setCode}|${cardName}`, count);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, COLLECTION_SYNC_DELAY_MS);
  }, [setCode, setCodes, qc, flush]);

  useEffect(() => {
    const flushOnHide = () => { if (document.hidden) void flush(); };
    document.addEventListener("visibilitychange", flushOnHide);
    return () => {
      document.removeEventListener("visibilitychange", flushOnHide);
      void flush();
    };
  }, [flush]);

  return { setCount, syncFailed };
}

function CardSection({
  label, background, cards, identities, lookup, playsets, costs, touch, onSet, onOpen, onHover, onLeave,
}: {
  label: string; background: string; cards: string[]; identities?: Record<string, string[]>;
  lookup: (name: string) => number; playsets: boolean;
  costs?: Record<string, string>; touch: boolean;
  onSet: (card: string, n: number) => void;
  onOpen: (card: string) => void;
  onHover?: (el: HTMLElement, card: string) => void; onLeave: () => void;
}) {
  let owned = 0;
  for (const card of cards) {
    const copies = lookup(card);
    owned += playsets ? copies : Math.min(copies, 1);
  }
  const renderRow = (card: string) => (
    <CardRow
      key={card}
      card={card}
      besideStrip={identities != null}
      owned={lookup(card)}
      cost={costs?.[card]}
      touch={touch}
      onSet={onSet}
      onOpen={onOpen}
      onHover={onHover}
      onLeave={onLeave}
    />
  );
  return (
    <section className="border border-border">
      <header className="flex items-baseline gap-2 px-2.5 py-1.5" style={{ background }}>
        <span className="font-display text-[15px] tracking-[0.16em] text-bg">{label}</span>
        <span className="font-display tabular-nums ml-auto text-[15px] text-bg">
          {owned}/{cards.length * (playsets ? PLAYSET : 1)}
        </span>
      </header>
      <div className="flex flex-col gap-[1px] bg-border">
        {identities
          ? identityGroups(cards, identities).map((group, index) => (
            <div key={`${index}-${group.colors.join("")}`} className="flex gap-[1px]">
              <i className="w-1 shrink-0" style={{ background: identityStripBackground(group.colors) }} />
              <div className="flex flex-1 min-w-0 flex-col gap-[1px]">
                {group.cards.map(renderRow)}
              </div>
            </div>
          ))
          : cards.map(renderRow)}
      </div>
    </section>
  );
}

function identityStripBackground(colors: string[]): string {
  const maxFadeColors = 3;
  if (colors.length > maxFadeColors) {
    return COLOR_HEX.M;
  }
  if (colors.length === 1) {
    return COLOR_HEX[colors[0]];
  }
  return `linear-gradient(180deg, ${colors.map((color) => COLOR_HEX[color]).join(", ")})`;
}

function identityGroups(cards: string[], identities: Record<string, string[]>) {
  const groups: Array<{ colors: string[]; cards: string[] }> = [];
  for (const card of cards) {
    const colors = identities[card] ?? [];
    const last = groups[groups.length - 1];
    if (last && last.colors.join("") === colors.join("")) {
      last.cards.push(card);
    } else {
      groups.push({ colors, cards: [card] });
    }
  }
  return groups;
}

interface HoveredCard {
  card: string;
  setCode: string;
  sources: string[];
  anchor: PreviewAnchor;
}

function CardPreview({ card, setCode, sources, anchor }: HoveredCard) {
  const { src, onError } = useFallbackImage(sources);
  const { data: printings } = useQuery({
    queryKey: ["tracker-printings", card],
    queryFn: () => fetchUnlockedPrintings(card),
    staleTime: 60_000,
  });
  if (!src) return null;
  const ownedIn = (printings ?? []).map((printing) => printing.setCode);
  const ownedElsewhere = ownedIn.some((code) => code !== setCode);
  return (
    <PreviewShell anchor={anchor}>
      <img src={src} alt="" onError={onError} className="w-full rounded-[4.75%/3.5%]" />
      {ownedElsewhere && <OwnedSets setCodes={ownedIn} />}
    </PreviewShell>
  );
}

function OwnedSets({ setCodes }: { setCodes: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-1.5 pb-0.5 pt-2">
      {setCodes.map((code) => (
        <span key={code} className="flex items-center gap-1 font-display text-[14px] tracking-[0.06em] text-text">
          <SetGlyph code={code} size={14} />
          {code}
        </span>
      ))}
    </div>
  );
}

function OpenedCard({ card, sources, onClose }: { card: string; sources: string[]; onClose: () => void }) {
  const { src, onError } = useFallbackImage(sources);
  if (!src) return null;
  return <CardImageModal src={src} alt={frontFace(card)} onError={onError} onClose={onClose} />;
}

// The faint bar behind the solid one is the spreadsheet's "after packs + future" projection, and the
// owned count doubles as the playset/singles switch
function CompletionBar({
  label, owned, total, pct, projected, rarity, stats, onToggleMode,
}: {
  label: string; owned: number; total: number; pct: number; projected: number | null; rarity: RarityStyle;
  stats: CompletionStats;
  onToggleMode: () => void;
}) {
  // Radix closes an uncontrolled tooltip on pointer down, and this trigger is also the mode switch
  const [hovered, setHovered] = useState(false);

  return (
    <Tooltip label={<CompletionPanel stats={stats} />} open={hovered} className="px-3 py-2">
      <button
        onClick={onToggleMode}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        className="group block w-full text-left px-2.5 py-1"
      >
        <div className="flex items-baseline gap-2">
          <span className="font-display text-[14px] tracking-[0.16em]" style={{ color: rarity.color }}>
            {label}
          </span>
          <span
            className="font-display tabular-nums text-[16px] text-text ml-auto"
            style={hovered ? { color: rarity.color } : undefined}
          >
            {owned}/{total}
          </span>
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="relative h-[6px] flex-1 min-w-0 bg-bg overflow-hidden">
            {projected != null && (
              <i className="absolute inset-y-0 left-0 opacity-30"
                 style={{ width: `${Math.min(projected, 100)}%`, background: rarity.gradient }} />
            )}
            <i className="absolute inset-y-0 left-0"
               style={{ width: `${Math.min(pct, 100)}%`, background: rarity.gradient }} />
          </span>
          <span className="font-display tabular-nums text-[15px] shrink-0" style={{ color: rarity.color }}>
            {pct}%
          </span>
          {projected != null && (
            <span className="font-display tabular-nums text-[15px] shrink-0"
                  style={{ color: rarity.color, opacity: 0.7 }}>
              {projected}%
            </span>
          )}
        </div>
      </button>
    </Tooltip>
  );
}

/** Label and value are separate cells, so the whole block reads as one grid of equal boxes */
function CellLabel({ label, tooltip }: { label: string; tooltip: string }) {
  return (
    <Tooltip label={tooltip}>
      <div className="bg-surface px-2.5 py-1.5 flex items-center">
        <span className={cn("whitespace-nowrap", SUBLABEL_CLS)}>{label}</span>
      </div>
    </Tooltip>
  );
}

function EconomyCell({
  label, value, tooltip, onCommit,
}: { label: string; value: number; tooltip: string; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  return (
    <>
      <CellLabel label={label} tooltip={tooltip} />
      <Tooltip label={tooltip}>
        <label className="bg-bg flex items-center cursor-text hover:bg-surface2">
          <input
            value={draft}
            inputMode="numeric"
            aria-label={label}
            onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={() => { const n = Number(draft || 0); if (n !== value) onCommit(n); }}
            size={2}
            className="w-full min-w-0 px-2.5 py-1.5 bg-transparent text-center font-display tabular-nums
                       text-[17px] text-text outline-none"
          />
        </label>
      </Tooltip>
    </>
  );
}

function rareLedger(math: RareCompletionMath): ProjectionLedger {
  const terms = [
    { label: "Owned copies", value: math.owned },
    { label: `${math.packsToOpen} Packs × ${math.raresPerPack.toFixed(3)}`, value: math.packsToOpen * math.raresPerPack },
  ];
  if (math.goldenPacks) {
    terms.push({
      label: `${math.goldenPacks} Golden × ${math.raresPerGoldenPack.toFixed(1)}`,
      value: math.goldenPacks * math.raresPerGoldenPack,
    });
  }
  return { terms, projected: math.projected, total: math.playsetTotal };
}

function mythicLedger(math: MythicCompletionMath): ProjectionLedger {
  const terms = [
    { label: "Owned copies", value: math.owned },
    {
      label: `${math.packsToOpen} Packs × ${math.mythicsPerPack.toFixed(3)}`,
      value: math.packsToOpen * math.mythicsPerPack,
    },
  ];
  if (math.goldenPacks) {
    terms.push({
      label: `${math.goldenPacks} Golden × ${math.mythicsPerGoldenPack.toFixed(2)}`,
      value: math.goldenPacks * math.mythicsPerGoldenPack,
    });
  }
  if (math.remainingIcrs) {
    terms.push({ label: `${math.remainingIcrs} Mastery ICRs`, value: math.remainingIcrs });
  }
  return { terms, projected: math.projected, total: math.playsetTotal };
}

/** Computed from the economy inputs, so it carries no input affordance */
function DerivedCell({
  label, value, tooltip, accessory,
}: { label: string; value: number | null; tooltip: string; accessory?: ReactNode }) {
  const valueBox = (
    <div className="relative bg-surface px-2.5 py-1.5 flex items-center justify-center">
      <span className="font-display tabular-nums text-[17px] text-subtle">{value}</span>
      {accessory && <div className="absolute right-2 top-1/2 -translate-y-1/2 flex">{accessory}</div>}
    </div>
  );
  return (
    <>
      <CellLabel label={label} tooltip={tooltip} />
      {accessory ? valueBox : <Tooltip label={tooltip}>{valueBox}</Tooltip>}
    </>
  );
}

function PassUnlockedCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Tooltip label="Unlocked">
      <input
        type="checkbox"
        aria-label="Mastery Pass unlocked"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 cursor-pointer accent-green"
      />
    </Tooltip>
  );
}

const CardRow = memo(function CardRow({
  card, owned, cost, besideStrip = false, touch = false, onSet, onOpen, onHover, onLeave,
}: {
  card: string; owned: number;
  besideStrip?: boolean;
  /** Scryfall mana cost, shown only where the row has room for it */
  cost?: string;
  /** a tap is the only gesture on a phone, so the count wraps 4 → 0 and the target grows */
  touch?: boolean;
  onSet: (card: string, n: number) => void;
  onOpen: (card: string) => void;
  onHover?: (el: HTMLElement, card: string) => void; onLeave: () => void;
}) {
  const nameRef = useShrinkToFit(frontFace(card), NAME_MAX_PX, NAME_MIN_PX);
  const nextCount = () => {
    if (owned < PLAYSET) return owned + 1;
    return touch ? 0 : null;
  };

  return (
    <div
      onMouseEnter={onHover && ((e) => onHover(e.currentTarget, card))}
      onMouseLeave={onLeave}
      className="bg-surface flex items-stretch"
    >
      <button
        type="button"
        onClick={() => onOpen(card)}
        className="flex flex-1 min-w-0 items-center text-left outline-none"
      >
        <span
          ref={nameRef}
          className={cn("flex-1 min-w-0 truncate pr-2 font-serif",
            besideStrip ? "pl-[17px]" : "pl-3",
            touch ? "py-2" : "py-[3px]",
            owned === 0 ? "text-muted" : "text-text")}
        >
          {frontFace(card)}
        </span>
        {cost && (
          <span className="shrink-0 pr-2">
            <ManaCost cost={cost} size={12} />
          </span>
        )}
      </button>
      <button
        aria-label={touch
          ? `${frontFace(card)}, ${owned} owned. Tap to add, tap again past four to clear`
          : `${frontFace(card)}, ${owned} owned. Click to add, right click to remove`}
        onClick={() => { const n = nextCount(); if (n != null) onSet(card, n); }}
        onContextMenu={(e) => { e.preventDefault(); if (owned > 0) onSet(card, owned - 1); }}
        className={cn(
          "font-display tabular-nums text-[16px] shrink-0 text-center select-none",
          touch ? "w-11" : "w-9",
          "border-0 border-l border-border outline-none hover:bg-surface2",
          owned === PLAYSET ? "bg-green/15 text-green" : "bg-bg text-text",
        )}
      >
        {owned}
      </button>
    </div>
  );
});

const NAME_MAX_PX = 15;
const NAME_MIN_PX = 10;

/** Steps a one-line label down until it fits its cell, so a long card name never ends in an ellipsis */
function useShrinkToFit(text: string, maxPx: number, minPx: number) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const measuredAt = useRef(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    measuredAt.current = 0;
    const fit = () => {
      const width = el.clientWidth;
      if (!width || width === measuredAt.current) {
        return;
      }
      measuredAt.current = width;
      el.style.fontSize = `${maxPx}px`;
      if (el.scrollWidth <= width) {
        return;
      }
      let size = Math.max(minPx, Math.floor((maxPx * width) / el.scrollWidth));
      el.style.fontSize = `${size}px`;
      while (size > minPx && el.scrollWidth > width) {
        size -= 1;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    const refitAfterFonts = () => { measuredAt.current = 0; fit(); };
    document.fonts?.ready.then(refitAfterFonts);
    return () => observer.disconnect();
  }, [text, maxPx, minPx]);

  return ref;
}

interface ColorSection {
  color: "W" | "U" | "B" | "R" | "G" | "M" | "C" | "L";
  label: string;
  cards: string[];
}

const SECTION_ORDER: Array<ColorSection["color"]> = ["W", "U", "B", "R", "G", "M", "C", "L"];
const SECTION_LABELS: Record<ColorSection["color"], string> = {
  W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", M: "Multicolor", C: "Colorless", L: "Lands",
};
const WUBRG = "WUBRG";
const ARENA_PAIR_ORDER = ["WU", "WB", "UB", "UR", "BR", "BG", "RG", "RW", "GW", "GU"];

function collectionLists(pool: SetCardPool) {
  const { cards, specialGuests } = pool;
  const alchemy = pool.alchemy ?? [];
  const costs: Record<string, string> = {};
  const identities: Record<string, string[]> = {};
  for (const card of [...cards, ...specialGuests, ...alchemy]) {
    if (card.manaCost) {
      costs[card.name] = card.manaCost;
    }
    const colors = arenaColors(card);
    identities[card.name] = colors.length === 0 ? ["C"] : arenaPairOrdered(wubrgSorted(colors));
  }
  return {
    rares: colorSections(cards.filter((card) => card.rarity === "rare")),
    mythics: colorSections(cards.filter((card) => card.rarity === "mythic")),
    specialGuests: arenaSorted(specialGuests),
    specialGuestsLabel: pool.specialGuestsLabel ?? "Special Guests",
    alchemy: [
      {
        label: "Alchemy Rares",
        background: "linear-gradient(-45deg, #652978 0%, #c09ac5 50%, #652978 100%)",
        cards: arenaSorted(alchemy.filter((card) => card.rarity === "rare")),
      },
      {
        label: "Alchemy Mythics",
        background: "linear-gradient(-45deg, #652978 0%, #94284d 35%, #d5602e 50%, #94284d 65%, #652978 100%)",
        cards: arenaSorted(alchemy.filter((card) => card.rarity === "mythic")),
      },
    ].filter((section) => section.cards.length > 0),
    costs,
    identities,
  };
}

function colorSections(cards: SetCard[]): ColorSection[] {
  const bySection = new Map<ColorSection["color"], SetCard[]>();
  for (const card of cards) {
    const key = card.land ? "L" : sectionColor(arenaColors(card));
    if (!bySection.has(key)) {
      bySection.set(key, []);
    }
    bySection.get(key)!.push(card);
  }
  const sections: ColorSection[] = [];
  for (const color of SECTION_ORDER) {
    const sectionCards = bySection.get(color);
    if (sectionCards?.length) {
      const names = [...sectionCards].sort(compareArenaOrder).map((card) => card.name);
      sections.push({ color, label: SECTION_LABELS[color], cards: names });
    }
  }
  return sections;
}

function arenaSorted(cards: SetCard[]): string[] {
  return colorSections(cards).flatMap((section) => section.cards);
}

/** Arena sorts spells by the colors of their cost and lands by what they produce */
function arenaColors(card: SetCard): string[] {
  if (card.land || !card.colors) {
    return card.colorIdentity;
  }
  return card.colors;
}

function sectionColor(identity: string[]): ColorSection["color"] {
  if (identity.length === 0) {
    return "C";
  }
  if (identity.length > 1) {
    return "M";
  }
  return identity[0] as ColorSection["color"];
}

function compareArenaOrder(a: SetCard, b: SetCard): number {
  const byIdentity = identityRank(arenaColors(a)) - identityRank(arenaColors(b));
  if (byIdentity !== 0) {
    return byIdentity;
  }
  const aCost = arenaCost(a);
  const bCost = arenaCost(b);
  if (aCost.kind !== bCost.kind) {
    return aCost.kind - bCost.kind;
  }
  return aCost.manaValue - bCost.manaValue;
}

function identityRank(identity: string[]): number {
  const colors = wubrgSorted(identity);
  if (colors.length !== 2) {
    const wheelPositions = colors.map((color) => WUBRG.indexOf(color)).join("");
    return ARENA_PAIR_ORDER.length + colors.length * 1000 + Number(wheelPositions || 0);
  }
  const pair = colors.join("");
  const reversed = [...colors].reverse().join("");
  for (let i = 0; i < ARENA_PAIR_ORDER.length; i++) {
    if (ARENA_PAIR_ORDER[i] === pair || ARENA_PAIR_ORDER[i] === reversed) {
      return i;
    }
  }
  return ARENA_PAIR_ORDER.length;
}

const COST_KIND = { spell: 0, xSpell: 1, land: 2 };

function arenaCost(card: SetCard): { kind: number; manaValue: number } {
  if (!card.manaCost) {
    return { kind: COST_KIND.land, manaValue: 0 };
  }
  const castableCost = card.layout === "split" ? card.manaCost : card.manaCost.split(" // ")[0];
  const symbols = castableCost.match(/\{[^}]+\}/g) ?? [];
  let manaValue = 0;
  let hasX = false;
  for (const symbol of symbols) {
    const inner = symbol.slice(1, -1);
    if (inner === "X" || inner === "Y" || inner === "Z") {
      hasX = true;
      continue;
    }
    const generic = Number(inner.split("/")[0]);
    manaValue += Number.isNaN(generic) ? 1 : generic;
  }
  return { kind: hasX ? COST_KIND.xSpell : COST_KIND.spell, manaValue };
}

function arenaPairOrdered(colors: string[]): string[] {
  if (colors.length === 2 && !ARENA_PAIR_ORDER.includes(colors.join(""))) {
    return [...colors].reverse();
  }
  return colors;
}

function wubrgSorted(identity: string[]): string[] {
  return [...identity].sort((a, b) => WUBRG.indexOf(a) - WUBRG.indexOf(b));
}
