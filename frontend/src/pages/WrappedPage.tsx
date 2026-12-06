import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ImageDown,
  Link2,
  LoaderCircle,
  Monitor,
  RotateCcw,
  Smartphone,
  X,
} from "lucide-react";
import {
  useWrappedStandings,
  usePlayerIdentity,
  useJoinStatus,
  usePlayerSlugByDiscordId,
  usePodYearRows,
  useSets,
  useYearDraftEvents,
  joinStatusKey,
} from "../data/hooks";
import type { JoinStatus } from "../data/joinApi";
import { reportWrappedUsage } from "../data/wrappedUsage";
import { JoinSteps, type PullPhase } from "../components/wrapped/WrappedJoin";
import { useAuth } from "../auth/useAuth";
import { isAdmin } from "../data/admins";
import { buildWrapped, podRecapOf, seasonSetsOf, WRAPPED_YEAR, type WrappedStandings } from "../data/wrapped";
import { demoWrapped } from "../data/wrappedDemo";
import { PLAYER_BASE } from "../data/utils";
import { AAvatar, ALogo } from "../components/Brand";
import { AppHeader } from "../components/AppHeader";
import { canCopyImages } from "../lib/share-image";
import { Tooltip } from "../components/Tooltip";
import { ExternalLink } from "../components/Icons";
import { SITE_LINKS } from "../data/site";
import { revisedIndexOf, wrappedSlides } from "../components/wrapped/WrappedSlides";
import { seasonTallies, type WrappedContext } from "../components/wrapped/context";
import {
  SetLattice,
  SetLogo,
  afterEntrances,
  setLogoSrc,
  usePhoneView,
  useWideFrame,
} from "../components/wrapped/parts";
import { WrappedIntro } from "../components/wrapped/WrappedIntro";
import { LandingLoader } from "../components/wrapped/LandingLoader";
import { DetailProvider, DetailSheet, type DetailRequest } from "../components/wrapped/detail";
import { copyNodeImage, imageFileName, saveNodeAsImage } from "../components/wrapped/shareImage";
import { ShareImageProvider, shareWrappedLink, useShareImage } from "../components/wrapped/ShareCard";
import { LabBar, LabProvider, WRAPPED_BACKDROP, WRAPPED_VARS, useLab, useLabState } from "../components/wrapped/look";

export function WrappedPage() {
  const { year, slide } = useParams();
  const { search } = useLocation();
  useNoScrollbarGutter();
  const lab = useLabState();
  const wideScreen = useWideFrame();
  const [phoneView, togglePhoneView] = usePhoneView();
  if (wideScreen && phoneView) {
    return <PhoneFrame onExit={togglePhoneView} />;
  }
  if (!year || !/^\d{4}$/.test(year)) {
    return <Navigate to={{ pathname: `/wrapped/${WRAPPED_YEAR}`, search }} replace />;
  }
  return (
    <LabProvider lab={lab}>
      <MyWrapped year={Number(year)} slideId={slide} />
    </LabProvider>
  );
}

