import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AppHeader } from "../components/AppHeader";
import { AAvatar } from "../components/Brand";
import { FilterDropdown } from "../components/FilterDropdown";
import { RankMovement } from "../components/RankMovement";
import { FormulaBox, FormulaOp, FormulaSum, FormulaTerm } from "../components/ScoringFormula";
import { SectionLabel } from "../components/SectionLabel";
import { SetFilterDropdown, setFilterOptionsFrom } from "../components/SetFilterDropdown";
import { SetSwitcherDesktop } from "../components/SetSwitcher";
import { TabLink } from "../components/TabButton";
import { ACTIVE_SET_CODE } from "../data/constants";
import { FORMAT_OPTIONS, type FilterOption } from "../data/filters";
import { FMT_COLORS, FMT_DEFAULT_COLOR, renderFormatOption } from "../data/format-display";
import { useScoringLabPlayers, useSets } from "../data/hooks";
import { isMtgoFlashbackCode } from "../data/mtgoSets";
import { podBoardWindowFor } from "../data/podFormats";
import {
  buildScoringLab,
  MIDDLE_PULL_EVENTS,
  PROPOSAL_BOARDS,
  type FormatCountShift,
  type ScoringLabBoard,
  type ScoringLabProposal,
  type ScoringLabRecord,
  type ScoringLabRow,
  type ScoringLabSummary,
  type TrophiesWinrateVariant,
} from "../data/scoringLab";
import { isCubeCode, playerPath } from "../data/utils";
import { useIsMobile, useSetVisibleCap } from "../lib/use-is-mobile";
import type { SetSummary } from "../types/leaderboard";
import { SCORING_LAB_TITLE } from "../data/pageTitles";

