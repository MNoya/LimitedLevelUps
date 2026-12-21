import { useDeferredValue, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { draftSetsOnly, PLAYSET, type CountMode } from "../../data/collectionSets";
import { useSets } from "../../data/hooks";
import { fetchLatestCollectionSync, searchCollection, type CollectionSet } from "../../data/trackerApi";
import { collectionPath, playerPath, relativeTime } from "../../data/utils";
import { cn } from "../../lib/utils";
import { useIsMobile } from "../../lib/use-is-mobile";
import { SetGlyph } from "../Brand";
import { TabButton } from "../TabButton";
import { usePageTitleOverride } from "../DocumentTitle";
import { SetList } from "./CollectionSetList";
import { CollectionSummary } from "./CollectionSummary";
import { SyncKeyButton } from "./SyncKeyButton";

type SetScope = "draft" | "all";

export const CollectionOverview = ({ slug }: { slug: string }) => {
  usePageTitleOverride("Arena Collection");
  const [query, setQuery] = useState("");
  const searchText = useDeferredValue(query.trim());
  const [params, setParams] = useSearchParams();
  const scope: SetScope = params.get("sets") === "all" ? "all" : "draft";
  const mode: CountMode = params.get("count") === "singles" ? "singles" : "playsets";
  const setPath = useSetPath(slug);
  const compact = useIsMobile(640);
  const { data: leaderboardSets } = useSets();
  const {
    data: sync,
    isLoading,
    error,
  } = useQuery({ queryKey: ["tracker-collection-sync"], queryFn: fetchLatestCollectionSync, staleTime: 60_000 });

  const choose = (name: string, value: string) => {
    params.set(name, value);
    setParams(params, { replace: true });
  };

  if (isLoading) {
    return <CollectionSkeleton />;
  }
  if (error) {
    return <p className="text-[14px] text-red">Your collection failed to load</p>;
  }
  if (!sync) {
    return (
      <div className="flex items-center gap-3 text-[14px] text-subtle">
        <SyncKeyButton panelSide="left" />
        No Arena sync yet
      </div>
    );
  }
  const draftSets = draftSetsOnly(
    sync.sets,
    (leaderboardSets ?? []).map((set) => set.code),
  );
  const shown = [...(scope === "draft" ? draftSets : sync.sets)].sort(compareNewestFirst);
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-4">
      <CollectionSummary sync={sync} sets={shown} mode={mode} />
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
          <Segments
            value={scope}
            options={[
              { value: "draft", label: "DRAFT SETS" },
              { value: "all", label: "ALL SETS" },
            ]}
            onChange={(next) => choose("sets", next)}
          />
          <Segments
            value={mode}
            options={[
              { value: "playsets", label: "PLAYSETS" },
              { value: "singles", label: "SINGLES" },
            ]}
            onChange={(next) => choose("count", next)}
          />
        </span>
        <CardSearch value={query} onChange={setQuery} />
        {!compact && <SyncStatus syncedAt={sync.syncedAt} />}
      </div>
      {searchText.length > 1 ? (
        <SearchResults slug={slug} query={searchText} sets={sync.sets} />
      ) : (
        <SetList sets={shown} mode={mode} setPath={setPath} />
      )}
      {compact && (
        <div className="flex">
          <SyncStatus syncedAt={sync.syncedAt} />
        </div>
      )}
    </div>
  );
};

const SyncStatus = ({ syncedAt }: { syncedAt: string }) => (
  <span className="ml-auto flex items-center gap-3">
    <span className="text-[14px] text-subtle" title={new Date(syncedAt).toLocaleString()}>
      Synced {syncAge(syncedAt)}
    </span>
    <SyncKeyButton />
  </span>
);

const CollectionSkeleton = () => (
  <div
    aria-busy="true"
    aria-label="Loading your collection"
    className="mx-auto flex w-full max-w-[1200px] flex-col gap-4"
  >
    <div className="h-[194px] animate-pulse border border-border bg-surface lg:h-[126px]" />
    <div className="flex gap-3">
      <span className="h-9 w-[160px] animate-pulse bg-surface" />
      <span className="h-9 w-[160px] animate-pulse bg-surface" />
      <span className="hidden h-9 w-[280px] animate-pulse bg-surface sm:block" />
    </div>
    <div className="flex flex-col gap-[1px] sm:hidden">
      {Array.from({ length: 8 }, (_, index) => (
        <span key={index} className="h-[66px] animate-pulse bg-surface" />
      ))}
    </div>
    <div className="hidden grid-cols-2 gap-3 sm:grid lg:grid-cols-4">
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="flex h-[214px] flex-col border border-border bg-surface">
          <span className="h-[60px] animate-pulse border-b border-border bg-surface2" />
          <span className="m-4 h-5 w-24 animate-pulse bg-surface2" />
          <span className="mx-4 h-[6px] animate-pulse bg-surface2" />
        </div>
      ))}
    </div>
  </div>
);