function MyWrapped({ year, slideId }: { year: number; slideId: string | undefined }) {
  const { search } = useLocation();
  const { user, loading, signIn } = useAuth();
  const queryClient = useQueryClient();
  const { data: ownSlug, isPending } = usePlayerSlugByDiscordId(user?.discordId, true);
  const requestedSlug = new URLSearchParams(search).get("player");
  const adminSlug = isAdmin(user?.discordId) ? requestedSlug : null;
  const reviewSlug = REVIEW_BUILD ? (requestedSlug ?? DEV_WRAPPED_PLAYER) : adminSlug;
  const [joinedHere, setJoinedHere] = useState(false);
  const [linkSkipped, setLinkSkipped] = useState(() => localStorage.getItem(LINK_SKIPPED_KEY) === "1");
  const tracksJoin = Boolean(user) && !reviewSlug;
  const joinStatus = useJoinStatus(user?.discordId, tracksJoin);
  const pullPhase = pullPhaseOf(joinedHere, joinStatus.data);
  const joinState = joinStatus.data?.state;
  const offerLink = Boolean(ownSlug) && !linkSkipped && (joinState === "needs_link" || joinState === "relink");
  useEffect(() => {
    if (pullPhase === "done") {
      queryClient.invalidateQueries({ queryKey: ["player-slug-by-discord"] });
      queryClient.invalidateQueries({ queryKey: ["year-events"] });
    }
  }, [pullPhase, queryClient]);
  const slug = reviewSlug || ownSlug;
  const statusResolving = tracksJoin && joinStatus.isPending;
  if (slug && !statusResolving && !offerLink && (pullPhase === "none" || pullPhase === "done")) {
    return <WrappedYear slug={slug} year={year} slideId={slideId} ownWrapped={!reviewSlug} />;
  }
  const onJoined = () => {
    queryClient.setQueryData<JoinStatus>(joinStatusKey(user?.discordId), {
      state: "joined",
      fetch: { status: "fetching", events: 0 },
    });
    setJoinedHere(true);
    queryClient.invalidateQueries({ queryKey: joinStatusKey(user?.discordId) });
  };
  const waiting = loading || (Boolean(user) && (isPending || joinStatus.isPending));
  return (
    <WrappedLanding
      year={year}
      footer={
        offerLink ? (
          <button
            type="button"
            onClick={() => {
              localStorage.setItem(LINK_SKIPPED_KEY, "1");
              setLinkSkipped(true);
            }}
            className="text-[15px] text-white/80 underline underline-offset-4 hover:text-green transition-colors"
          >
            See my year without 17lands
          </button>
        ) : undefined
      }
    >
      {waiting ? (
        <LandingLoader label={loading ? DISCORD_CHECK_LABEL : trophiesLabel(Boolean(reviewSlug))} />
      ) : (
        <JoinSteps
          signedIn={Boolean(user)}
          onSignIn={signIn}
          status={joinStatus.data}
          pullPhase={pullPhase}
          onJoined={onJoined}
          onOpenYear={() => setJoinedHere(false)}
        />
      )}
    </WrappedLanding>
  );
}

const LINK_SKIPPED_KEY = "wrapped-link-skipped";

const DISCORD_CHECK_LABEL = "Checking Discord connection";

const trophiesLabel = (othersYear: boolean) => (othersYear ? "Loading trophies" : "Loading your trophies");

const pullPhaseOf = (joinedHere: boolean, status: JoinStatus | undefined): PullPhase => {
  if (!joinedHere) {
    return "none";
  }
  if (!status || status.fetch?.status === "fetching") {
    return "pulling";
  }
  return status.fetch?.status === "failed" ? "failed" : "done";
};

