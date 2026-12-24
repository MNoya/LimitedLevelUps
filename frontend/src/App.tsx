import { lazy, Suspense, useEffect, type ComponentType, type ReactNode } from "react";
import { Routes, Route, Navigate, useParams, useLocation } from "react-router-dom";
import { PLAYER_BASE, lifetimePlayerPath } from "./data/utils";
import { Provider as TooltipProvider } from "@radix-ui/react-tooltip";
import { ScoringModalHost } from "./components/ScoringModal";
import { DiscordClickCounter } from "./components/DiscordClickCounter";
import { DocumentTitle } from "./components/DocumentTitle";
import { HomePage } from "./pages/HomePage";
import { LeaderboardPage } from "./pages/LeaderboardPage";
import { HALL_OF_FAME_PATH } from "./data/setChampionship";
import { NotFoundPage } from "./pages/NotFoundPage";
import { AppHeader, sectionLabelFor } from "./components/AppHeader";
import { loadFantasyPage, loadFantasyReplayPage } from "./components/fantasy/proPlayChunks";
import { ProPlaySkeleton } from "./components/fantasy/ProPlaySkeleton";
import {
  proPlayHomeEvent,
  fantasyEventBySlug,
  fantasyEventPath,
  PRO_PLAY_BASE,
} from "./components/fantasy/fantasyEvents";
import { preloadGuildLogos } from "./data/guild-art";
import {
  registerPage,
  registeredPhoneHeaderFor,
  registeredSiteHeaderOnlyOnPortraitPhone,
  registeredTitleFor,
  type RegisteredPage,
  startPagePreloadOnIntent,
} from "./lib/page-registry";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsCompact, useIsMobile } from "./lib/use-is-mobile";
import { SetTiersPhoneHeader } from "./components/setTiers/SetTiersPhoneHeader";
import { POD_HEAD_TO_HEAD_PATH } from "./data/podPageMeta";
import { SET_POLL_PATH } from "./data/setPollMeta";
import { SET_RANKING_PATH, SET_TIERS_ENTRY_PATH, SET_TIERS_SEGMENT } from "./data/setTiersMeta";
import {
  ABOUT_TITLE,
  COLLECTION_TITLE,
  DAILY_SEALED_TITLE,
  HALL_OF_FAME_TITLE,
  MY_PROFILE_TITLE,
  P0P1_TITLE,
  PLAYER_PROFILE_TITLE,
  POD_DRAFT_BREAKDOWN_TITLE,
  SCORING_LAB_TITLE,
  SET_POLL_TITLE,
  SET_TIERS_TITLE,
  TROPHY_MAGE_TITLE,
  WHATS_NEW_PAGE_TITLE,
  WHEEL_OF_FORTUNE_TITLE,
  type PageTitle,
} from "./data/pageTitles";

// Browser routes. The leaderboard is one section of the site, mounted at the
// lowercase /leaderboard; set codes stay uppercase under it.
//
//   /                → redirect to /leaderboard
//   /leaderboard     → leaderboard for the active set
//   /leaderboard/SOS → leaderboard for SOS
//   /player/x        → lifetime player profile
//   /player/x/SOS    → player profile (set-scoped)
//
// Legacy /leaderboard/[SOS/]player/x links redirect to the new /player paths.
// Archetype scoping happens via the inline picker on the leaderboard page,
// not as a separate route. Set codes are 2–4 uppercase letters.