export const ScoringLabPage = () => {
  const isMobile = useIsMobile();
  const [params] = useSearchParams();
  const { data: allSets } = useSets();
  const sets = useMemo(() => labSets(allSets ?? []), [allSets]);
  const setCode = params.get("set") ?? sets.find((s) => s.isActive)?.code ?? ACTIVE_SET_CODE;
  const proposal = proposalFrom(params.get("proposal"));
  const boards = PROPOSAL_BOARDS[proposal];
  const requestedBoard = params.get("board") as ScoringLabBoard | null;
  const board = requestedBoard && boards.includes(requestedBoard) ? requestedBoard : boards[0];
  const variant = variantFrom(params.get("variant"));
  const { data: players, isLoading, error } = useScoringLabPlayers(setCode);
  const result = useMemo(
    () => (players ? buildScoringLab(players, proposal, board, variant) : null),
    [players, proposal, board, variant],
  );
  const hrefWith = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      next.set(key, value);
    }
    return `?${next}`;
  };
  const copy = PROPOSAL_COPY[proposal];
  const chipCap = useSetVisibleCap(sets.length);
  const chipsThatFit = useChipsThatFit();
  const boardPicker =
    boards.length > 1 ? (
      <FilterDropdown
        value={board === "Overall" ? "ALL" : board}
        options={boardOptions(boards)}
        hrefFor={(value) => hrefWith({ board: value === "ALL" ? "Overall" : value })}
        renderValue={renderFormatOption}
        renderOption={renderFormatOption}
        variant={isMobile ? "mobile" : "desktop"}
      />
    ) : null;

  return (
    <div className="bg-bg text-text min-h-screen flex flex-col page-fade">
      <AppHeader {...SCORING_LAB_TITLE} />
      <div className="px-5 md:px-6 xl:px-10 py-5 border-b border-border bg-surface flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <h1 className="font-display text-[18px] md:text-[22px] text-text tracking-[0.18em]">
            SCORING <span className="text-green">LAB</span>
          </h1>
          <p className="flex-1 min-w-[280px] text-[13px] md:text-[14px] text-subtle leading-[1.6]">{INTRO}</p>
        </div>
        {isMobile ? (
          <div className="flex flex-col gap-2">
            <SetFilterDropdown
              value={setCode}
              options={setFilterOptionsFrom(sets)}
              hrefFor={(code) => hrefWith({ set: code })}
              variant="mobile"
              searchable
            />
            <FilterDropdown
              value={proposal}
              options={PROPOSAL_OPTIONS}
              hrefFor={(value) => hrefWith({ proposal: value })}
              variant="mobile"
            />
          </div>
        ) : (
          <SetSwitcherDesktop
            sets={sets}
            activeCode={setCode}
            hrefFor={(code) => hrefWith({ set: code })}
            extraHide={chipCap - chipsThatFit}
          />
        )}
      </div>
      {!isMobile && (
        <div className="flex border-b border-border px-5 md:px-6 xl:px-10">
          {PROPOSAL_OPTIONS.map((option) => (
            <TabLink key={option.value} active={option.value === proposal} to={hrefWith({ proposal: option.value })}>
              {option.label}
            </TabLink>
          ))}
        </div>
      )}

      <main className="flex-1 flex flex-col gap-6 px-5 md:px-6 xl:px-10 pt-6 pb-12">
        <ProposalExplainer
          copy={copy}
          variant={proposal === "trophies-wr" ? variant : null}
          formulaControl={
            proposal === "trophies-wr" ? (
              <div className="flex flex-wrap items-center gap-4">
                <SectionLabel size={17} letterSpacing="0.18em" className="text-text">
                  WINRATE
                </SectionLabel>
                <FilterDropdown
                  value={variant}
                  options={VARIANT_OPTIONS}
                  hrefFor={(value) => hrefWith({ variant: value })}
                  variant={isMobile ? "mobile" : "desktop"}
                />
              </div>
            ) : null
          }
        />

        {isLoading && <Notice>LOADING THE BOARD</Notice>}
        {error && <Notice>THE BOARD DID NOT LOAD, TRY AGAIN IN A MOMENT</Notice>}
        {result && result.rows.length === 0 && <Notice>NO SCORED RESULTS FOR THIS SET YET</Notice>}
        {result && result.rows.length > 0 && proposal === "today" && (
          <TodayBoard rows={result.rows} setCode={setCode} compact={isMobile} board={board} control={boardPicker} />
        )}
        {result && result.rows.length > 0 && proposal !== "today" && (
          <>
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-6 items-start">
              <RankScatter
                rows={result.rows}
                setCode={setCode}
                compact={isMobile}
                board={board}
                control={boardPicker}
              />
              <div className="flex flex-col gap-6">
                <SummaryChips summary={result.summary} />
                {proposal === "trophies-wr" && <SimulatedChips variant={variant} />}
                {proposal !== "trophies-wr" && result.formatCountShift.length > 0 && (
                  <FormatCountShiftBars shifts={result.formatCountShift} />
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <MoverList
                title="BIGGEST CLIMBS"
                rows={climbers(result.rows)}
                setCode={setCode}
                compact={isMobile}
                board={board}
                control={boardPicker}
              />
              <MoverList
                title="BIGGEST DROPS"
                rows={drops(result.rows)}
                setCode={setCode}
                compact={isMobile}
                board={board}
                control={boardPicker}
              />
            </div>
            <MoverList
              title={`TOP 100 - ${boardLabel(board)}`}
              rows={result.rows.slice(0, 100)}
              setCode={setCode}
              compact={isMobile}
              detailed
              board={board}
              control={boardPicker}
            />
          </>
        )}

        <p className="text-[13px] text-subtle leading-[1.6]">{METHOD_NOTE}</p>
      </main>
    </div>
  );
};

interface ProposalCopy {
  tab: string;
  summary: string;
  rateTerm: string;
  confidenceTerm: string;
  definitions: { term: string; code: string }[];
}

const INTRO =
  "Proposed scoring changes for the Leaderboard, scored on the same live data. Each one shows who would move against today's board.";

const METHOD_NOTE = "Points are shown as each proposal would score them, and Pod points stay as they are.";

const PROPOSAL_COPY: Record<ScoringLabProposal, ProposalCopy> = {
  today: {
    tab: "TODAY",
    summary: "How the Leaderboard scores today. Every proposal is compared against this board.",
    rateTerm: "Trophy Rate",
    confidenceTerm: "Confidence",
    definitions: [
      { term: "Trophy Rate", code: "trophies / events" },
      { term: "Confidence", code: "trophies / (trophies + 2)" },
    ],
  },
  "per-format-confidence": {
    tab: "PER-FORMAT CONFIDENCE",
    summary:
      "Each format's points shrink by that format's own trophy count. This was the rule before June 2026. A lucky short run counts for less, and so does every extra format a player tries. It only changes the All Formats board.",
    rateTerm: "Trophy Rate",
    confidenceTerm: "Format Confidence",
    definitions: [{ term: "Format Confidence", code: "format trophies / (format trophies + 2)" }],
  },
  "trophies-wr": {
    tab: "TROPHIES × WINRATE",
    summary:
      "Trophy rate is replaced by winrate. Trophy count still drives the score, but a run that misses a trophy no longer lowers it.",
    rateTerm: "Winrate",
    confidenceTerm: "Confidence",
    definitions: [{ term: "Winrate", code: "wins / (wins + losses)" }],
  },
  middle: {
    tab: "LEVEL-ADJUSTED RATE",
    summary: `Each format's trophy rate is pulled toward the player's level in their other formats, as if they had played ${MIDDLE_PULL_EVENTS} more events at that level. A lucky short run in one format counts for less, and playing several formats costs nothing. Players with one format are pulled toward the community's rate. It only changes the All Formats board.`,
    rateTerm: "Level-Adjusted Rate",
    confidenceTerm: "Confidence",
    definitions: [
      {
        term: "Level-Adjusted Rate",
        code: `(trophies + ${MIDDLE_PULL_EVENTS} × prior) / (events + ${MIDDLE_PULL_EVENTS})`,
      },
      { term: "Prior", code: "community rate × player's level in their other formats" },
    ],
  },
};

const PROPOSAL_OPTIONS: FilterOption[] = (Object.keys(PROPOSAL_COPY) as ScoringLabProposal[]).map((key) => ({
  value: key,
  label: PROPOSAL_COPY[key].tab,
}));

const VARIANT_COPY: Record<TrophiesWinrateVariant, { label: string; summary: string; term: string; code: string }> = {
  "as-written": {
    label: "RAW WINRATE",
    term: "Winrate",
    code: "wins / (wins + losses)",
    summary: "17lands wins and losses as they are, so Trad uses match winrate.",
  },
  game: {
    label: "GAME WINRATE",
    term: "Game Winrate",
    code: "game wins / games",
    summary: "Trad match records are converted to a game winrate, so every format uses games.",
  },
  "game-squared": {
    label: "GAME WINRATE SQUARED",
    term: "Game Winrate²",
    code: "(game wins / games)²",
    summary: "Game winrate squared, which weighs skill more and volume less.",
  },
};

const VARIANT_OPTIONS: FilterOption[] = (Object.keys(VARIANT_COPY) as TrophiesWinrateVariant[]).map((key) => ({
  value: key,
  label: VARIANT_COPY[key].label,
}));

const SIMULATED: Record<TrophiesWinrateVariant | "today", { grinder: number; sixThree: number; hiding: number }> = {
  today: { grinder: 55, sixThree: -2.4, hiding: 18 },
  "as-written": { grinder: 109, sixThree: 0.2, hiding: 6 },
  game: { grinder: 109, sixThree: 0.2, hiding: 6 },
  "game-squared": { grinder: 91, sixThree: 0.4, hiding: 13 },
};

const ProposalExplainer = ({
  copy,
  variant,
  formulaControl,
}: {
  copy: ProposalCopy;
  variant: TrophiesWinrateVariant | null;
  formulaControl: ReactNode;
}) => {
  const rateTerm = variant ? VARIANT_COPY[variant].term : copy.rateTerm;
  const definitions = variant ? [{ term: rateTerm, code: VARIANT_COPY[variant].code }] : copy.definitions;
  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-8 items-start">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 text-[13px] md:text-[14px] text-subtle leading-[1.6]">
          <p>{copy.summary}</p>
          {definitions.map((definition) => (
            <p key={definition.term}>
              <span className="text-text">{definition.term}</span>{" "}
              <code className="font-mono text-subtle text-[12px] md:text-[13px]">{definition.code}</code>
            </p>
          ))}
          {variant && <p className="text-text">{VARIANT_COPY[variant].summary}</p>}
        </div>
      </div>
      <FormulaBox footer={formulaControl}>
        <FormulaSum over="queues" />
        <FormulaTerm>Trophies</FormulaTerm>
        <FormulaOp>×</FormulaOp>
        <FormulaTerm>Weight</FormulaTerm>
        <FormulaOp>×</FormulaOp>
        <FormulaTerm>{rateTerm}</FormulaTerm>
        <FormulaOp>×</FormulaOp>
        <FormulaTerm>{copy.confidenceTerm}</FormulaTerm>
        <FormulaOp large>+</FormulaOp>
        <FormulaTerm>Pod</FormulaTerm>
      </FormulaBox>
    </section>
  );
};