function WrappedLanding({ year, footer, children }: { year: number; footer?: ReactNode; children: ReactNode }) {
  const sets = useSets();
  const seasonCodes = useMemo(
    () => (sets.data ? seasonSetsOf(sets.data, year).map((set) => set.code) : []),
    [sets.data, year],
  );
  return (
    <div className="min-h-[100dvh] flex flex-col bg-bg text-text">
      <AppHeader subtitle="YEAR IN REVIEW" />
      <main
        className="wrapped-story w-rarity-foil w-shine-on relative flex-1 flex flex-col overflow-hidden bg-[#0b0e14]"
        style={WRAPPED_VARS}
      >
        <div className="w-landing-glow absolute inset-0" />
        <SetLattice codes={seasonCodes} opacity={LANDING_PATTERN_OPACITY} />
        <span className="absolute inset-x-0 top-0 h-[4px] bg-[linear-gradient(90deg,#ea8d66,#fdef8a,#8bcc93,#a6dced,#6f75aa,#e599c2)]" />
        {seasonCodes.length > 0 && <LandingLogos codes={seasonCodes} />}
        <div className="relative flex-1 flex flex-col items-center px-6 pt-3 pb-4 lg:flex-row lg:justify-center lg:gap-[4vw] lg:pl-[6vw] lg:pr-[6vw] lg:pt-6 lg:pb-[6vh] xl:pr-[31vw]">
          <div className="flex-[0_0_4vh] [@media(max-height:620px)]:basis-0 lg:hidden" />
          <div className="flex flex-col items-center lg:items-start">
            <span className="font-display text-[20px] lg:text-[30px] leading-none tracking-[0.3em] text-green">
              {year}
            </span>
            <span className="w-count-shine font-display text-[60px] [@media(max-height:620px)]:text-[46px] lg:text-[length:clamp(84px,6.5vw,112px)] leading-[0.85] tracking-[0.04em]">
              WRAPPED
            </span>
          </div>
          <div className="flex-[0_1_40px] min-h-6 [@media(max-height:620px)]:basis-6 lg:hidden" />
          <div className="w-full flex justify-center lg:flex-1 lg:min-w-0">{children}</div>
          <div className="flex-[1_1_16px] [@media(max-height:620px)]:basis-0 lg:hidden" />
        </div>
        <div className="relative px-6 pb-4 flex justify-center">{footer ?? <DiscordNote />}</div>
      </main>
    </div>
  );
}

const DiscordNote = () => (
  <p className="text-center text-[14px] text-white/80">
    <a
      href={SITE_LINKS.discord}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-green font-semibold hover:underline"
    >
      Join the LLU Discord
      <ExternalLink size={13} />
    </a>{" "}
    to level up your game
  </p>
);

const LANDING_PATTERN_OPACITY = 0.05;

function LandingLogos({ codes }: { codes: string[] }) {
  const logos = codes.filter((code) => setLogoSrc(code));
  return (
    <div className="hidden xl:flex absolute right-[4vw] top-1/2 -translate-y-1/2 -rotate-12 w-[26vw] max-w-[420px] flex-col items-center gap-4 opacity-85 pointer-events-none">
      {logos.map((code) => (
        <SetLogo
          key={code}
          code={code}
          className="w-full h-[9vh] max-h-[84px] drop-shadow-[0_6px_14px_rgba(0,0,0,0.6)]"
        />
      ))}
    </div>
  );
}

