import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, Share2, X } from "lucide-react";
import { cardArtSources, type CardImages } from "../../data/cardImages";
import { SKIP_TIER, tierColor, type PollSet, type Tier } from "../../data/setPoll";
import { setBrand, setLogoPath } from "../../data/setBrands";
import { SET_POLL_YEAR } from "../../data/setPollMeta";
import { canCopyImages, renderShareImage } from "../../lib/share-image";
import { useEscapeKey } from "../../lib/use-escape-key";
import { cn } from "../../lib/utils";
import { useAuth } from "../../auth/useAuth";
import type { AuthUser } from "../../auth/AuthContext";
import { AAvatar, ALogo } from "../Brand";
import { DisplayUrl } from "../wrapped/shareCanvas";
import { TILE_ASPECT, fitTileHeight } from "./tileFit";

interface ShareRow<S extends ShareSet> {
  tier: Tier;
  sets: S[];
}

export interface ShareSet {
  code: string;
}

export interface ShareCardSpec<S extends ShareSet> {
  owner: Voter | null;
  title: ReactNode;
  anonymousTitle?: ReactNode;
  url: string;
  fileName: string;
  tileAspect: number;
  skipCaption: ReactNode;
  oneLinePerTier: boolean;
  ready: boolean;
  renderTile: (set: S, height: number) => ReactNode;
}

export interface TierListImage {
  stage: ReactNode;
  blob: Blob | null;
  failed: boolean;
  fileName: string;
  aspect: number;
}

export function useTierListImage<S extends ShareSet>(
  rows: ShareRow<S>[],
  spec: ShareCardSpec<S>,
  enabled: boolean,
): TierListImage {
  const key = JSON.stringify({
    owner: spec.owner,
    file: spec.fileName,
    rows: rows.map((row) => row.sets.map((set) => set.code)),
  });
  const { width, height } = cardLayout(rows, spec);
  return useShareImage({
    key,
    card: <ShareCard rows={rows} spec={spec} />,
    fileName: spec.fileName,
    aspect: width / height,
    ready: spec.ready,
    enabled,
  });
}