const SummaryChips = ({ summary }: { summary: ScoringLabSummary }) => (
  <section className="flex flex-col gap-2">
    <SectionLabel size={17} letterSpacing="0.18em" className="text-text">
      HOW MUCH THE BOARD MOVES
    </SectionLabel>
    <ReadableRows
      rows={[
        { label: "Players on the board", value: String(summary.boardSize) },
        { label: "Today's top 10 still in the top 10", value: `${summary.top10Kept} of 10` },
        { label: "Average move in today's top 25", value: places(summary.meanMoveTop25) },
        { label: "Biggest move in today's top 25", value: places(summary.maxMoveTop25) },
        { label: "Average move in today's top 100", value: places(summary.meanMoveTop100) },
      ]}
    />
  </section>
);

const ReadableRows = ({ rows }: { rows: { label: string; value: ReactNode }[] }) => (
  <div className="flex flex-col gap-[1px]">
    {rows.map((row) => (
      <div key={row.label} className="flex items-center justify-between gap-4 bg-surface px-3 py-2.5">
        <span className="text-[14px] text-subtle leading-[1.4]">{row.label}</span>
        <span className="font-num text-[16px] text-text whitespace-nowrap">{row.value}</span>
      </div>
    ))}
  </div>
);

const SimulatedChips = ({ variant }: { variant: TrophiesWinrateVariant }) => {
  const today = SIMULATED.today;
  const proposed = SIMULATED[variant];
  const rows = [
    {
      label: "Score of a 55% player over 180 events, as a share of a 66% player over 60",
      from: `${today.grinder}%`,
      to: `${proposed.grinder}%`,
    },
    {
      label: "Score change from one more 6-3 run, for a 62% player",
      from: signed(today.sixThree),
      to: signed(proposed.sixThree),
    },
    {
      label: "Score change from hiding every 0-3 and 1-3 run, for a 62% player",
      from: signed(today.hiding),
      to: signed(proposed.hiding),
    },
  ];
  return (
    <section className="flex flex-col gap-2">
      <SectionLabel size={17} letterSpacing="0.18em" className="text-text">
        <span className="flex items-center gap-2">
          SIMULATED PLAYERS, TODAY <ArrowRight size={16} aria-label="to" /> PROPOSED
        </span>
      </SectionLabel>
      <ReadableRows rows={rows.map((row) => ({ label: row.label, value: <Change from={row.from} to={row.to} /> }))} />
    </section>
  );
};