function WrappedYear({
  slug,
  year,
  slideId,
  ownWrapped,
}: {
  slug: string;
  year: number;
  slideId: string | undefined;
  ownWrapped: boolean;
}) {
  const identity = usePlayerIdentity(slug, true);
  const events = useYearDraftEvents(slug, year);
  const sets = useSets();
  const [introDone, setIntroDone] = useState(() => slideId !== undefined);
  const seasonSets = useMemo(() => (sets.data ? seasonSetsOf(sets.data, year) : []), [sets.data, year]);
  const { search } = useLocation();
  const demoMode = REVIEW_BUILD && new URLSearchParams(search).has("demo");
  const demo = useMemo(
    () => (demoMode && sets.data ? demoWrapped(slug, year, seasonSetsOf(sets.data, year)) : null),
    [demoMode, sets.data, slug, year],
  );
  const eventList = demo ? demo.events : events.data;
  const playedCodes = useMemo(() => {
    if (demo) {
      return [];
    }
    const played = new Set((eventList ?? []).map((event) => event.setCode));
    return seasonSets.filter((set) => played.has(set.code)).map((set) => set.code);
  }, [seasonSets, eventList, demo]);
  const standings = useWrappedStandings(slug, year, playedCodes, Boolean(eventList) && !demo);
  const podSlugs = useMemo(() => {
    const slugs = new Set<string>();
    for (const event of eventList ?? []) {
      if (event.podEventSlug) {
        slugs.add(event.podEventSlug);
      }
    }
    return [...slugs];
  }, [eventList]);
  const podRows = usePodYearRows(demo ? undefined : slug);
  const pod = useMemo(() => {
    if (demo) {
      return demo.pod;
    }
    if (!podRows.data) {
      return null;
    }
    const drafted = new Set(podSlugs);
    return podRecapOf(
      slug,
      podRows.data.pods.filter((event) => drafted.has(event.slug)),
      podRows.data.championships.filter((event) => event.eventDate.startsWith(String(year))),
      podRows.data.participants,
      podRows.data.matches,
    );
  }, [podRows.data, podSlugs, slug, year, demo]);
  const stats = useMemo(() => (eventList ? buildWrapped(eventList) : null), [eventList]);
  const standingsSettled = Boolean(demo) || !standings.isPending;
  const boardsSettled = standingsSettled && (Boolean(demo) || !podRows.isPending);
  const { finishes, standing } = useMemo(
    () => (demo ? { finishes: demo.finishes, standing: demo.standing } : (standings.data ?? NO_STANDINGS)),
    [standings.data, demo],
  );

  const context = useMemo<WrappedContext | null>(() => {
    if (!identity.data || !stats || stats.events === 0 || !sets.data) {
      return null;
    }
    return {
      year,
      identity: identity.data,
      stats,
      seasonSets,
      finishes,
      standing,
      events: eventList ?? [],
      allSets: sets.data,
      pod,
      ownWrapped,
    };
  }, [identity.data, stats, sets.data, seasonSets, finishes, standing, year, eventList, pod, ownWrapped]);
  const finishIntro = useCallback(() => setIntroDone(true), []);
  const replayIntro = useCallback(() => setIntroDone(false), []);

  const settled = identity.isFetched && events.isFetched && sets.isFetched;
  if (settled && !demo && (!identity.data || events.data?.length === 0)) {
    return <WrappedEmpty slug={slug} year={year} />;
  }
  if (!introDone) {
    return (
      <WrappedIntro
        year={year}
        identity={identity.data ?? undefined}
        events={context && boardsSettled ? context.stats.events : null}
        sets={context ? seasonTallies(context) : []}
        backdropCodes={seasonSets.map((set) => set.code)}
        onDone={finishIntro}
      />
    );
  }
  if (!context || !boardsSettled) {
    return <div className="wrapped-story fixed inset-0 bg-bg" />;
  }
  return <WrappedStory key={`${slug}-${year}`} context={context} slideId={slideId} onIntro={replayIntro} />;
}

const NO_STANDINGS: WrappedStandings = { finishes: [], standing: null };

function useNoScrollbarGutter() {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.scrollbarGutter;
    root.style.scrollbarGutter = "auto";
    return () => {
      root.style.scrollbarGutter = previous;
    };
  }, []);
}

function PhoneFrame({ onExit }: { onExit: () => void }) {
  return (
    <div className="wrapped-story fixed inset-0 bg-bg flex items-center justify-center gap-6">
      <div className="h-[min(92vh,880px)] aspect-[412/860] border border-white/15 bg-bg">
        <iframe title="Wrapped phone view" src={window.location.href} className="block w-full h-full" />
      </div>
      <button
        type="button"
        onClick={onExit}
        className="self-start mt-[4vh] flex items-center gap-2 border border-white/20 px-3 py-2 text-[14px] text-white hover:bg-white/10 transition-colors"
      >
        <Monitor size={18} />
        Desktop view
      </button>
    </div>
  );
}

