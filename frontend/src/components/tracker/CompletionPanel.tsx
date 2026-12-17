import type { ReactNode } from "react";

import type { SinglesOutlook } from "../../data/collectionProjection";

export interface CompletionStats {
  rarity: "Rare" | "Mythic";
  accent: string;
  singlesMissing: number;
  draftsToComplete: number | null;
  copiesToComplete: number | null;
  outlook: SinglesOutlook | null;
  ledger: ProjectionLedger | null;
}

export interface ProjectionLedger {
  terms: Array<{ label: string; value: number }>;
  projected: number;
  total: number;
}

export function CompletionPanel({ stats }: { stats: CompletionStats }) {
  const toComplete = stats.copiesToComplete == null
    ? stats.draftsToComplete
    : `${stats.draftsToComplete ?? "-"} / ${stats.copiesToComplete}`;
  return (
    <div className="w-[320px] flex flex-col gap-3 py-1">
      <div className="grid grid-cols-2 gap-[1px] bg-border2 border border-border2">
        <StatTile label="Singles missing" value={stats.singlesMissing} />
        <StatTile
          label={stats.copiesToComplete == null ? "Drafts to complete" : `Drafts or ${stats.rarity}s`}
          value={toComplete}
        />
        {stats.outlook && (
          <>
            <StatTile label="Expected after Packs" value={stats.outlook.missing.toFixed(1)} accent={stats.accent} />
            <StatTile label={`${stats.rarity} Wildcards`} value={Math.round(stats.outlook.wildcards)} />
          </>
        )}
      </div>
      {stats.ledger && <LedgerSection ledger={stats.ledger} />}
    </div>
  );
}

function StatTile({ label, value, accent }: { label: string; value: ReactNode | null; accent?: string }) {
  return (
    <div className="bg-black px-2.5 py-2 flex flex-col gap-0.5">
      <span className="font-display tabular-nums text-[22px] leading-none text-text"
            style={accent ? { color: accent } : undefined}>
        {value ?? "-"}
      </span>
      <span className="text-[12px] text-subtle">{label}</span>
    </div>
  );
}

function LedgerSection({ ledger }: { ledger: ProjectionLedger }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="font-display text-[12px] tracking-[0.16em] text-subtle border-b border-border2 pb-1">
        PLAYSET PROJECTION
      </div>
      {ledger.terms.map((term, i) => (
        <div key={term.label} className="flex items-baseline justify-between gap-4">
          <span className="text-[13px] text-subtle">{term.label}</span>
          <span className="font-display tabular-nums text-[14px] text-text">
            {i === 0 ? term.value : `+${term.value.toFixed(1)}`}
          </span>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 border-t border-border2 pt-1">
        <span className="text-[13px] text-text">Projected</span>
        <span className="font-display tabular-nums text-[15px] text-text">
          {Math.floor(ledger.projected)} / {ledger.total}
        </span>
      </div>
    </div>
  );
}
