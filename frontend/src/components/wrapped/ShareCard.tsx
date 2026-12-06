import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router-dom";
import { Copy, ImageDown, Link2, RotateCcw, UserRound } from "lucide-react";
import { PLAYER_BASE } from "../../data/utils";
import { asJpeg, canCopyImages, deferredBlob } from "../../lib/share-image";
import { postWrappedToDiscord, type DiscordPostResult } from "../../data/wrappedShare";
import { DiscordIcon } from "../BrandIcons";
import { buildNodeImage, copyImageBlob, imageFileName, saveImageBlob } from "./shareImage";
import type { WrappedContext } from "./context";
import { STOP_TAP, delay, useWideFrame } from "./parts";
import { WRAPPED_VARS } from "./look";
import { CARD_H, CARD_W, WRAPPED_DISPLAY_URL } from "./shareCanvas";
import { GridCard } from "./shareGridCard";

export function ShareSlide({ context, restart }: { context: WrappedContext; restart: () => void }) {
  const scale = useCardScale(context.ownWrapped ? ACTION_ROW_PX : 0);
  const image = useCardImageContext();
  return (
    <div className="flex-1 flex flex-col items-center justify-evenly gap-4 lg:flex-row lg:justify-center lg:gap-12">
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

export function ShareImageProvider({ context, children }: { context: WrappedContext; children: ReactNode }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const image = useCardImage(cardRef, context.identity.slug);
  const hiddenCard = useMemo(() => <GridCard context={context} />, [context]);
  return (
    <CardImageContext.Provider value={image}>
      {children}
      <div
        aria-hidden
        className="fixed left-0 top-0 -z-10 opacity-0 pointer-events-none text-text"
        style={WRAPPED_VARS}
      >
        <div ref={cardRef}>{hiddenCard}</div>
      </div>
    </CardImageContext.Provider>
  );
}

const CardImageContext = createContext<CardImage | null>(null);

const useCardImageContext = (): CardImage => {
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

function useCardImage(cardRef: RefObject<HTMLDivElement | null>, key: string): CardImage {
  const [image, setImage] = useState(() => deferredBlob());
  const [ready, setReady] = useState<Blob | null>(null);
  useEffect(() => {
    const pending = deferredBlob();
    setImage(pending);
    setReady(null);
    pending.promise.then(setReady, () => undefined);
    const build = () => {
      const node = cardRef.current;
      if (!node) {
        pending.reject(new Error("The share card is not mounted"));
        return;
      }
      buildNodeImage(node).then(
        (blob) => (blob ? pending.resolve(blob) : pending.reject(new Error("The share image did not build"))),
        pending.reject,
      );
    };
    const timer = window.setTimeout(build, PREBUILD_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [cardRef, key]);
  return { ready, pending: image.promise };
}

const PREBUILD_DELAY_MS = 1500;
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

const WRAPPED_URL = `https://${WRAPPED_DISPLAY_URL}`;

export async function shareWrappedLink(context: WrappedContext): Promise<"shared" | "copied" | "failed"> {
  if (navigator.share) {
    await navigator
      .share({ title: `${context.identity.displayName} ${context.year} Wrapped`, url: WRAPPED_URL })
      .catch(() => undefined);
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
  image: CardImage;
}) {
  const { identity, year } = context;
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageCopy, setImageCopy] = useState<keyof typeof IMAGE_COPY_LABELS>("idle");
  const [discordPost, setDiscordPost] = useState<DiscordPostState>("idle");
  const fileName = imageFileName(identity.slug, year, "wrapped");
  const saveImage = async () => {
    setSaving(true);
    try {
      await saveImageBlob(await image.pending, fileName);
    } catch {
      return;
    } finally {
      setSaving(false);
    }
  };
  const copyImage = async () => {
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
    try {
      setDiscordPost(await postWrappedToDiscord(year, await asJpeg(await image.pending)));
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
      {context.ownWrapped && (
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
    </div>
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