function HeaderButton({
  label,
  onClick,
  disabled = false,
  tipOnTouch = true,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tipOnTouch?: boolean;
  children: ReactNode;
}) {
  const [tip, setTip] = useState(false);
  const showTip = () => {
    setTip(true);
    window.setTimeout(() => setTip(false), TIP_MS);
  };
  return (
    <span className="relative">
      <Tooltip label={label} side="bottom">
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          className="p-1 text-subtle hover:text-text disabled:opacity-40"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => {
            e.stopPropagation();
            if (tipOnTouch && e.pointerType === "touch") {
              showTip();
            }
          }}
          onClick={onClick}
        >
          {children}
        </button>
      </Tooltip>
      {tip && (
        <span className="absolute top-full right-0 mt-1.5 whitespace-nowrap bg-black/90 border border-white/15 px-2 py-1 text-[13px] leading-none text-white pointer-events-none">
          {label}
        </span>
      )}
    </span>
  );
}

const TIP_MS = 1400;

const PanelActionIcon = ({
  action,
  status,
  idle,
}: {
  action: PanelAction;
  status: PanelStatus | null;
  idle: ReactNode;
}) => {
  if (status?.action !== action) {
    return idle;
  }
  if (status.phase === "working") {
    return <LoaderCircle size={20} className="animate-spin text-green" />;
  }
  return status.phase === "done" ? <Check size={20} className="text-green" /> : idle;
};

const PanelStatusChip = ({ status }: { status: PanelStatus }) => (
  <span
    role="status"
    className={`absolute top-full right-0 mt-2 flex items-center gap-2 whitespace-nowrap bg-black/90 border px-2.5 py-1.5 text-[13px] leading-none pointer-events-none ${
      status.phase === "failed" ? "border-red/60 text-red" : "border-green/40 text-white"
    }`}
  >
    {status.phase === "working" && <LoaderCircle size={14} className="animate-spin text-green" />}
    {status.phase === "done" && <Check size={14} className="text-green" />}
    {PANEL_STATUS_LABELS[status.action][status.phase]}
  </span>
);

const OUTER_PATTERN_OPACITY = 0.1;
const OUTER_PATTERN_FADE = "radial-gradient(ellipse 50% 50% at 50% 50%, #000 78%, transparent 100%)";

const TAP_MS = 220;
const DONE_FLASH_MS = 1400;
const SLIDE_QUIET_MS = 1000;

type PanelAction = "copy" | "save";

interface PanelStatus {
  action: PanelAction;
  phase: "working" | "done" | "failed";
}

const PANEL_STATUS_LABELS: Record<PanelAction, Record<PanelStatus["phase"], string>> = {
  copy: { working: "Copying image", done: "Image copied", failed: "Copy failed" },
  save: { working: "Saving image", done: "Image saved", failed: "Save failed" },
};
const SWIPE_PX = 40;