const FormatCountShiftBars = ({ shifts }: { shifts: FormatCountShift[] }) => {
  let largest = 0.1;
  for (const shift of shifts) {
    largest = Math.max(largest, Math.abs(shift.medianChange));
  }
  return (
    <section className="flex flex-col gap-2">
      <SectionLabel size={17} letterSpacing="0.18em" className="text-text">
        WHO GAINS BY FORMATS PLAYED
      </SectionLabel>
      <p className="text-[14px] text-subtle leading-[1.5]">
        Median score change for today's top 50, grouped by how many formats each player has trophies in.
      </p>
      <div className="flex flex-col gap-[1px] bg-bg">
        {shifts.map((shift) => {
          const width = `${(Math.abs(shift.medianChange) / largest) * 50}%`;
          const gain = shift.medianChange >= 0;
          return (
            <div
              key={shift.formats}
              className="grid grid-cols-[110px_1fr_64px] md:grid-cols-[180px_1fr_72px] items-center gap-3 bg-surface px-3 py-2"
            >
              <span className="flex flex-col md:flex-row md:gap-x-3 text-[14px] text-text">
                <span>
                  {shift.formats === 3 ? "3+ formats" : `${shift.formats} format${shift.formats > 1 ? "s" : ""}`}
                </span>
                <span className="text-subtle">{shift.players} players</span>
              </span>
              <div className="relative h-3">
                <div className="absolute left-1/2 top-[-4px] bottom-[-4px] w-px bg-border2" />
                <div
                  className={gain ? "absolute left-1/2 h-full bg-green" : "absolute right-1/2 h-full bg-red"}
                  style={{ width }}
                />
              </div>
              <span className={`font-num text-[15px] text-right ${gain ? "text-green" : "text-red"}`}>
                {signed(Math.round(shift.medianChange * 1000) / 10)}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
};

const RankScatter = ({
  rows,
  setCode,
  compact,
  board,
  control,
}: {
  rows: ScoringLabRow[];
  setCode: string;
  compact: boolean;
  board: ScoringLabBoard;
  control: ReactNode;
}) => {
  const navigate = useNavigate();
  const [hovered, setHovered] = useState<ScoringLabRow | null>(null);
  const shown = rows.filter((r) => r.todayRank <= 100);
  const top = shown.length;
  let maxRank = top;
  for (const row of shown) {
    maxRank = Math.max(maxRank, row.newRank);
  }
  const width = compact ? 360 : 960;
  const height = compact ? 320 : 420;
  const left = 60;
  const right = 12;
  const topPad = 12;
  const bottom = 40;
  const x = (rank: number) => left + ((rank - 1) / Math.max(1, top - 1)) * (width - left - right);
  const y = (rank: number) => topPad + ((rank - 1) / Math.max(1, maxRank - 1)) * (height - topPad - bottom);
  const xTicks = rankTicks(top);
  const yTicks = rankTicks(maxRank);
  return (
    <section className="flex flex-col gap-2">
      <TableHeader title="RANK TODAY VS PROPOSED" control={control} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-subtle">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: SCATTER.up }} />
          CLIMBS 3+ PLACES
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: SCATTER.down }} />
          DROPS 3+ PLACES
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: SCATTER.flat }} />
          WITHIN 2 PLACES
        </span>
      </div>
      <div className="relative bg-surface border border-border">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="block w-full"
          role="img"
          aria-label="Today's rank against the proposed rank"
        >
          {xTicks.map((tick) => (
            <g key={`x${tick}`}>
              <line x1={x(tick)} x2={x(tick)} y1={topPad} y2={height - bottom} stroke={SCATTER.grid} />
              <text x={x(tick)} y={height - bottom + 16} textAnchor="middle" fontSize={12} fill={SCATTER.label}>
                {tick}
              </text>
            </g>
          ))}
          {yTicks.map((tick) => (
            <g key={`y${tick}`}>
              <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke={SCATTER.grid} />
              <text x={left - 8} y={y(tick) + 4} textAnchor="end" fontSize={12} fill={SCATTER.label}>
                {tick}
              </text>
            </g>
          ))}
          <line
            x1={x(1)}
            y1={y(1)}
            x2={x(top)}
            y2={y(Math.min(top, maxRank))}
            stroke={SCATTER.diagonal}
            strokeDasharray="5 5"
          />
          <text x={(left + width - right) / 2} y={height - 6} textAnchor="middle" fontSize={12} fill={SCATTER.label}>
            TODAY'S RANK
          </text>
          <text
            x={14}
            y={(topPad + height - bottom) / 2}
            textAnchor="middle"
            fontSize={12}
            fill={SCATTER.label}
            transform={`rotate(-90 14 ${(topPad + height - bottom) / 2})`}
          >
            PROPOSED RANK
          </text>
          {shown.map((row) => (
            <circle
              key={row.slug}
              cx={x(row.todayRank)}
              cy={y(row.newRank)}
              r={compact ? 3.5 : 4.5}
              fill={row.move >= 3 ? SCATTER.up : row.move <= -3 ? SCATTER.down : SCATTER.flat}
              stroke={SCATTER.ring}
              strokeWidth={1.5}
              className="cursor-pointer"
              onMouseEnter={() => setHovered(row)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => navigate(playerPath(row.slug, setCode))}
            />
          ))}
        </svg>
        {hovered && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+10px)] bg-surface2 border border-border2 px-3 py-2 whitespace-nowrap"
            style={{ left: `${(x(hovered.todayRank) / width) * 100}%`, top: `${(y(hovered.newRank) / height) * 100}%` }}
          >
            <p className="font-display text-[14px] tracking-[0.04em] text-text uppercase">{hovered.displayName}</p>
            <p className="font-num text-[13px] text-subtle">
              <Change from={`#${hovered.todayRank}`} to={`#${hovered.newRank}`} />
            </p>
            {board === "Overall" ? (
              <FormatsPlayed row={hovered} />
            ) : (
              <p className="font-num text-[14px] text-subtle">
                {hovered.record.trophies} trophies in {hovered.record.events} events,{" "}
                {percent(hovered.record.wins, hovered.record.wins + hovered.record.losses)} winrate
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

const MoverList = ({
  title,
  rows,
  setCode,
  compact,
  detailed = false,
  board,
  control,
}: {
  title: string;
  rows: ScoringLabRow[];
  setCode: string;
  compact?: boolean;
  detailed?: boolean;
  board: ScoringLabBoard;
  control: ReactNode;
}) => {
  const showDetail = detailed && !compact;
  const byFormat = board === "Overall";
  const showRecord = !compact && !showDetail && !byFormat;
  const columns = moverColumns(compact ?? false, showDetail, byFormat);
  return (
    <section className="flex flex-col gap-2 min-w-0">
      <TableHeader title={title} control={control} />
      {rows.length === 0 ? (
        <p className="text-[13px] text-subtle">NOBODY</p>
      ) : (
        <div className="flex flex-col">
          <div className={`grid ${columns} gap-x-4 px-2 pb-2 font-display text-[13px] tracking-[0.12em] text-subtle`}>
            <span className="text-center">TODAY</span>
            <span className="text-center">NEW</span>
            <span>MOVE</span>
            <span>PLAYER</span>
            {showDetail && <span className="text-right">POINTS</span>}
            {showDetail && <RecordHeaders />}
            {showRecord && <RecordHeaders withTrophyRate={false} />}
            {!compact && byFormat && <span>TROPHIES / EVENTS</span>}
          </div>
          <div className="flex flex-col gap-[1px]">
            {rows.map((row) => (
              <Link
                key={row.slug}
                to={playerPath(row.slug, setCode)}
                className={`group/row grid ${columns} items-center gap-x-4 py-2 px-2 bg-surface hover:bg-surface2 transition-colors`}
              >
                <span className="font-num text-[13px] text-subtle text-center">{row.todayRank}</span>
                <span className="font-num text-[13px] text-text text-center">{row.newRank}</span>
                <RankMovement movement={row.move} />
                <span className="flex items-center gap-2 min-w-0">
                  <AAvatar displayName={row.displayName} avatarUrl={row.avatarUrl} size={26} />
                  <span className="flex flex-col min-w-0">
                    <span className="font-display text-[15px] leading-none tracking-[0.04em] uppercase truncate group-hover/row:text-green">
                      {row.displayName}
                    </span>
                    {compact && byFormat && <FormatsPlayed row={row} />}
                  </span>
                </span>
                {showDetail && (
                  <span className="font-num text-[14px] text-text text-right">
                    <Change from={row.todayPoints.toFixed(1)} to={row.newPoints.toFixed(1)} />
                  </span>
                )}
                {showDetail && <RecordCells record={row.record} />}
                {showRecord && <RecordCells record={row.record} withTrophyRate={false} />}
                {!compact && byFormat && <FormatsPlayed row={row} />}
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

const TodayBoard = ({
  rows,
  setCode,
  compact,
  board,
  control,
}: {
  rows: ScoringLabRow[];
  setCode: string;
  compact: boolean;
  board: ScoringLabBoard;
  control: ReactNode;
}) => {
  const byFormat = board === "Overall";
  const columns = compact
    ? "grid-cols-[40px_minmax(0,1fr)_64px]"
    : byFormat
      ? "grid-cols-[56px_minmax(0,1fr)_96px_72px_64px_92px_80px_minmax(0,1.4fr)]"
      : "grid-cols-[56px_minmax(0,1fr)_96px_72px_64px_92px_80px]";
  return (
    <section className="flex flex-col gap-2">
      <TableHeader title={`TODAY'S BOARD - ${boardLabel(board)}`} control={control} />
      <div className={`grid ${columns} gap-x-4 px-2 pb-2 font-display text-[13px] tracking-[0.12em] text-subtle`}>
        <span className="text-center">RANK</span>
        <span>PLAYER</span>
        <span className="text-right">POINTS</span>
        {!compact && <RecordHeaders />}
        {!compact && byFormat && <span>TROPHIES / EVENTS</span>}
      </div>
      <div className="flex flex-col gap-[1px]">
        {rows.map((row) => (
          <Link
            key={row.slug}
            to={playerPath(row.slug, setCode)}
            className={`group/row grid ${columns} items-center gap-x-4 py-2 px-2 bg-surface hover:bg-surface2 transition-colors`}
          >
            <span className="font-num text-[13px] text-subtle text-center">{row.todayRank}</span>
            <span className="flex items-center gap-2 min-w-0">
              <AAvatar displayName={row.displayName} avatarUrl={row.avatarUrl} size={26} />
              <span className="flex flex-col min-w-0">
                <span className="font-display text-[15px] leading-none tracking-[0.04em] uppercase truncate group-hover/row:text-green">
                  {row.displayName}
                </span>
                {compact && byFormat && <FormatsPlayed row={row} />}
              </span>
            </span>
            <span className="font-num text-[14px] text-text text-right">{row.todayPoints.toFixed(2)}</span>
            {!compact && <RecordCells record={row.record} />}
            {!compact && byFormat && <FormatsPlayed row={row} />}
          </Link>
        ))}
      </div>
    </section>
  );
};

const moverColumns = (compact: boolean, showDetail: boolean, byFormat: boolean) => {
  if (compact) {
    return "grid-cols-[40px_40px_44px_1fr]";
  }
  if (showDetail) {
    return byFormat
      ? "grid-cols-[48px_48px_52px_minmax(0,1fr)_150px_72px_64px_92px_80px_minmax(0,1.2fr)]"
      : "grid-cols-[48px_48px_52px_minmax(0,1fr)_150px_72px_64px_92px_80px]";
  }
  return byFormat
    ? "grid-cols-[48px_48px_52px_minmax(0,1fr)_minmax(0,1.2fr)]"
    : "grid-cols-[48px_48px_52px_minmax(0,1fr)_72px_64px_80px]";
};

const RecordHeaders = ({ withTrophyRate = true }: { withTrophyRate?: boolean }) => (
  <>
    <span className="text-right">TROPHIES</span>
    <span className="text-right">EVENTS</span>
    {withTrophyRate && <span className="text-right">TROPHY RATE</span>}
    <span className="text-right">WINRATE</span>
  </>
);

const RecordCells = ({ record, withTrophyRate = true }: { record: ScoringLabRecord; withTrophyRate?: boolean }) => (
  <>
    <span className="font-num text-[14px] text-text text-right">{record.trophies}</span>
    <span className="font-num text-[14px] text-subtle text-right">{record.events}</span>
    {withTrophyRate && (
      <span className="font-num text-[14px] text-text text-right">{percent(record.trophies, record.events)}</span>
    )}
    <span className="font-num text-[14px] text-text text-right">
      {percent(record.wins, record.wins + record.losses)}
    </span>
  </>
);

const TableHeader = ({ title, control }: { title: string; control: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-[38px]">
    <SectionLabel size={17} letterSpacing="0.18em" className="text-text">
      {title}
    </SectionLabel>
    {control}
  </div>
);

const Change = ({ from, to }: { from: string; to: string }) => (
  <span className="inline-flex items-center justify-center gap-1.5">
    {from}
    <ArrowRight size={14} className="text-subtle" aria-label="to" />
    {to}
  </span>
);

const FormatsPlayed = ({ row }: { row: ScoringLabRow }) => (
  <span className="flex flex-wrap gap-x-4 gap-y-0.5 font-num text-[14px] text-subtle">
    {row.formats.map((format) => (
      <span key={format.label} className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="h-2.5 w-2.5 shrink-0" style={{ background: FMT_COLORS[format.label] ?? FMT_DEFAULT_COLOR }} />
        {shortFormatLabel(format.label)} {format.trophies}/{format.events}
      </span>
    ))}
  </span>
);

const Notice = ({ children }: { children: string }) => (
  <p className="font-display text-[13px] tracking-[0.16em] text-subtle py-6">{children}</p>
);

const SCATTER = {
  up: "#2ee85c",
  down: "#ff5e5e",
  flat: "#7a8395",
  grid: "#2a3142",
  diagonal: "#3b4458",
  label: "#b8c0d0",
  ring: "#14181f",
};

const useChipsThatFit = () => {
  const chipWidth = 108;
  const reservedWidth = 240;
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return Math.max(2, Math.floor((width - reservedWidth) / chipWidth));
};

const labSets = (sets: SetSummary[]): SetSummary[] => {
  const today = new Date().toISOString().slice(0, 10);
  return sets.filter(
    (s) =>
      !isCubeCode(s.code) &&
      !isMtgoFlashbackCode(s.code) &&
      !s.custom &&
      !podBoardWindowFor(s.code) &&
      (s.isActive || (!!s.startDate && s.startDate <= today)),
  );
};

const proposalFrom = (value: string | null): ScoringLabProposal =>
  value && value in PROPOSAL_COPY ? (value as ScoringLabProposal) : "today";

const variantFrom = (value: string | null): TrophiesWinrateVariant =>
  value && value in VARIANT_COPY ? (value as TrophiesWinrateVariant) : "game";

const boardOptions = (boards: readonly ScoringLabBoard[]): FilterOption[] =>
  FORMAT_OPTIONS.filter((option) =>
    boards.includes(option.value === "ALL" ? "Overall" : (option.value as ScoringLabBoard)),
  );

const climbers = (rows: ScoringLabRow[]) =>
  rows
    .filter((r) => r.todayRank <= 100 && r.move > 0)
    .sort((a, b) => b.move - a.move || a.todayRank - b.todayRank)
    .slice(0, 12);

const drops = (rows: ScoringLabRow[]) =>
  rows
    .filter((r) => r.todayRank <= 100 && r.move < 0)
    .sort((a, b) => a.move - b.move || a.todayRank - b.todayRank)
    .slice(0, 12);

const rankTicks = (max: number): number[] => {
  const step = max > 150 ? 50 : max > 60 ? 20 : 10;
  const ticks = [1];
  for (let tick = step; tick <= max; tick += step) {
    ticks.push(tick);
  }
  return ticks;
};

const percent = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "-");

const boardLabel = (board: ScoringLabBoard) =>
  FORMAT_OPTIONS.find((option) => option.value === (board === "Overall" ? "ALL" : board))?.label ?? board.toUpperCase();

const shortFormatLabel = (label: string) => label.replace("LCQ Draft ", "LCQ ");

const places = (value: number) => `${Math.round(value * 10) / 10} places`;

const signed = (value: number) => `${value > 0 ? "+" : ""}${value}%`;
