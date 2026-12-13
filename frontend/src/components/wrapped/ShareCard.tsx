import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Link } from "react-router-dom";
import { Copy, ImageDown, Link2, ListOrdered, RotateCcw, UserRound } from "lucide-react";
import { PLAYER_BASE } from "../../data/utils";
import { SET_POLL_PATH, SET_POLL_YEAR } from "../../data/setPollMeta";
import { ImageBuildCancelled, asLosslessWebp, canCopyImages, deferredBlob } from "../../lib/share-image";
import { postWrappedToDiscord, type DiscordPostResult } from "../../data/wrappedShare";
import { DiscordIcon } from "../BrandIcons";
import { openDiscordInApp } from "../../lib/discord-link";
import { buildNodeImage, copyImageBlob, imageFileName, saveImageBlob } from "./shareImage";
import type { WrappedContext } from "./context";
import { STOP_TAP, afterEntrances, delay, useWideFrame } from "./parts";
import { WRAPPED_VARS } from "./look";
import { CARD_H, CARD_W } from "./shareCanvas";
import { GridCard } from "./shareGridCard";

export function ShareSlide({ context, restart }: { context: WrappedContext; restart: () => void }) {
  const pollRow = context.year === SET_POLL_YEAR ? ACTION_ROW_PX : 0;
  const scale = useCardScale((context.ownWrapped ? ACTION_ROW_PX : 0) + pollRow);
  const image = useCardImageContext();
  const rootRef = useRef<HTMLDivElement>(null);
  const { buildNow } = image;
  useEffect(() => (rootRef.current ? afterEntrances(rootRef.current, buildNow) : undefined), [buildNow]);
  return (
    <div
      ref={rootRef}
      className="flex-1 flex flex-col items-center justify-evenly gap-4 lg:flex-row lg:justify-center lg:gap-12"
    >
      <div className="w-pop relative shrink-0" style={{ width: CARD_W * scale, height: CARD_H * scale, ...delay(100) }}>
        <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${scale})` }}>
          <GridCard context={context} />
        </div>
      </div>
      <div className="w-full max-w-[340px] lg:max-w-[300px]">
        <ShareActions context={context} restart={restart} image={image} />
      </div>
    </div>
  );
}

export function ShareImageProvider({
  context,
  shareImage,
  children,
}: {
  context: WrappedContext;
  shareImage: ShareImage;
  children: ReactNode;
}) {
  const hiddenCard = useMemo(() => <GridCard context={context} />, [context]);
  return (
    <CardImageContext.Provider value={shareImage}>
      {children}
      <div
        aria-hidden
        className="fixed left-0 top-0 -z-10 opacity-0 pointer-events-none text-text"
        style={WRAPPED_VARS}
      >
        <div ref={shareImage.cardRef}>{hiddenCard}</div>
      </div>
    </CardImageContext.Provider>
  );
}

const CardImageContext = createContext<ShareImage | null>(null);

const useCardImageContext = (): ShareImage => {
  const image = useContext(CardImageContext);
  if (!image) {
    throw new Error("ShareSlide needs a ShareImageProvider");
  }
  return image;
};

interface CardImage {
  ready: Blob | null;
  pending: Promise<Blob>;
}

export interface ShareImage extends CardImage {
  cardRef: RefObject<HTMLDivElement>;
  buildUnlessCancelled: (cancelled: () => boolean) => void;
  buildNow: () => void;
}

export function useShareImage(): ShareImage {
  const cardRef = useRef<HTMLDivElement>(null);
  const [image] = useState(() => deferredBlob());
  const [ready, setReady] = useState<Blob | null>(null);
  const state = useRef({ building: false, built: false, mustFinish: false });
  useEffect(() => {
    image.promise.then(setReady, () => undefined);
  }, [image]);
  const buildUnlessCancelled = useCallback(
    (cancelled: () => boolean) => {
      const node = cardRef.current;
      const run = state.current;
      if (!node || run.building || run.built) {
        return;
      }
      run.building = true;
      buildNodeImage(node, () => !run.mustFinish && cancelled()).then(
        (blob) => {
          run.building = false;
          run.built = true;
          if (blob) {
            image.resolve(blob);
          } else {
            image.reject(new Error("The share image did not build"));
          }
        },
        (error) => {
          run.building = false;
          if (!(error instanceof ImageBuildCancelled)) {
            run.built = true;
            image.reject(error);
          }
        },
      );
    },
    [image],
  );
  const buildNow = useCallback(() => {
    state.current.mustFinish = true;
    buildUnlessCancelled(() => false);
  }, [buildUnlessCancelled]);
  return { cardRef, ready, pending: image.promise, buildUnlessCancelled, buildNow };
}

const ACTION_ROW_PX = 60;

function useCardScale(reservedPx: number): number {
  const wide = useWideFrame();
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const resize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const maxW = wide ? 620 : Math.min(380, viewport.w * 0.88);
  const maxH = wide ? viewport.h * 0.62 : viewport.h * 0.55 - reservedPx;
  return Math.min(maxW / CARD_W, maxH / CARD_H);
}

const WRAPPED_URL = "https://limitedlevelups.com/wrapped";

export async function shareWrappedLink(context: WrappedContext): Promise<"shared" | "copied" | "failed"> {
  if (navigator.share) {
    await navigator.share({ title: `LLU ${context.year} Wrapped`, url: WRAPPED_URL }).catch(() => undefined);
    return "shared";
  }
  return (await copyText(WRAPPED_URL)) ? "copied" : "failed";
}

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  }
};

export function ShareActions({
  context,
  restart,
  image,
}: {
  context: WrappedContext;
  restart: () => void;
  image: ShareImage;
}) {
  const { identity, year } = context;
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageCopy, setImageCopy] = useState<keyof typeof IMAGE_COPY_LABELS>("idle");
  const [discordPost, setDiscordPost] = useState<DiscordPostState>("idle");
  const [postUrl, setPostUrl] = useState<string | null>(null);
  const fileName = imageFileName(identity.slug, year, "wrapped");
  const saveImage = async () => {
    setSaving(true);
    image.buildNow();
    try {
      await saveImageBlob(await image.pending, fileName);
    } catch {
      return;
    } finally {
      setSaving(false);
    }
  };
  const copyImage = async () => {
    image.buildNow();
    if (!canCopyImages()) {
      await saveImageBlob(await image.pending, fileName);
      setImageCopy("saved");
      return;
    }
    setImageCopy("copying");
    setImageCopy((await copyImageBlob(image.ready ?? image.pending)) ? "copied" : "blocked");
  };
  const postToDiscord = async () => {
    setDiscordPost("posting");
    image.buildNow();
    try {
      const outcome = await postWrappedToDiscord(year, await asLosslessWebp(await image.pending));
      setPostUrl(outcome.postUrl);
      setDiscordPost(outcome.result);
    } catch {
      setDiscordPost("failed");
    }
  };
  const share = async () => {
    if ((await shareWrappedLink(context)) === "copied") {
      setCopied(true);
    }
  };
  return (
    <div className="w-rise flex flex-col gap-3" style={delay(600)}>
      <button
        type="button"
        onClick={copyImage}
        disabled={imageCopy === "copying"}
        {...STOP_TAP}
        className="group relative h-12 text-green font-mono font-bold tracking-[0.12em] text-[14px] disabled:opacity-60"
      >
        <ChamferFrame line={COPY_GREEN} thickness={2}>
          <Copy size={18} strokeWidth={2.25} />
          {IMAGE_COPY_LABELS[imageCopy]}
        </ChamferFrame>
      </button>
      {context.ownWrapped && postUrl && <DiscordPostLink postUrl={postUrl} />}
      {context.ownWrapped && !postUrl && (
        <button
          type="button"
          onClick={postToDiscord}
          disabled={discordPost === "posting" || discordPost === "posted"}
          {...STOP_TAP}
          className="group relative h-12 text-white font-mono font-bold tracking-[0.12em] text-[14px] disabled:opacity-60"
        >
          <ChamferFrame line={DISCORD_BLURPLE} thickness={2}>
            <DiscordIcon size={18} />
            {DISCORD_POST_LABELS[discordPost]}
          </ChamferFrame>
        </button>
      )}
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={saveImage} disabled={saving} {...STOP_TAP} className={ACTION_CLASS}>
          <ChamferFrame line={ACTION_LINE} thickness={1.5}>
            <ImageDown size={18} strokeWidth={2.25} color="#9cc8ec" />
            {saving ? "Saving" : "Save image"}
          </ChamferFrame>
        </button>
        <button type="button" onClick={share} {...STOP_TAP} className={ACTION_CLASS}>
          <ChamferFrame line={ACTION_LINE} thickness={1.5}>
            <Link2 size={18} strokeWidth={2.25} color={COPY_GREEN} />
            {copied ? "Link copied" : "Share link"}
          </ChamferFrame>
        </button>
        <button type="button" onClick={restart} {...STOP_TAP} className={ACTION_CLASS}>
          <ChamferFrame line={ACTION_LINE} thickness={1.5}>
            <RotateCcw size={18} strokeWidth={2.25} color="#d9b45f" />
            Replay
          </ChamferFrame>
        </button>
        <Link to={`${PLAYER_BASE}/${identity.slug}`} {...STOP_TAP} className={`${ACTION_CLASS} block no-underline`}>
          <ChamferFrame line={ACTION_LINE} thickness={1.5}>
            <UserRound size={18} strokeWidth={2.25} color="#ad86d6" />
            Profile
          </ChamferFrame>
        </Link>
      </div>
      {year === SET_POLL_YEAR ? (
        <Link to={SET_POLL_PATH} {...STOP_TAP} className={`${ACTION_CLASS} block no-underline`}>
          <ChamferFrame line={COPY_GREEN} thickness={1.5}>
            <ListOrdered size={18} strokeWidth={2.25} color={COPY_GREEN} />
            Rank the sets of {SET_POLL_YEAR}
          </ChamferFrame>
        </Link>
      ) : null}
    </div>
  );
}

function DiscordPostLink({ postUrl }: { postUrl: string }) {
  return (
    <a
      href={postUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => openDiscordInApp(e, postUrl)}
      {...STOP_TAP}
      className="group relative block h-12 no-underline text-white font-mono font-bold tracking-[0.12em] text-[14px]"
    >
      <ChamferFrame line={DISCORD_BLURPLE} thickness={2}>
        <DiscordIcon size={18} />
        VIEW ON LLU DISCORD
      </ChamferFrame>
    </a>
  );
}

const COPY_GREEN = "#2ee85c";
const DISCORD_BLURPLE = "#5865f2";
const ACTION_LINE = "rgba(230,236,245,0.3)";
const ACTION_CLASS =
  "group relative h-12 text-white font-mono font-bold tracking-[0.1em] text-[13px] uppercase disabled:opacity-60";
const CHAMFER_CUT = 9;

export function ChamferFrame({ line, thickness, children }: { line: string; thickness: number; children: ReactNode }) {
  const innerCut = CHAMFER_CUT - thickness * (2 - Math.SQRT2);
  return (
    <>
      <span className="absolute inset-0" style={{ background: line, clipPath: chamferPath(CHAMFER_CUT) }} />
      <span
        className="absolute bg-[#0b0e14] group-hover:bg-[#141a24] transition-colors"
        style={{ inset: thickness, clipPath: chamferPath(innerCut) }}
      />
      <span className="relative h-full flex items-center justify-center gap-2">{children}</span>
    </>
  );
}

function chamferPath(cut: number): string {
  return `polygon(${cut}px 0, 100% 0, 100% calc(100% - ${cut}px), calc(100% - ${cut}px) 100%, 0 100%, 0 ${cut}px)`;
}

type DiscordPostState = "idle" | "posting" | DiscordPostResult;

const DISCORD_POST_LABELS: Record<DiscordPostState, string> = {
  idle: "POST TO LLU DISCORD",
  posting: "POSTING",
  posted: "POSTED TO DISCORD",
  too_soon: "POSTED RECENTLY",
  not_a_player: "POST FAILED",
  bad_image: "POST FAILED",
  failed: "POST FAILED",
};

const IMAGE_COPY_LABELS = {
  idle: "COPY IMAGE",
  copying: "COPYING",
  copied: "COPIED",
  saved: "IMAGE SAVED",
  blocked: "COPY BLOCKED",
};