function WrappedStory({
  context,
  slideId,
  onIntro,
}: {
  context: WrappedContext;
  slideId: string | undefined;
  onIntro: () => void;
}) {
  const lab = useLab();
  const navigate = useNavigate();
  const { search } = useLocation();
  const revisedDeck = lab.revisedDeck;
  const slides = useMemo(() => wrappedSlides(context), [context]);
  const index = Math.max(
    0,
    slides.findIndex((slide) => slide.id === slideId),
  );
  const [detail, setDetail] = useState<DetailRequest | null>(null);
  const pressedAt = useRef(0);
  const pressedFrom = useRef({ x: 0, y: 0 });
  const frameRef = useRef<HTMLDivElement>(null);
  const shareImage = useShareImage();
  const [panelStatus, setPanelStatus] = useState<PanelStatus | null>(null);
  const panelStatusRun = useRef(0);
  const [shareDone, setShareDone] = useState(false);
  const wideScreen = useWideFrame();
  const [, togglePhoneView] = usePhoneView();
  const [replays, setReplays] = useState(0);
  const isLast = index === slides.length - 1;
  const { ownWrapped, year: storyYear } = context;
  const playerSlug = context.identity.slug;
  useEffect(() => {
    if (ownWrapped) {
      reportWrappedUsage(storyYear, playerSlug, "opened");
    }
  }, [ownWrapped, storyYear, playerSlug]);
  useEffect(() => {
    if (ownWrapped && isLast) {
      reportWrappedUsage(storyYear, playerSlug, "finished");
    }
  }, [ownWrapped, isLast, storyYear, playerSlug]);

  const pushedFrom = useRef<number[]>([]);
  useEffect(() => {
    setDetail(null);
    while (pushedFrom.current.length > 0 && pushedFrom.current[pushedFrom.current.length - 1] >= index) {
      pushedFrom.current.pop();
    }
  }, [index]);
  const goTo = useCallback(
    (next: number, addToHistory = false) => {
      const target = slides[Math.min(slides.length - 1, Math.max(0, next))];
      setDetail(null);
      if (addToHistory) {
        pushedFrom.current.push(index);
      }
      navigate(`/wrapped/${context.year}/${target.id}${search}`, { replace: !addToHistory });
    },
    [slides, navigate, context.year, search, index],
  );
  const go = useCallback(
    (delta: number) => {
      const stepsBackInHistory = delta === -1 && pushedFrom.current[pushedFrom.current.length - 1] === index - 1;
      if (index + delta < 0) {
        onIntro();
      } else if (stepsBackInHistory) {
        navigate(-1);
      } else {
        goTo(index + delta, delta > 0 && index + delta < slides.length);
      }
    },
    [goTo, index, onIntro, navigate, slides.length],
  );

  useEffect(() => {
    if (slideId === undefined) {
      goTo(0);
    }
  }, [slideId, goTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDetail(null);
      } else if (e.key === "ArrowRight") {
        go(1);
      } else if (e.key === "ArrowLeft") {
        go(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pressedAt.current = Date.now();
    pressedFrom.current = { x: e.clientX, y: e.clientY };
  };
  const onSwipeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const dx = e.clientX - pressedFrom.current.x;
    const dy = e.clientY - pressedFrom.current.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      e.stopPropagation();
      go(dx < 0 ? 1 : -1);
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const moved = Math.hypot(e.clientX - pressedFrom.current.x, e.clientY - pressedFrom.current.y);
    if (Date.now() - pressedAt.current > TAP_MS || moved >= SWIPE_PX) {
      return;
    }
    const bounds = e.currentTarget.getBoundingClientRect();
    swallowTrailingClick();
    go(e.clientX - bounds.left < bounds.width / 3 ? -1 : 1);
  };
  const copyPanel = async () => {
    const node = frameRef.current;
    if (!node || panelStatus?.phase === "working") {
      return;
    }
    if (!canCopyImages()) {
      await savePanel();
      return;
    }
    await runPanelAction("copy", () => copyNodeImage(node));
  };
  const savePanel = async () => {
    const node = frameRef.current;
    if (!node || panelStatus?.phase === "working") {
      return;
    }
    await runPanelAction("save", () =>
      saveNodeAsImage(node, imageFileName(context.identity.slug, context.year, slide.id)),
    );
  };
  const runPanelAction = async (action: PanelAction, work: () => Promise<boolean>) => {
    const run = ++panelStatusRun.current;
    setPanelStatus({ action, phase: "working" });
    const succeeded = await work().catch(() => false);
    setPanelStatus({ action, phase: succeeded ? "done" : "failed" });
    window.setTimeout(() => {
      if (panelStatusRun.current === run) {
        setPanelStatus(null);
      }
    }, DONE_FLASH_MS);
  };
  const sharePanel = async () => {
    if ((await shareWrappedLink(context)) !== "failed") {
      setShareDone(true);
      window.setTimeout(() => setShareDone(false), DONE_FLASH_MS);
    }
  };
  const restart = () => {
    goTo(0);
    onIntro();
  };
  const { buildUnlessCancelled } = shareImage;
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) {
      return;
    }
    let moved = false;
    let timer = 0;
    const stopWaiting = afterEntrances(frame, () => {
      timer = window.setTimeout(() => buildUnlessCancelled(() => moved), SLIDE_QUIET_MS);
    });
    return () => {
      moved = true;
      stopWaiting();
      window.clearTimeout(timer);
    };
  }, [index, replays, buildUnlessCancelled]);
  const slide = slides[index];
  const variant = Math.min(lab.variant(slide.id, revisedDeck ? revisedIndexOf(slide) : 0), slide.variants.length - 1);
  const hint = slide.revisedHint && variant >= revisedIndexOf(slide) ? slide.revisedHint : slide.hint;
  return (
    <ShareImageProvider context={context} shareImage={shareImage}>
      <div
        className="wrapped-story fixed inset-0 bg-black flex items-center justify-center select-none overflow-hidden"
        style={WRAPPED_VARS}
      >
        <div
          className="hidden md:block absolute inset-0 opacity-60 transition-[background] duration-700"
          style={{ background: WRAPPED_BACKDROP }}
        />
        <div
          className="hidden md:block absolute inset-0"
          style={{ maskImage: OUTER_PATTERN_FADE, WebkitMaskImage: OUTER_PATTERN_FADE }}
        >
          <SetLattice codes={context.seasonSets.map((set) => set.code)} opacity={OUTER_PATTERN_OPACITY} />
        </div>
        <div className="relative flex items-center md:gap-8 w-full h-full md:w-auto md:h-auto">
          <StepButton label="Previous" hidden={false} onClick={() => go(-1)}>
            <ChevronLeft size={26} />
          </StepButton>
          <div
            className="relative w-full h-full md:h-[min(92vh,860px)] md:w-auto md:aspect-[9/16] lg:h-auto lg:w-[min(82vw,1400px,calc(86vh*16/9))] lg:aspect-video overflow-hidden md:rounded-[var(--w-frame-radius)] md:ring-1 md:ring-white/10 text-text touch-none transition-[background] duration-700"
            ref={frameRef}
            style={{ background: WRAPPED_BACKDROP }}
            onPointerDownCapture={onPointerDown}
            onPointerUpCapture={onSwipeEnd}
            onPointerUp={onPointerUp}
          >
            <SetLattice
              codes={context.seasonSets.map((set) => set.code)}
              className={`transition-opacity duration-500 ${slide.plainBackdrop?.(variant) ? "opacity-0" : ""}`}
            />
            <div className="absolute top-0 inset-x-0 z-20 px-3 pt-3 flex flex-col gap-3">
              <div className="flex gap-1" data-share-hide>
                {slides.map((s, i) => (
                  <div key={s.id} className="h-[3px] flex-1 rounded-full bg-white/25 overflow-hidden">
                    {i <= index && <div className="h-full w-full bg-[var(--w-progress)]" />}
                  </div>
                ))}
              </div>
              <div className={`flex items-center gap-2 text-[13px] ${isLast ? "hidden" : ""}`}>
                <AAvatar displayName={context.identity.displayName} avatarUrl={context.identity.avatarUrl} size={22} />
                <span className="font-semibold text-text truncate">{context.identity.displayName}</span>
                <span className="text-muted">{context.year}</span>
                <span className="relative ml-auto flex items-center gap-1" data-share-hide>
                  {SHOW_LAB && (
                    <HeaderButton
                      label="Replay slide"
                      onClick={() => {
                        setDetail(null);
                        setReplays((count) => count + 1);
                      }}
                    >
                      <RotateCcw size={20} />
                    </HeaderButton>
                  )}
                  {wideScreen && (
                    <HeaderButton label="Phone view" onClick={togglePhoneView}>
                      <Smartphone size={20} />
                    </HeaderButton>
                  )}
                  <HeaderButton label="Copy image" onClick={copyPanel} tipOnTouch={false}>
                    <PanelActionIcon action="copy" status={panelStatus} idle={<Copy size={20} />} />
                  </HeaderButton>
                  <HeaderButton label="Save image" onClick={savePanel} tipOnTouch={false}>
                    <PanelActionIcon action="save" status={panelStatus} idle={<ImageDown size={20} />} />
                  </HeaderButton>
                  <HeaderButton label="Share link" onClick={sharePanel}>
                    {shareDone ? <Check size={20} className="text-green" /> : <Link2 size={20} />}
                  </HeaderButton>
                  {panelStatus && <PanelStatusChip status={panelStatus} />}
                </span>
                <Tooltip label="Close" side="bottom">
                  <Link
                    to={`${PLAYER_BASE}/${context.identity.slug}`}
                    data-share-hide
                    className="p-1 text-subtle hover:text-text"
                    aria-label="Close"
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => e.stopPropagation()}
                  >
                    <X size={20} />
                  </Link>
                </Tooltip>
              </div>
            </div>
            <div
              key={`${slide.id}-${variant}-${replays}`}
              className={`absolute inset-0 z-10 flex flex-col px-6 lg:px-[6%] lg:pb-20 ${isLast ? "pt-10 pb-8 lg:pt-14" : "pt-20 pb-16 lg:pt-24"}`}
            >
              <DetailProvider value={{ open: setDetail }}>{slide.render({ restart, variant })}</DetailProvider>
            </div>
            <div
              key={`hint-${slide.id}-${variant}-${replays}`}
              data-share-hide
              className={`w-fade absolute bottom-14 lg:bottom-16 inset-x-0 z-20 flex items-center justify-center pointer-events-none ${detail ? "invisible" : ""}`}
              style={{ animationDelay: "900ms", animationDuration: "300ms" }}
            >
              <ChevronLeft size={20} className="md:hidden absolute left-3 text-white/30" />
              {hint && <span className="text-[12px] text-muted">{hint}</span>}
              <ChevronRight size={20} className="md:hidden absolute right-3 text-white/30" />
            </div>
            {detail && <DetailSheet request={detail} events={context.events} onClose={() => setDetail(null)} />}
            {SHOW_LAB && !detail && <LabBar slideId={slide.id} variants={slide.variants} current={variant} />}
          </div>
          <StepButton label="Next" hidden={isLast} onClick={() => go(1)}>
            <ChevronRight size={26} />
          </StepButton>
        </div>
      </div>
    </ShareImageProvider>
  );
}