const EpisodesPage = lazyPage(() => import("./pages/EpisodesPage"), "EpisodesPage", /^\/episodes(\/|$)/);
const CommunityPage = lazyPage(() => import("./pages/CommunityPage"), "CommunityPage", /^\/community$/);
const SetTiersSection = lazyPage(
  () => import("./pages/SetTiersSection"),
  "SetTiersSection",
  new RegExp(`^(${SET_TIERS_ENTRY_PATH}|${SET_RANKING_PATH}|/player/[^/]+/${SET_TIERS_SEGMENT})$`),
  SET_TIERS_TITLE,
  { phoneHeader: (pathname) => <SetTiersPhoneHeader backTo={setTiersBackPath(pathname)} /> },
);
const CollectionPage = lazyPage(
  () => import("./pages/CollectionPage"),
  "CollectionPage",
  /^\/player\/[^/]+\/collection(\/|$)/,
  COLLECTION_TITLE,
);
const PlayerPage = lazyPage(
  () => import("./pages/PlayerPage"),
  "PlayerPage",
  /^\/player\/(?!profile$)/,
  PLAYER_PROFILE_TITLE,
);
const MyProfilePage = lazyPage(
  () => import("./pages/MyProfilePage"),
  "MyProfilePage",
  /^\/player\/profile$/,
  MY_PROFILE_TITLE,
);
const PodGuidePage = lazyPage(() => import("./pages/PodGuidePage"), "PodGuidePage", /^\/pods\/guide$/);
const PodHeadToHeadListPage = lazyPage(
  () => import("./pages/PodHeadToHeadListPage"),
  "PodHeadToHeadListPage",
  new RegExp(`^${POD_HEAD_TO_HEAD_PATH}$`),
);
const PodHeadToHeadPage = lazyPage(
  () => import("./pages/PodHeadToHeadPage"),
  "PodHeadToHeadPage",
  new RegExp(`^${POD_HEAD_TO_HEAD_PATH}/`),
);
const HallOfFamePage = lazyPage(
  () => import("./pages/HallOfFamePage"),
  "HallOfFamePage",
  new RegExp(`^${HALL_OF_FAME_PATH}$`),
  HALL_OF_FAME_TITLE,
);
const HallOfFameSetPage = lazyPage(
  () => import("./pages/HallOfFameSetPage"),
  "HallOfFameSetPage",
  new RegExp(`^${HALL_OF_FAME_PATH}/`),
  POD_DRAFT_BREAKDOWN_TITLE,
);
const AboutPage = lazyPage(() => import("./pages/AboutPage"), "AboutPage", /^\/(leaderboard\/)?about$/, ABOUT_TITLE);
const WhatsNewPage = lazyPage(
  () => import("./pages/WhatsNewPage"),
  "WhatsNewPage",
  /^\/whats-new$/,
  WHATS_NEW_PAGE_TITLE,
);
const ScoringLabPage = lazyPage(
  () => import("./pages/ScoringLabPage"),
  "ScoringLabPage",
  /^\/leaderboard\/scoring-lab$/,
  SCORING_LAB_TITLE,
);
const TierListPage = lazyPage(() => import("./pages/TierListPage"), "TierListPage", /^\/tier-list(\/|$)/);
const PodCardDataPage = lazyPage(
  () => import("./pages/PodCardDataPage"),
  "PodCardDataPage",
  /^\/pods\/[^/]+\/data(\/|$)/,
);
const P0P1Page = lazyPage(() => import("./pages/P0P1Page"), "P0P1Page", /^\/p0p1(\/|$)/, P0P1_TITLE);
const CraftToolPage = lazyPage(() => import("./pages/CraftToolPage"), "CraftToolPage", /^\/tools\/craft(\/|$)/);
const DailySealedPage = lazyPage(
  () => import("./pages/DailySealedPage"),
  "DailySealedPage",
  /^\/daily-sealed(\/|$)/,
  DAILY_SEALED_TITLE,
  { siteHeaderOnlyOnPortraitPhone: true },
);
const SetPollPage = lazyPage(
  () => import("./pages/SetPollPage"),
  "SetPollPage",
  new RegExp(`^${SET_POLL_PATH}$`),
  SET_POLL_TITLE,
);
const ToolsPage = lazyPage(() => import("./pages/ToolsPage"), "ToolsPage", /^\/tools$/);
const TrophyMageLabPage = lazyPage(
  () => import("./pages/TrophyMageLabPage"),
  "TrophyMageLabPage",
  /^\/(tools\/)?trophy-mage(\/|$)/,
  TROPHY_MAGE_TITLE,
);
const WheelOfFortunePage = lazyPage(
  () => import("./pages/WheelOfFortunePage"),
  "WheelOfFortunePage",
  /^\/wheel-of-fortune(\/(?!quick$)|$)/,
  WHEEL_OF_FORTUNE_TITLE,
);
const WheelQuickPage = lazyPage(
  () => import("./pages/WheelQuickPage"),
  "WheelQuickPage",
  /^\/wheel-of-fortune\/quick$/,
  WHEEL_OF_FORTUNE_TITLE,
);
const BannerLab = lazyPage(() => import("./pages/BannerLab"), "BannerLab", /^\/banner$/);
const PodsRoute = lazyPage(() => import("./pages/PodDraftsPage"), "PodsRoute", /^\/pods(\/|$)/);
const PodDraftLogRoute = lazyPage(() => import("./pages/PodPage"), "PodDraftLogRoute", /^\/pods\/[^/]+\/[^/]+/);