const CardSearch = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <label className="relative flex h-9 w-full items-center sm:w-[280px]">
    <Search size={15} className="pointer-events-none absolute left-3 text-subtle" />
    <input
      type="text"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder="Search any card"
      aria-label="Search any card"
      className="h-full w-full border border-border bg-surface pl-9 pr-8 text-[14px] text-text outline-none
                 placeholder:text-subtle focus:border-green"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange("")}
        aria-label="Clear search"
        className="absolute right-2.5 text-subtle hover:text-text"
      >
        <X size={15} />
      </button>
    )}
  </label>
);

const Segments = <Value extends string>({
  value,
  options,
  onChange,
}: {
  value: Value;
  options: Array<{ value: Value; label: string }>;
  onChange: (value: Value) => void;
}) => (
  <span className="flex min-w-0 sm:w-[220px]">
    {options.map((option) => (
      <TabButton key={option.value} active={option.value === value} onClick={() => onChange(option.value)}>
        {option.label}
      </TabButton>
    ))}
  </span>
);

const SearchResults = ({ slug, query, sets }: { slug: string; query: string; sets: CollectionSet[] }) => {
  const resultLimit = 100;
  const setPath = useSetPath(slug);
  const { data: printings, error } = useQuery({
    queryKey: ["tracker-collection-search", query],
    queryFn: () => searchCollection(query, resultLimit),
    placeholderData: keepPreviousData,
  });
  if (error) {
    return <p className="text-[14px] text-red">Search failed</p>;
  }
  if (!printings) {
    return <p className="text-[14px] text-subtle">Searching</p>;
  }
  if (printings.length === 0) {
    return <p className="text-[14px] text-subtle">No Arena card matches {query}</p>;
  }
  const setNames = new Map(sets.map((set) => [set.code, set.name]));
  return (
    <section>
      {printings.length === resultLimit && (
        <p className="mb-2 text-[14px] text-subtle">Showing the first {resultLimit} matches</p>
      )}
      <div className="border border-border bg-surface">
        {printings.map((printing) => (
          <Link
            key={`${printing.setCode}-${printing.cardName}`}
            to={setPath(printing.setCode)}
            className="grid grid-cols-[minmax(0,1fr)_auto_36px] items-stretch border-b border-border last:border-b-0
                       hover:bg-surface2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px]"
          >
            <span className="truncate px-4 py-2 font-serif text-[15px] text-text">{printing.cardName}</span>
            <span className="flex min-w-0 items-center gap-x-2.5 py-2 pr-3">
              <SetGlyph code={printing.setCode} size={16} />
              <span className="font-display text-[14px] tracking-[0.08em] text-text">{printing.setCode}</span>
              <span className="hidden truncate text-[14px] text-subtle sm:inline">
                {setNames.get(printing.setCode)}
              </span>
            </span>
            <span
              className={cn(
                "flex items-center justify-center border-l border-border font-display text-[16px] tabular-nums",
                printing.owned === PLAYSET ? "bg-green/15 text-green" : "bg-bg text-text",
              )}
            >
              {printing.owned}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
};

const useSetPath = (slug: string): ((setCode: string) => string) => {
  const { data: draftSets } = useSets();
  const draftSetCodes = new Set((draftSets ?? []).map((set) => set.code));
  return (setCode) => {
    if (draftSetCodes.has(setCode)) {
      return `${playerPath(slug, setCode)}/collection`;
    }
    return `${collectionPath(slug)}/${setCode}`;
  };
};

const syncAge = (syncedAt: string): string => {
  const age = relativeTime(syncedAt);
  return age === "now" ? "just now" : `${age} ago`;
};

const compareNewestFirst = (a: CollectionSet, b: CollectionSet): number =>
  (b.releasedAt ?? "").localeCompare(a.releasedAt ?? "") || a.code.localeCompare(b.code);