export function useShareImage({
  key,
  card,
  fileName,
  aspect,
  ready,
  enabled,
}: {
  key: string;
  card: ReactNode;
  fileName: string;
  aspect: number;
  ready: boolean;
  enabled: boolean;
}): TierListImage {
  const stageRef = useRef<HTMLDivElement>(null);
  const [built, setBuilt] = useState<{ key: string; blob: Blob | null } | null>(null);

  useEffect(() => {
    const node = stageRef.current;
    if (!enabled || !ready || !node || builtImages.has(key)) {
      return;
    }
    let cancelled = false;
    const finish = (blob: Blob | null) => {
      if (blob) {
        builtImages.set(key, blob);
      }
      if (!cancelled) {
        setBuilt({ key, blob });
      }
    };
    const timer = window.setTimeout(() => {
      buildCardImage(node).then(finish, () => finish(null));
    }, QUIET_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, ready, key]);

  const blob = builtImages.get(key) ?? null;
  const stage = useMemo(
    () =>
      enabled
        ? createPortal(
            <div aria-hidden className="pointer-events-none fixed left-[-100000px] top-0">
              <div ref={stageRef}>{card}</div>
            </div>,
            document.body,
          )
        : null,
    [enabled, key, ready],
  );
  return { stage, blob, failed: !blob && built?.key === key, fileName, aspect };
}

export function usePollShareSpec(images: CardImages): ShareCardSpec<PollSet> {
  const { user } = useAuth();
  return {
    owner: user ? { username: user.username, avatarUrl: user.avatarUrl } : null,
    title: (
      <>
        SETS OF <span className="text-green">{SET_POLL_YEAR}</span>
      </>
    ),
    anonymousTitle: (
      <>
        MY SETS OF <span className="text-green">{SET_POLL_YEAR}</span>
      </>
    ),
    url: "LimitedLevelUps.com/Set-Of-The-Year",
    fileName: `sets-of-${SET_POLL_YEAR}.png`,
    tileAspect: TILE_ASPECT,
    skipCaption: SKIP_TIER.label,
    oneLinePerTier: false,
    ready: images.ready,
    renderTile: (set, height) => <PollShareTile key={set.code} set={set} images={images} height={height} />,
  };
}

const builtImages = new Map<string, Blob>();
const QUIET_MS = 600;

export function ShareButton({
  onClick,
  iconOnly = false,
  className,
}: {
  onClick: () => void;
  iconOnly?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={iconOnly ? "Share" : undefined}
      onClick={onClick}
      className={cn(
        "flex items-center justify-center rounded border border-green bg-green font-display text-bg transition-[filter] hover:brightness-110",
        iconOnly
          ? "h-9 w-9 shadow-[0_0_16px_rgba(46,232,92,0.35)]"
          : "h-11 gap-2 px-7 text-[19px] tracking-[0.14em] shadow-[0_0_24px_rgba(46,232,92,0.35)]",
        className,
      )}
    >
      <Share2 size={iconOnly ? 17 : 18} />
      {iconOnly ? null : "SHARE"}
    </button>
  );
}

export function ShareTierListModal({
  image,
  onClose,
  options,
  title = "SHARE YOUR TIER LIST",
}: {
  image: TierListImage;
  onClose: () => void;
  options?: ReactNode;
  title?: string;
}) {
  const { blob, failed, fileName, aspect } = image;
  const [frameAspect] = useState(aspect);
  const [copied, setCopied] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const file = useMemo(() => (blob ? new File([blob], fileName, { type: "image/png" }) : null), [blob, fileName]);
  const canShare = useMemo(() => canShareFiles(), []);
  const canCopy = canCopyImages();

  useEffect(() => {
    if (!blob) {
      setImageUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  useEscapeKey(onClose);

  const copy = async () => {
    if (!blob) {
      return;
    }
    const written = await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).then(
      () => true,
      () => false,
    );
    setCopied(written);
  };
  const share = () => file && navigator.share({ files: [file] }).catch(() => undefined);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-2" onClick={onClose}>
      <div
        className="flex max-h-full w-full flex-col gap-2 rounded-md border border-border2 bg-surface p-2 lg:gap-3 lg:p-3"
        style={{ maxWidth: Math.round(MODAL_PREVIEW_HEIGHT * frameAspect) + MODAL_CHROME_X }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative flex items-center justify-center">
          <h2 className="font-display text-[15px] tracking-[0.18em] text-text">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="absolute right-0 text-subtle hover:text-text"
          >
            <X size={18} />
          </button>
        </div>
        <div
          className="relative mx-auto w-full overflow-hidden rounded bg-bg"
          style={{ aspectRatio: aspect, maxWidth: `calc((100dvh - 120px) * ${aspect})` }}
        >
          {imageUrl ? (
            <img src={imageUrl} alt="Preview" className="absolute inset-0 h-full w-full" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center font-display text-[14px] tracking-[0.2em] text-subtle">
              {failed ? "THE IMAGE DID NOT BUILD" : "BUILDING YOUR IMAGE"}
            </span>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 max-lg:[&>*]:flex-1">
          {options ? <div className="mr-auto flex items-center max-lg:hidden">{options}</div> : null}
          {canShare ? <ModalAction disabled={!file} onClick={share} icon={<Share2 size={15} />} label="SHARE" /> : null}
          {imageUrl ? (
            <a
              href={imageUrl}
              download={fileName}
              className={cn(ACTION, "border-border2 text-text hover:border-white/40")}
            >
              <Download size={15} />
              DOWNLOAD
            </a>
          ) : (
            <ModalAction disabled onClick={() => undefined} icon={<Download size={15} />} label="DOWNLOAD" />
          )}
          {canCopy ? (
            <button
              type="button"
              disabled={!blob}
              onClick={copy}
              className={cn(ACTION, "border-green bg-green text-bg disabled:opacity-50")}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "COPIED" : "COPY"}
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const ACTION =
  "flex h-9 items-center justify-center gap-2 rounded border px-4 font-display text-[14px] tracking-[0.14em] no-underline";

function ModalAction({
  disabled,
  onClick,
  icon,
  label,
}: {
  disabled: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(ACTION, "border-border2 text-text hover:border-white/40 disabled:opacity-40")}
    >
      {icon}
      {label}
    </button>
  );
}

type Voter = Pick<AuthUser, "username" | "avatarUrl">;

function ShareCard<S extends ShareSet>({ rows, spec }: { rows: ShareRow<S>[]; spec: ShareCardSpec<S> }) {
  const { width, tileHeight, linesPerRow } = cardLayout(rows, spec);
  const urlBelowBoard = skippedCount(rows) > 2;
  return (
    <div
      className="relative flex flex-col bg-bg text-text"
      style={{ width, height: CARD.height, padding: CARD.padding, gap: CARD.sectionGap }}
    >
      {spec.owner ? (
        <VoterHeader voter={spec.owner} title={spec.title} />
      ) : (
        <AnonymousHeader title={spec.anonymousTitle ?? spec.title} />
      )}
      <div className="relative flex flex-col" style={{ height: CARD.boardHeight, gap: CARD.rowGap }}>
        {rows.map(({ tier, sets }, rowIndex) => (
          <div key={tier.label} className="flex min-h-0 flex-[1_1_auto] bg-surface">
            <span
              className={cn(
                "flex shrink-0 items-center justify-center font-display",
                tier === SKIP_TIER
                  ? "border border-border2 text-center text-[17px] leading-[1.1] tracking-[0.06em] text-muted"
                  : "text-[32px] text-bg",
              )}
              style={{ width: CARD.letterWidth, ...(tier === SKIP_TIER ? {} : { backgroundColor: tierColor(tier) }) }}
            >
              {tier === SKIP_TIER ? spec.skipCaption : tier.label}
            </span>
            {linesPerRow ? (
              <div
                className="flex flex-1 flex-col justify-center"
                style={{ padding: CARD.boxPadding, gap: CARD.tileGap }}
              >
                {splitIntoLines(sets, linesPerRow[rowIndex]).map((line, lineIndex) => (
                  <div key={lineIndex} className="flex" style={{ gap: CARD.tileGap, height: tileHeight }}>
                    {line.map((set) => spec.renderTile(set, tileHeight))}
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="flex flex-1 flex-wrap content-center"
                style={{ padding: CARD.boxPadding, gap: CARD.tileGap, minHeight: tileHeight + CARD.boxPadding * 2 }}
              >
                {sets.map((set) => spec.renderTile(set, tileHeight))}
              </div>
            )}
          </div>
        ))}
        {urlBelowBoard ? null : <ShareUrl text={spec.url} className="bottom-2.5 right-3" />}
      </div>
      {urlBelowBoard ? <ShareUrl text={spec.url} className="bottom-0 right-[30px]" /> : null}
    </div>
  );
}

function cardLayout<S extends ShareSet>(rows: ShareRow<S>[], spec: ShareCardSpec<S>) {
  const counts = rows.map((row) => row.sets.length);
  if (!spec.oneLinePerTier) {
    const tileHeight = fitTileHeight({
      boardHeight: CARD.boardHeight,
      rowGap: CARD.rowGap,
      boxWidth: CARD.boxWidth,
      boxChrome: CARD.boxPadding * 2,
      tileGap: CARD.tileGap,
      counts,
      aspect: spec.tileAspect,
    });
    return { width: CARD.width, height: CARD.height, tileHeight, linesPerRow: null };
  }
  const linesPerRow = counts.map(() => 1);
  let tileHeight = lineTileHeight(linesPerRow);
  for (;;) {
    const fullest = fullestRow(counts, linesPerRow);
    const fits = tilesOnLine(counts[fullest], linesPerRow[fullest]) <= tilesPerLine(tileHeight, spec.tileAspect);
    if (fits || linesPerRow[fullest] === MAX_LINES_PER_TIER) {
      break;
    }
    linesPerRow[fullest] += 1;
    tileHeight = lineTileHeight(linesPerRow);
  }
  let widest = 0;
  counts.forEach((count, index) => {
    widest = Math.max(widest, tilesOnLine(count, linesPerRow[index]));
  });
  const tilesWidth = widest * tileHeight * spec.tileAspect + Math.max(0, widest - 1) * CARD.tileGap;
  const width = Math.max(CARD.width, Math.ceil(CARD.width - CARD.boxWidth + tilesWidth) + ROUNDING_SLACK_PX);
  return { width, height: CARD.height, tileHeight, linesPerRow };
}

const lineTileHeight = (linesPerRow: number[]) => {
  let lines = 0;
  for (const rowLines of linesPerRow) {
    lines += rowLines;
  }
  const rowChrome = CARD.rowGap * (linesPerRow.length - 1) + CARD.boxPadding * 2 * linesPerRow.length;
  const lineGaps = CARD.tileGap * (lines - linesPerRow.length);
  return Math.floor((CARD.boardHeight - rowChrome - lineGaps) / lines);
};

const tilesPerLine = (tileHeight: number, aspect: number) =>
  Math.floor((CARD.boxWidth + CARD.tileGap) / (tileHeight * aspect + CARD.tileGap));

const tilesOnLine = (count: number, lines: number) => Math.ceil(count / lines);

const fullestRow = (counts: number[], linesPerRow: number[]): number => {
  let fullest = 0;
  counts.forEach((count, index) => {
    if (tilesOnLine(count, linesPerRow[index]) > tilesOnLine(counts[fullest], linesPerRow[fullest])) {
      fullest = index;
    }
  });
  return fullest;
};

const splitIntoLines = <S,>(sets: S[], lines: number): S[][] => {
  const perLine = Math.ceil(sets.length / lines);
  const split: S[][] = [];
  for (let start = 0; start < sets.length; start += perLine) {
    split.push(sets.slice(start, start + perLine));
  }
  return split;
};

export function ShareUrl({ text, className }: { text: string; className: string }) {
  return (
    <span className={cn("absolute flex items-center gap-1.5 opacity-80", className)}>
      <ALogo size={16} />
      <DisplayUrl text={text} capitalSize={14} />
    </span>
  );
}

function skippedCount<S extends ShareSet>(rows: ShareRow<S>[]): number {
  for (const row of rows) {
    if (row.tier === SKIP_TIER) {
      return row.sets.length;
    }
  }
  return 0;
}

const MAX_LINES_PER_TIER = 4;
const MODAL_PREVIEW_HEIGHT = 560;
const ROUNDING_SLACK_PX = 2;
const MODAL_CHROME_X = 24;
const CARD_WIDTH = 540;
const CARD_HEIGHT = 675;
const CARD_PADDING = 18;
const CARD = {
  width: CARD_WIDTH,
  height: CARD_HEIGHT,
  padding: CARD_PADDING,
  sectionGap: 14,
  headerHeight: 46,
  letterWidth: 52,
  boxPadding: 4,
  rowGap: 5,
  tileGap: 4,
  boardHeight: CARD_HEIGHT - CARD_PADDING * 2 - 46 - 14,
  boxWidth: CARD_WIDTH - CARD_PADDING * 2 - 52 - 4 * 2,
};

function VoterHeader({ voter, title }: { voter: Voter; title: ReactNode }) {
  return (
    <div className="flex items-center gap-3" style={{ height: CARD.headerHeight }}>
      <span className="flex shrink-0 justify-center" style={{ width: CARD.letterWidth }}>
        <AAvatar displayName={voter.username} avatarUrl={voter.avatarUrl} size={CARD.headerHeight} />
      </span>
      <span
        className="min-w-0 flex-1 truncate font-display uppercase leading-none tracking-[0.02em] pt-[3px]"
        style={{ fontSize: voterNameSize(voter.username) }}
      >
        {voter.username}
      </span>
      <span className="shrink-0 font-display text-[30px] leading-none tracking-[0.06em] pt-[3px]">{title}</span>
    </div>
  );
}

function AnonymousHeader({ title }: { title: ReactNode }) {
  return (
    <div className="flex items-center justify-center" style={{ height: CARD.headerHeight }}>
      <span className="font-display text-[34px] leading-none tracking-[0.06em]">{title}</span>
    </div>
  );
}

const VOTER_NAME_WIDTH = 270;
const VOTER_NAME_MAX_SIZE = 34;
const VOTER_NAME_MIN_SIZE = 22;
const BEBAS_CHAR_WIDTH = 0.42;

const voterNameSize = (name: string) => {
  const fit = Math.floor(VOTER_NAME_WIDTH / (name.length * BEBAS_CHAR_WIDTH));
  return Math.max(VOTER_NAME_MIN_SIZE, Math.min(VOTER_NAME_MAX_SIZE, fit));
};

function PollShareTile({ set, images, height }: { set: PollSet; images: CardImages; height: number }) {
  const art = cardArtSources(setBrand(set.code)?.artCard, set.code, images)[0];
  return (
    <span
      className="relative shrink-0 overflow-hidden border border-black/40 bg-surface2"
      style={{ height, width: height * TILE_ASPECT }}
    >
      {art ? <img src={art} alt="" className="absolute inset-0 h-full w-full object-cover" /> : null}
      <span className="absolute inset-0 bg-black/30" />
      <img
        src={setLogoPath(set.code)}
        alt={set.name}
        className="absolute inset-[6%] h-[88%] w-[88%] object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]"
      />
    </span>
  );
}

const buildCardImage = async (node: HTMLElement) => {
  await Promise.all([...node.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)));
  return renderShareImage(node, {
    pixelRatio: IMAGE_SCALE,
    backgroundColor: getComputedStyle(document.body).backgroundColor,
    rendered: (_node, _canvas, pass) => pass >= 2,
  });
};

const IMAGE_SCALE = 2;

const canShareFiles = () => {
  if (typeof navigator.canShare !== "function") {
    return false;
  }
  try {
    return navigator.canShare({ files: [new File([], "tier-list.png", { type: "image/png" })] });
  } catch {
    return false;
  }
};