export function App() {
  useEffect(() => {
    preloadGuildLogos();
    return startPagePreloadOnIntent();
  }, []);
  return (
    <TooltipProvider delayDuration={150} skipDelayDuration={0} disableHoverableContent>
      <DocumentTitle />
      <DiscordClickCounter />
      <Suspense fallback={<RouteFallback />}>
        <Routes>{appRoutes()}</Routes>
      </Suspense>
      <ScoringModalHost />
    </TooltipProvider>
  );
}

export const appRoutes = () => (
  <>
    <Route path="/" element={<HomePage />} />
    <Route path="/episodes" element={<EpisodesPage />} />
    <Route path="/episodes/:categorySlug" element={<EpisodesPage />} />
    <Route path="/episodes/:categorySlug/:episodeSlug" element={<EpisodesPage />} />
    <Route path="/community" element={<CommunityPage />} />

    <Route path="/leaderboard" element={<LeaderboardPage />} />
    <Route path="/leaderboard/about" element={<AboutPage />} />
    <Route path="/leaderboard/scoring-lab" element={<ScoringLabPage />} />
    <Route path="/leaderboard/:setCode" element={<LeaderboardPage />} />

    <Route element={<SetTiersSection />}>
      <Route path={SET_TIERS_ENTRY_PATH} />
      <Route path={SET_RANKING_PATH} />
      <Route path={`/player/:slug/${SET_TIERS_SEGMENT}`} />
    </Route>
    <Route path="/player/profile" element={<MyProfilePage />} />
    <Route path="/player/:slug" element={<PlayerPage />} />
    <Route path="/player/:slug/collection" element={<CollectionPage />} />
    <Route path="/player/:slug/collection/:setCode" element={<CollectionPage />} />
    <Route path="/player/:slug/:setCode" element={<PlayerPage />} />
    <Route path="/player/:slug/:setCode/:trackerTab" element={<PlayerPage />} />
    <Route path="/leaderboard/player/:slug" element={<LegacyPlayerRedirect />} />
    <Route path="/leaderboard/:setCode/player/:slug" element={<LegacyPlayerRedirect />} />

    <Route path="/about" element={<Navigate to="/leaderboard/about" replace />} />
    <Route path="/whats-new" element={<WhatsNewPage />} />
    <Route path="/players" element={<Navigate to="/leaderboard" replace />} />

    {/* Static /pods/guide ranks above /pods/:slug; declared first for readers */}
    <Route path="/pods/guide" element={<PodGuidePage />} />
    <Route path={POD_HEAD_TO_HEAD_PATH} element={<PodHeadToHeadListPage />} />
    <Route path={`${POD_HEAD_TO_HEAD_PATH}/:opponent`} element={<PodHeadToHeadPage />} />
    <Route path={HALL_OF_FAME_PATH} element={<HallOfFamePage />} />
    <Route path={`${HALL_OF_FAME_PATH}/:setCode`} element={<HallOfFameSetPage />} />
    <Route path={`${HALL_OF_FAME_PATH}/:setCode/:view`} element={<HallOfFameSetPage />} />

    {/* Both render PodsRoute so moving between them reconciles instead of remounting the page */}
    <Route path="/pods" element={<PodsRoute />} />
    <Route path="/pods/:board/data" element={<PodCardDataPage />} />
    <Route path="/pods/:board/data/:card" element={<PodCardDataPage />} />
    <Route path="/pods/:slug" element={<PodsRoute />} />
    <Route path="/pods/:slug/:who" element={<PodDraftLogRoute />} />
    <Route path="/pods/:slug/:who/:pack/:pick" element={<PodDraftLogRoute />} />

    <Route path={PRO_PLAY_BASE} element={<Navigate to={fantasyEventPath(proPlayHomeEvent(new Date()))} replace />} />
    <Route path={`${PRO_PLAY_BASE}/:eventSlug`} element={<FantasyEventRoute />} />
    <Route path={`${PRO_PLAY_BASE}/:eventSlug/:view`} element={<FantasyEventRoute />} />
    <Route path="/tier-list" element={<TierListPage />} />
    <Route path="/tier-list/:setCode" element={<TierListPage />} />
    <Route path="/tier-list/:setCode/archetypes" element={<TierListPage skeletonsOpen />} />
    <Route path="/tier-list/:setCode/archetypes/:pair" element={<TierListPage skeletonsOpen />} />
    <Route path="/tier-list/:setCode/:card" element={<TierListPage />} />

    <Route path="/p0p1" element={<P0P1Page />} />
    <Route path="/p0p1/:setCode" element={<P0P1Page />} />

    <Route path="/tools" element={<ToolsPage />} />
    <Route path="/tools/craft" element={<CraftToolPage />} />
    <Route path="/tools/craft/:setCode" element={<CraftToolPage />} />
    <Route path="/daily-sealed" element={<DailySealedPage />} />
    <Route path="/daily-sealed/:day" element={<DailySealedPage />} />
    <Route path={SET_POLL_PATH} element={<SetPollPage />} />
    <Route path="/wheel-of-fortune" element={<WheelOfFortunePage />} />
    <Route path="/wheel-of-fortune/quick" element={<WheelQuickPage />} />
    <Route path="/wheel-of-fortune/:play/:packNumber?" element={<WheelOfFortunePage />} />
    <Route path="/tools/trophy-mage" element={<Navigate to="/trophy-mage" replace />} />
    <Route path="/trophy-mage" element={<TrophyMageLabPage />} />
    <Route path="/trophy-mage/:play" element={<TrophyMageLabPage />} />

    <Route path="/banner" element={<BannerLab />} />
    <Route path="/wrapped" element={<WrappedRoute />} />
    <Route path="/wrapped/:year" element={<WrappedRoute />} />
    <Route path="/wrapped/:year/:slide" element={<WrappedRoute />} />

    {/* Legacy archetype routes redirect to the leaderboard — the archetype
      picker now lives there inline. */}
    <Route path="/leaderboard/archetypes/*" element={<Navigate to="/leaderboard" replace />} />
    <Route path="/leaderboard/:setCode/archetypes/*" element={<Navigate to="/leaderboard" replace />} />

    <Route path="*" element={<NotFoundPage />} />
  </>
);