const DEV_WRAPPED_PLAYER = "noya";

function swallowTrailingClick() {
  const swallow = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), TRAILING_CLICK_MS);
}

const TRAILING_CLICK_MS = 400;

const REVIEW_BUILD = import.meta.env.DEV || import.meta.env.VITE_WRAPPED_REVIEW === "1";
const SHOW_LAB = REVIEW_BUILD;

function StepButton({
  label,
  hidden,
  onClick,
  children,
}: {
  label: string;
  hidden: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`hidden md:flex w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white items-center justify-center transition-opacity ${hidden ? "opacity-0 pointer-events-none" : ""}`}
    >
      {children}
    </button>
  );
}

function WrappedEmpty({ slug, year }: { slug: string; year: number }) {
  const queryClient = useQueryClient();
  useEffect(() => {
    const timer = window.setInterval(() => {
      queryClient.invalidateQueries({ queryKey: ["player-identity", slug] });
      queryClient.invalidateQueries({ queryKey: ["year-events", slug, year] });
    }, EMPTY_RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [queryClient, slug, year]);
  return (
    <div className="wrapped-story fixed inset-0 bg-bg text-text flex flex-col items-center justify-center gap-4 text-center px-6">
      <ALogo size={40} />
      <p className="text-[15px] text-white">No {year} drafts on record yet</p>
      <p className="text-[14px] text-subtle animate-pulse">Checking for your drafts</p>
      <Link to={`${PLAYER_BASE}/${slug}`} className="text-green text-[14px]">
        Open the profile
      </Link>
    </div>
  );
}

const EMPTY_RECHECK_MS = 10_000;