function lazyPage<Module, Name extends keyof Module>(
  load: () => Promise<Module>,
  name: Name,
  path: RegExp,
  title?: PageTitle,
  chrome: Pick<RegisteredPage, "phoneHeader" | "siteHeaderOnlyOnPortraitPhone"> = {},
) {
  registerPage({ path, load, title, ...chrome });
  return lazy(() => load().then((module) => ({ default: module[name] as ComponentType<any> })));
}

const setTiersBackPath = (pathname: string) =>
  pathname.startsWith("/player/") ? lifetimePlayerPath(pathname.split("/")[2]) : "/";

const RouteFallback = () => {
  const { pathname } = useLocation();
  const isPhone = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);
  const isPortraitPhone = !useIsCompact();
  const phoneHeader = registeredPhoneHeaderFor(pathname);
  if (registeredSiteHeaderOnlyOnPortraitPhone(pathname) && !isPortraitPhone) {
    return <div className="min-h-[100dvh] bg-bg" />;
  }
  if (isPhone && phoneHeader) {
    return <div className="min-h-screen bg-bg text-text">{phoneHeader}</div>;
  }
  return (
    <div className="bg-bg text-text min-h-screen flex flex-col">
      <AppHeader {...(registeredTitleFor(pathname) ?? { subtitle: sectionLabelFor(pathname) })} />
    </div>
  );
};

const WrappedPage = lazyPage(() => import("./pages/WrappedPage"), "WrappedPage", /^\/wrapped(\/|$)/);

const WrappedRoute = () => (
  <Suspense fallback={<div className="fixed inset-0 bg-[#0b0e14]" />}>
    <WrappedPage />
  </Suspense>
);

const FantasyPage = lazy(() => loadFantasyPage().then((module) => ({ default: module.FantasyPage })));
const FantasyReplayPage = lazy(() => loadFantasyReplayPage().then((module) => ({ default: module.FantasyReplayPage })));

const FantasyEventRoute = () => {
  const { eventSlug } = useParams();
  const event = fantasyEventBySlug(eventSlug);
  const teamSheet = Boolean(event && !event.replayOnly);
  const page = teamSheet && event ? <FantasyPage event={event} /> : <FantasyReplayPage />;
  return <Suspense fallback={<ProPlayLoading layout={teamSheet ? "sheet" : "replay"} />}>{page}</Suspense>;
};

const ProPlayLoading = ({ layout }: { layout: "sheet" | "replay" }) => (
  <div className="bg-bg text-text min-h-screen lg:h-screen lg:overflow-hidden flex flex-col">
    <AppHeader subtitle="Pro Play" fill />
    <ProPlaySkeleton layout={layout} />
  </div>
);

const LegacyPlayerRedirect = () => {
  const { slug, setCode } = useParams<{ slug: string; setCode?: string }>();
  const { search } = useLocation();
  const pathname = setCode ? `${PLAYER_BASE}/${slug}/${setCode}` : `${PLAYER_BASE}/${slug}`;
  return <Navigate to={{ pathname, search }} replace />;
};
