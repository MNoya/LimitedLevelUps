// Serves the SPA index.html for every HTML route and rewrites its <head> meta per
// route so link unfurls (Discord, Twitter, Slack) reflect the page instead of the
// single baked-in preview. Crawlers don't run JS, so this is the only place per-page
// titles, descriptions, and thumbnails can land.
//
// Embed title and browser tab title diverge on purpose. The embed carries the brand in
// the gray og:site_name line, so og:title is the bare label (e.g. "MSH Leaderboard",
// "Noya · Player Profile"). The tab has no gray line, so <title> appends the brand:
// "MSH Leaderboard | Limited Level-Ups". Home is the exception: no gray line, the brand
// is the title. DocumentTitle reproduces the tab title client-side on SPA navigation.
//
// Thumbnail per route: a player's Discord avatar (falling back to the baked LLU logo
// when they have none), a set's white symbol on set routes, the LLU logo everywhere else.

import {
  IDENTITY_VIEWS,
  SITE_NAME as SITE,
  TIER_LIST_PREVIEW_SETS,
  TIER_LIST_UIDS,
  TITLE_SEPARATOR,
  hasTierList,
} from "../frontend/src/data/constants";
import { type PodCardStatRow, aggregatePodCards, cardDataLabel, hasCardData } from "../frontend/src/data/podCards";
import { cardSlug } from "../frontend/src/lib/cardSlug";
import { isMtgoFlashbackCode, mtgoSetName } from "../frontend/src/data/mtgoSets";
import FANTASY_EVENTS from "../fantasy_events.json";
import { formatEventDays, proPlayTabLabel } from "../frontend/src/components/fantasy/eventLabels";
import {
  P0P1_CONTESTS,
  type FeaturedContest,
  resolveContestByCode,
  resolveFeaturedContest,
} from "../frontend/src/data/p0p1Slots";
import { embeddedSetRowsScript } from "../frontend/src/data/embeddedSetRows";
import { categoryFromSlug, episodeSlugBase } from "../frontend/src/data/episodes";
import { cubeForBoard, cubeVariantForBoard } from "../frontend/src/data/cubeVariants";
import { CUBE_LIFETIME, isCubeSeasonCode, podDiscordName, stripDiscriminator } from "../frontend/src/data/utils";
import { POD_SEASON_PARAM, podSeasons } from "../frontend/src/data/podSeasons";
import { type PodPracticeBoard, practiceBoard } from "../frontend/src/data/podFormats";
import {
  POD_DRAFTS_DESCRIPTION,
  POD_DRAFTS_SEARCH_TITLE,
  POD_DRAFTS_TITLE,
  POD_GUIDE_DESCRIPTION,
  POD_GUIDE_SEARCH_TITLE,
  POD_GUIDE_TITLE,
  POD_HEAD_TO_HEAD_DESCRIPTION,
  POD_HEAD_TO_HEAD_TITLE,
  POD_HEAD_TO_HEAD_PATH,
  podHeadToHeadPath,
} from "../frontend/src/data/podPageMeta";
import { skeletonsFor } from "../frontend/src/data/skeletons";
import { WHATS_NEW_DESCRIPTION, WHATS_NEW_TITLE } from "../frontend/src/data/whatsNewMeta";
import { FIRST_WRAPPED_YEAR, WRAPPED_YEAR } from "../frontend/src/data/wrapped";
import { SET_POLL_PAGE_TITLE, SET_POLL_PATH, SET_POLL_TITLE, SET_POLL_YEAR } from "../frontend/src/data/setPollMeta";
import { scryfallWebp } from "../frontend/src/data/scryfallImage";
import { SET_ROWS_QUERY, type SetRow, cachedSetRows, restGet, restRows, toSetSummary } from "./_shared/public-data";
import {
  type PodEventSummary,
  communityCrawlHtml,
  crawlArticle,
  homeCrawlHtml,
  podCrawlHtml,
  podEventCrawlHtml,
} from "./_shared/crawl-text";

const EPISODE_CATEGORY_DESCRIPTIONS: Record<string, string> = {
  "Set Review": "Card-by-card set reviews and first impressions for MTG limited",
  Draft: "Draft playthroughs, archetype guides and deckbuilding for MTG limited",
  Sealed: "Sealed and prerelease deckbuilding and gameplay",
  Rankings: "Tier lists, top-10s and best-of-year rankings",
  Metagame: "Format state, metagame updates and tournament reports",
  Coaching: "Coaching sessions and gameplay reviews",
  Guest: "Interviews and conversations with limited players",
  Evergreen: "Timeless limited skills, fundamentals and strategy",
};

const EPISODE_WATCH_FALLBACK = "Watch this episode";
const EPISODE_LISTEN_FALLBACK = "Listen to this episode";
const TRANSCRIPT_READ_DESCRIPTION = "Read this episode";

const LEADERBOARD_DESCRIPTION =
  "Check ranks and trophies from the community. /join on Discord to share your drafts and climb the leaderboard";
const HOME_DESCRIPTION =
  "Weekly episodes, set reviews, strategy and community events. Join the Discord and climb the leaderboard.";

const P0P1_PICK_SENTENCE = "Pick a team of eight cards you think will perform best from the upcoming set.";

// A bare /p0p1 unfurls whichever contest is featured; /p0p1/<code> unfurls that one, so an archive
// link carries its own set symbol instead of the live contest's.
const p0p1Meta = (contest: FeaturedContest | null, now: number): RouteMeta => {
  if (contest === null) {
    return page("P0P1 Challenge", P0P1_PICK_SENTENCE);
  }

  let description = P0P1_PICK_SENTENCE;
  if (now > contest.votingDeadline.getTime()) {
    description =
      now < contest.scoringDate.getTime()
        ? `${P0P1_PICK_SENTENCE} Preliminary data now available!`
        : `${P0P1_PICK_SENTENCE} Final standings now available!`;
  }
  return page("P0P1 Challenge", description, { kind: "setSymbol", code: contest.code });
};

type ImageIntent =
  | { kind: "url"; url: string }
  | { kind: "setSymbol"; code: string }
  | { kind: "avatarProxy"; slug: string }
  | { kind: "asset"; path: string }
  | null;

type RouteMeta = {
  ogTitle: string;
  tabTitle: string;
  siteName: string | null;
  description: string | null;
  image: ImageIntent;
  noImagePreview?: boolean;
  largeImage?: boolean;
  crawlHtml?: string;
};

const page = (label: string, description: string | null, image: ImageIntent = null): RouteMeta => ({
  ogTitle: label,
  tabTitle: `${label}${TITLE_SEPARATOR}${SITE}`,
  siteName: SITE,
  description,
  image,
});

const HOME_META: RouteMeta = {
  ogTitle: SITE,
  tabTitle: SITE,
  siteName: null,
  description: HOME_DESCRIPTION,
  image: null,
};

const slugToName = (slug: string): string => slug.replace(/-/g, " ");

const titleCaseSlug = (slug: string, setCodes: Set<string>): string =>
  slug
    .split("-")
    .map((word) => {
      const upper = word.toUpperCase();
      if (setCodes.has(upper)) return upper;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");

const META_CACHE_TTL = 600;

// Episodes span sets that never reached the leaderboard, so resolve their display name
// from public_episodes instead of public_sets. Null means no episode carries that code.
const fetchEpisodeSetName = async (code: string): Promise<string | null> => {
  try {
    const query = `public_episodes?set_code=eq.${encodeURIComponent(code)}&select=set_name&limit=1`;
    const resp = await restGet(query, META_CACHE_TTL);
    if (resp.ok) {
      const rows = (await resp.json()) as Array<{ set_name: string | null }>;
      if (rows.length > 0) return rows[0].set_name ?? code;
    }
  } catch {
    // fall through
  }
  return null;
};

const episodeSlugMeta = async (slug: string): Promise<RouteMeta | null> => {
  try {
    const resp = await restGet("public_episodes?select=title,youtube_id,summary", META_CACHE_TTL);
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{ title: string; youtube_id: string | null; summary: string | null }>;
    for (const row of rows) {
      if (episodeSlugBase(row.title) === slug) {
        const image: ImageIntent = row.youtube_id
          ? { kind: "url", url: `https://i.ytimg.com/vi/${row.youtube_id}/hqdefault.jpg` }
          : null;
        const fallback = row.youtube_id ? EPISODE_WATCH_FALLBACK : EPISODE_LISTEN_FALLBACK;
        return page(row.title, episodeDescription(row.summary) ?? fallback, image);
      }
    }
  } catch {
    // fall through
  }
  return null;
};

const EPISODE_SUMMARY_MAX = 300;
const EPISODE_SUMMARY_MIN = 12;
const EPISODE_BOILERPLATE_MARKERS = [
  "http://",
  "https://",
  "bit.ly",
  "limited level-ups patreon",
  "llu patreon",
  "llu tierlist",
  "tierlist:",
  "limited level-ups discord",
  "llu discord",
  "alex's stream",
  "alex's coaching",
  "limited level-ups podcast",
  "untappedgg",
  "set primer playlist",
  "set review playlist",
];
const EPISODE_TRAILING_LABEL = /\s+[A-Za-z][A-Za-z'\- ]{0,40}:$/;
const EPISODE_TRAILING_TAGS = /(?:\s+#\S+)+$/;
const EPISODE_TIMESTAMP = /^\d{1,2}:\d{2}(:\d{2})?\b/;

const episodeDescription = (summary: string | null): string | null => {
  if (!summary) return null;
  for (const line of summary.split("\n")) {
    const prose = episodeProseFromLine(line);
    if (prose.length >= EPISODE_SUMMARY_MIN) {
      if (prose.length > EPISODE_SUMMARY_MAX) {
        return prose.slice(0, EPISODE_SUMMARY_MAX).replace(/\s+\S*$/, "") + "…";
      }
      return prose;
    }
  }
  return null;
};

const episodeProseFromLine = (line: string): string => {
  let text = line.trim();
  if (!text) return "";
  const lower = text.toLowerCase();
  let cut = text.length;
  for (const marker of EPISODE_BOILERPLATE_MARKERS) {
    const idx = lower.indexOf(marker);
    if (idx >= 0 && idx < cut) cut = idx;
  }
  text = text.slice(0, cut).replace(/\s+/g, " ").trim();
  const hadTags = EPISODE_TRAILING_TAGS.test(text);
  text = text.replace(EPISODE_TRAILING_TAGS, "").trim();
  if (!text || EPISODE_TIMESTAMP.test(text) || text.startsWith("#")) return "";
  if (hadTags && text.length < 40 && !/[.!?]/.test(text)) return "";
  text = text.replace(EPISODE_TRAILING_LABEL, "").trim();
  if (text.endsWith(":")) {
    const terminated = text.match(/^.*[.!?]/);
    text = terminated ? terminated[0] : "";
  }
  return text.replace(/[.\s]+$/, "").trim();
};

const playerMeta = (name: string, slug: string): RouteMeta => ({
  ogTitle: `${name}'s Profile`,
  tabTitle: `${name}${TITLE_SEPARATOR}${SITE}`,
  siteName: SITE,
  description: `View ${name}'s drafts on the Limited Level-Ups community website`,
  image: { kind: "avatarProxy", slug },
});

export const onRequest: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  // exact host only, so <branch>.dischord.pages.dev previews still serve real content
  if (url.hostname === "dischord.pages.dev") {
    return Response.redirect(`https://limitedlevelups.com${url.pathname}${url.search}`, 302);
  }
  if (context.request.method !== "GET") return context.next();

  const lastSegment = url.pathname.split("/").pop() ?? "";
  if (url.pathname.startsWith("/api/")) return context.next();
  if (lastSegment.includes(".")) return missingFileAsNotFound(await context.next(), lastSegment);

  const userAgent = context.request.headers.get("user-agent") ?? "";
  const segments = url.pathname.split("/").filter(Boolean);
  const [route, setRows] = await Promise.all([
    resolveRoute(segments, url.searchParams, isLinkPreviewCrawler(userAgent)),
    cachedSetRows(context),
  ]);
  if (route.kind === "redirect") {
    return Response.redirect(`${url.origin}${route.location}${url.search}`, route.status);
  }
  const { meta } = route;

  const indexUrl = new URL("/index.html", url.origin);
  const indexResp = await context.env.ASSETS.fetch(indexUrl.toString());

  const ogUrl = `${url.origin}${route.canonicalPath}`;
  const isMetaCrawler = /whatsapp|facebookexternalhit/i.test(userAgent);
  const image = isMetaCrawler ? metaCrawlerImage(meta.image, url.origin) : meta.image;
  const imageUrl = await resolveImageUrl(image, url.origin, context.env.ASSETS);

  const setContent = (value: string): HTMLRewriterElementContentHandlers => ({
    element: (el) => el.setAttribute("content", value),
  });
  const setHref = (value: string): HTMLRewriterElementContentHandlers => ({
    element: (el) => el.setAttribute("href", value),
  });
  const remove: HTMLRewriterElementContentHandlers = { element: (el) => el.remove() };

  const descriptionHandler = meta.description === null ? remove : setContent(meta.description);
  const siteNameHandler = meta.siteName === null ? remove : setContent(meta.siteName);

  const headers = new Headers(indexResp.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.set("Vary", "User-Agent");
  const baseResponse = new Response(indexResp.body, { status: route.notFound ? 404 : 200, headers });

  let rewriter = new HTMLRewriter()
    .on("title", { element: (el) => el.setInnerContent(meta.tabTitle) })
    .on('link[rel="canonical"]', setHref(ogUrl))
    .on('meta[property="og:site_name"]', siteNameHandler)
    .on('meta[property="og:title"]', setContent(meta.ogTitle))
    .on('meta[name="twitter:title"]', setContent(meta.ogTitle))
    .on('meta[property="og:url"]', setContent(ogUrl))
    .on('meta[name="description"]', descriptionHandler)
    .on('meta[property="og:description"]', descriptionHandler)
    .on('meta[name="twitter:description"]', descriptionHandler);

  if (setRows) {
    rewriter = rewriter.on("head", {
      element: (el) => el.append(embeddedSetRowsScript(setRows), { html: true }),
    });
  }

  if (meta.noImagePreview) {
    rewriter = rewriter.on("head", {
      element: (el) => el.append('<meta name="robots" content="max-image-preview:none">', { html: true }),
    });
  }

  const { crawlHtml } = meta;
  if (crawlHtml) {
    const article = crawlArticle(crawlHtml);
    rewriter = rewriter.on("div#root", { element: (el) => el.setInnerContent(article, { html: true }) });
  }

  if (route.notFound) {
    rewriter = rewriter.on("head", {
      element: (el) => el.append('<meta name="robots" content="noindex">', { html: true }),
    });
  }

  const dimensionHandler = isMetaCrawler ? setContent(String(META_CRAWLER_THUMB_SIZE)) : remove;

  if (imageUrl) {
    rewriter = rewriter
      .on('meta[property="og:image"]', setContent(imageUrl))
      .on('meta[name="twitter:image"]', setContent(imageUrl))
      .on('meta[property="og:image:width"]', dimensionHandler)
      .on('meta[property="og:image:height"]', dimensionHandler)
      .on('meta[property="og:image:alt"]', setContent(meta.ogTitle));
    if (meta.largeImage) {
      rewriter = rewriter.on('meta[name="twitter:card"]', setContent("summary_large_image"));
    }
  }

  return rewriter.transform(baseResponse);
};

const missingFileAsNotFound = (response: Response, fileName: string): Response => {
  const servedSpaShell = response.headers.get("content-type")?.startsWith("text/html") ?? false;
  if (!servedSpaShell || fileName.endsWith(".html")) {
    return response;
  }
  return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
};

const isLinkPreviewCrawler = (userAgent: string): boolean =>
  /discordbot|twitterbot|slackbot|facebookexternalhit|whatsapp|telegrambot|linkedinbot|applebot/i.test(userAgent);

type RouteResolution =
  | { kind: "page"; meta: RouteMeta; canonicalPath: string; notFound: boolean }
  | { kind: "redirect"; location: string; status: 301 | 302 };

const resolved = (meta: RouteMeta, canonicalPath: string, notFound = false): RouteResolution => ({
  kind: "page",
  meta,
  canonicalPath,
  notFound,
});

const redirect = (location: string, status: 301 | 302): RouteResolution => ({ kind: "redirect", location, status });

const resolveRoute = async (
  segments: string[],
  searchParams: URLSearchParams,
  wantsCardMeta: boolean,
): Promise<RouteResolution> => {
  if (segments.length === 0) {
    return resolved({ ...HOME_META, noImagePreview: true, crawlHtml: homeCrawlHtml() }, "/");
  }
  const legacyPath = legacyRedirectPath(segments);
  if (legacyPath) {
    return redirect(legacyPath, 301);
  }
  if (!matchesAppRoute(segments)) {
    return resolved({ ...HOME_META, description: null }, `/${segments.join("/")}`, true);
  }
  const section = segments[0].toLowerCase();
  const rest = segments.slice(1);

  if (section === "player" && rest.length === 1 && rest[0].toLowerCase() === "profile") {
    return resolved(page("Your Profile", "Your decks and results on Limited Level-Ups"), "/player/profile");
  }
  if (section === "player") {
    return playerRoute(rest[0], rest[1]);
  }
  if (section === "leaderboard") {
    return leaderboardRoute(rest[0]);
  }
  if (section === "tier-list") {
    return tierListRoute(rest, wantsCardMeta);
  }
  if (section === "pods") {
    return podsRoute(rest, searchParams, wantsCardMeta);
  }
  if (section === "p0p1") {
    return p0p1Route(rest[0]);
  }
  if (section === "hall-of-fame") {
    return hallOfFameRoute(rest[0], rest[1]);
  }
  if (section === "episodes") {
    return resolved(await episodesMeta(rest), `/${segments.join("/").toLowerCase()}`);
  }
  if (section === "tools") {
    return toolsRoute(rest);
  }
  if (section === "pro-play") {
    return proPlayRoute(rest);
  }
  if (section === "daily-sealed") {
    return dailySealedRoute(rest[0]);
  }
  if (section === SET_TIER_LIST_SEGMENT && rest.length === 0) {
    const meta = { ...page("Set Tier List", SET_TIER_LIST_DESCRIPTION, SET_TIER_LIST_SHOT), largeImage: true };
    return resolved(meta, `/${SET_TIER_LIST_SEGMENT}`);
  }
  if (section === SET_TIER_LIST_SEGMENT && rest.length === 1 && rest[0].toLowerCase() === "community") {
    const meta = { ...page("Community Set Ranking", SET_RANKING_DESCRIPTION, SET_TIER_LIST_SHOT), largeImage: true };
    return resolved(meta, `/${SET_TIER_LIST_SEGMENT}/community`);
  }
  if (section === "set-of-the-year") {
    const description = `Make your personal tier list and check how the community ranked the sets of ${SET_POLL_YEAR}`;
    const tierListShot: ImageIntent = { kind: "asset", path: "/whats-new-images/set-of-the-year.webp" };
    const meta = { ...page(SET_POLL_PAGE_TITLE, description, tierListShot), ogTitle: SET_POLL_TITLE, largeImage: true };
    return resolved(meta, SET_POLL_PATH);
  }
  if (section === "wheel-of-fortune") {
    const wheelArt: ImageIntent = { kind: "asset", path: "/games/wheel-of-fortune/og-image.gif" };
    const wheelPath = ["/wheel-of-fortune", ...rest.map((part) => part.toLowerCase())].join("/");
    return resolved(page("Wheel of Fortune", "Can you guess what will wheel?", wheelArt), wheelPath);
  }
  if (section === "trophy-mage") {
    const trophyArt: ImageIntent = { kind: "asset", path: "/games/trophy-mage/og-image.gif" };
    const trophyPath = ["/trophy-mage", ...rest.map((part) => part.toLowerCase())].join("/");
    return resolved(page("Trophy Mage", "Can you guess which decks trophied?", trophyArt), trophyPath);
  }
  if (section === "wrapped") {
    return wrappedRoute(rest[0]);
  }
  if (section === "whats-new") {
    return resolved(page(WHATS_NEW_TITLE, WHATS_NEW_DESCRIPTION), "/whats-new");
  }
  if (section === "community") {
    const communityMeta = page("Community", "Learn about us, the show and the community behind it");
    return resolved({ ...communityMeta, crawlHtml: communityCrawlHtml() }, "/community");
  }
  return resolved({ ...HOME_META, description: null }, `/${section}`);
};

const legacyRedirectPath = (segments: string[]): string | null => {
  const section = segments[0].toLowerCase();
  const rest = segments.slice(1).map((segment) => segment.toLowerCase());
  if (rest.length === 0 && section === "about") {
    return "/leaderboard/about";
  }
  if (rest.length === 0 && section === "players") {
    return "/leaderboard";
  }
  if (section !== "leaderboard") {
    return null;
  }
  if (rest.length === 2 && rest[0] === "player") {
    return `/player/${rest[1]}`;
  }
  if (rest.length === 3 && rest[1] === "player") {
    return `/player/${rest[2]}/${rest[0].toUpperCase()}`;
  }
  if (rest[0] === "archetypes" || rest[1] === "archetypes") {
    return "/leaderboard";
  }
  return null;
};

const matchesAppRoute = (segments: string[]): boolean => {
  const appRoutes = [
    "/episodes",
    "/episodes/:categorySlug",
    "/episodes/:categorySlug/:episodeSlug",
    "/community",
    "/leaderboard",
    "/leaderboard/about",
    "/leaderboard/scoring-lab",
    "/leaderboard/:setCode",
    "/player/:slug",
    "/player/:slug/:setCode",
    "/player/:slug/:setCode/collection",
    "/player/:slug/:setCode/breakdown",
    "/pods/guide",
    "/pods/head-to-head",
    "/pods/head-to-head/:opponent",
    "/pods",
    "/pods/:board/data",
    "/pods/:board/data/:card",
    "/pods/:slug",
    "/pods/:slug/:who",
    "/pods/:slug/:who/:pack/:pick",
    "/tier-list",
    "/tier-list/:setCode",
    "/tier-list/:setCode/archetypes",
    "/tier-list/:setCode/archetypes/:pair",
    "/tier-list/:setCode/:card",
    "/p0p1",
    "/p0p1/:setCode",
    "/hall-of-fame",
    "/hall-of-fame/:setCode",
    "/hall-of-fame/:setCode/:view",
    "/tools",
    "/whats-new",
    "/tools/craft",
    "/tools/craft/:setCode",
    "/tools/trophy-mage",
    "/trophy-mage",
    "/trophy-mage/:play",
    "/daily-sealed",
    "/daily-sealed/:day",
    "/set-of-the-year",
    "/set-tier-list",
    "/set-tier-list/community",
    "/wheel-of-fortune",
    "/wheel-of-fortune/:play",
    "/pro-play",
    "/pro-play/:slug",
    "/pro-play/:slug/:view",
    "/banner",
    "/wrapped",
    "/wrapped/:year",
    "/wrapped/:year/:slide",
  ];
  for (const route of appRoutes) {
    const parts = route.split("/").filter(Boolean);
    const matches = parts.every((part, i) => part.startsWith(":") || part === segments[i]?.toLowerCase());
    if (matches && parts.length === segments.length) {
      return true;
    }
  }
  return false;
};

const playerRoute = async (rawSlug: string, rawSetCode: string | undefined): Promise<RouteResolution> => {
  const slug = rawSlug.toLowerCase();
  const player = await lookupPlayer(slug);
  const name = player.status === "found" ? player.name : slugToName(slug);
  if (rawSetCode?.toLowerCase() === SET_TIER_LIST_SEGMENT) {
    const meta = {
      ...playerMeta(name, slug),
      ogTitle: `${name}'s Set Tier List`,
      description: "All sets ranked",
    };
    return resolved(meta, `/player/${slug}/${SET_TIER_LIST_SEGMENT}`, player.status === "missing");
  }
  const canonicalPath = rawSetCode ? `/player/${slug}/${rawSetCode.toUpperCase()}` : `/player/${slug}`;
  return resolved(playerMeta(name, slug), canonicalPath, player.status === "missing");
};

const SET_TIER_LIST_SEGMENT = "set-tier-list";
const SET_TIER_LIST_DESCRIPTION = "Rank every Magic set and compare your list with the community";
const SET_RANKING_DESCRIPTION = "Every Magic set ranked by the community";
const SET_TIER_LIST_SHOT: ImageIntent = { kind: "asset", path: "/whats-new-images/set-tier-list-community.webp" };

const LEADERBOARD_SUBPAGES: Record<string, RouteMeta> = {
  about: page("About", "Learn how the community leaderboard works"),
  "scoring-lab": page("Scoring Lab", "Compare proposed Leaderboard scoring changes on live data"),
};

const leaderboardRoute = async (rawCode: string | undefined): Promise<RouteResolution> => {
  if (rawCode === undefined) {
    return resolved(page("Leaderboard", LEADERBOARD_DESCRIPTION), "/leaderboard");
  }
  const subpage = LEADERBOARD_SUBPAGES[rawCode.toLowerCase()];
  if (subpage) {
    return resolved(subpage, `/leaderboard/${rawCode.toLowerCase()}`);
  }
  const setCode = rawCode.toUpperCase();
  const sets = await fetchSets();
  if (sets?.some((set) => set.is_active && set.code === setCode)) {
    return redirect("/leaderboard", 302);
  }
  // CUBE is a word, not an acronym, and its boards are virtual CUBE-<SET|VARIANT> codes; render
  // "Cube" / "Cube SOS" / the cube's own name, resolving the symbol from the base CUBE set.
  const baseCode = setCode.startsWith("CUBE-") ? "CUBE" : setCode;
  const variant = cubeVariantForBoard(setCode);
  const label =
    setCode === "CUBE"
      ? "Cube"
      : variant
        ? variant.name
        : setCode.startsWith("CUBE-")
          ? `Cube ${setCode.slice("CUBE-".length)}`
          : setCode;
  const setName = variant?.name ?? setNameFor(sets, baseCode);
  const meta = page(`${label} Leaderboard`, `Check ${setName} ranks and trophies on the leaderboard`, {
    kind: "setSymbol",
    code: baseCode,
  });
  const boardExists = await leaderboardBoardExists(setCode, sets);
  return resolved(meta, `/leaderboard/${setCode}`, boardExists === false);
};

const tierListRoute = async (rest: string[], wantsCardMeta: boolean): Promise<RouteResolution> => {
  const [rawCode, , rawPair] = rest;
  if (rawCode === undefined) {
    return resolved(page("Tier List", "Check updated Set Review grades for every set"), "/tier-list");
  }
  const setCode = rawCode.toUpperCase();
  const setName = setNameFor(await fetchSets(), setCode);
  const symbol: ImageIntent = { kind: "setSymbol", code: setCode };
  const notFound = !hasTierList(setCode);
  const cardPath = rest.length === 2 && rest[1].toLowerCase() !== "archetypes";
  if (cardPath) {
    const slug = rest[1].toLowerCase();
    const cardMeta = wantsCardMeta ? await tierCardMeta(setCode, slug) : null;
    const setMeta = page(`${setCode} Tier List`, `Check updated Set Review grades for ${setName}`, symbol);
    return resolved(cardMeta ?? setMeta, `/tier-list/${setCode}/${slug}`, notFound);
  }
  if (rest.length > 1 && !cardPath && skeletonsFor(setCode).length > 0) {
    const archetypesPath = `/tier-list/${setCode}/archetypes`;
    const description = `Check the cards at the core of every color pair in ${setName}`;
    return resolved(
      page(`${setCode} Archetype Skeletons`, description, symbol),
      rawPair ? `${archetypesPath}/${rawPair.toLowerCase()}` : archetypesPath,
      notFound,
    );
  }
  return resolved(
    page(`${setCode} Tier List`, `Check updated Set Review grades for ${setName}`, symbol),
    `/tier-list/${setCode}`,
    notFound,
  );
};

type TierListRating = { name: string; tier: string; trend?: number | null; trend_from?: string | null; url: string };

const tierCardMeta = async (setCode: string, slug: string): Promise<RouteMeta | null> => {
  const uid = TIER_LIST_UIDS[setCode];
  if (!uid) {
    return null;
  }
  const sixHours = 6 * 60 * 60;
  try {
    const resp = await fetch(`https://www.17lands.com/data/tier_list/${uid}`, {
      headers: { accept: "application/json" },
      cf: { cacheTtl: sixHours, cacheEverything: true },
    });
    if (!resp.ok) {
      return null;
    }
    const payload = (await resp.json()) as { ratings?: TierListRating[] };
    for (const card of payload.ratings ?? []) {
      if (cardSlug(card.name) === slug) {
        const gap = "\u00a0\u00a0";
        const grade = card.trend && card.trend_from ? `${card.trend_from}${gap}→${gap}${card.tier}` : card.tier;
        return page(card.name, `Set Review Grade: ${grade}`, { kind: "url", url: scryfallWebp(card.url, "display") });
      }
    }
  } catch {
    return null;
  }
  return null;
};

const podsRoute = async (
  rest: string[],
  searchParams: URLSearchParams,
  wantsCardMeta: boolean,
): Promise<RouteResolution> => {
  const [first, second, third] = rest;
  if (first === undefined) {
    return resolved(podCrawlMeta(POD_DRAFTS_TITLE, POD_DRAFTS_DESCRIPTION, POD_DRAFTS_SEARCH_TITLE), "/pods");
  }
  if (second?.toLowerCase() === "data" && rest.length <= 3) {
    const requestedSeason = wantsCardMeta ? searchParams.get(POD_SEASON_PARAM) : null;
    return podCardDataRoute(first.toUpperCase(), third, requestedSeason, wantsCardMeta);
  }
  if (rest.length === 1 && first.toLowerCase() === "guide") {
    return resolved(podCrawlMeta(POD_GUIDE_TITLE, POD_GUIDE_DESCRIPTION, POD_GUIDE_SEARCH_TITLE), "/pods/guide");
  }
  if (first.toLowerCase() === "head-to-head" && rest.length <= 2) {
    const path = second ? podHeadToHeadPath(second.toLowerCase()) : POD_HEAD_TO_HEAD_PATH;
    return resolved(podCrawlMeta(POD_HEAD_TO_HEAD_TITLE, POD_HEAD_TO_HEAD_DESCRIPTION), path);
  }
  return podSlugRoute(first, rest.slice(1), searchParams.get("deck"));
};

const podCrawlMeta = (title: string, description: string, searchTitle: string = title): RouteMeta => ({
  ...page(searchTitle, description),
  ogTitle: title,
  crawlHtml: podCrawlHtml(searchTitle),
});

const podCardDataRoute = async (
  board: string,
  card: string | undefined,
  requestedSeason: string | null,
  wantsCardMeta: boolean,
): Promise<RouteResolution> => {
  const label = cardDataLabel(board);
  const boardPath = `/pods/${board}/data`;
  const cardPath = card ? `${boardPath}/${card}` : boardPath;
  const season = requestedSeason && (await boardHasSeason(board, requestedSeason)) ? requestedSeason : null;
  const canonicalPath = season ? `${cardPath}?${POD_SEASON_PARAM}=${encodeURIComponent(season)}` : cardPath;
  const boardTitle = season ? `${label} Cube Card Data: ${season} Season` : `${label} Cube Card Data`;
  const boardMeta = page(boardTitle, `Card stats from every ${label} Cube pod draft`);
  const cardMeta = card && wantsCardMeta ? await podCardMeta(board, label, card.toLowerCase(), season) : null;
  return resolved(cardMeta ?? boardMeta, canonicalPath, !hasCardData(board));
};

const boardHasSeason = async (board: string, season: string): Promise<boolean> => {
  const query = `public_pod_card_stats?select=season&set_code=eq.${queryValue(board)}&season=eq.${queryValue(season)}`;
  const rows = await viewRows<{ season: string }>(`${query}&limit=1`);
  return (rows ?? []).length > 0;
};

const podCardMeta = async (
  board: string,
  label: string,
  slug: string,
  season: string | null,
): Promise<RouteMeta | null> => {
  const namePattern = queryValue(slug.replace(/-/g, "*"));
  const query = `public_pod_card_stats?select=*&set_code=eq.${queryValue(board)}&card_name=ilike.${namePattern}`;
  const rows = await viewRows<PodCardStatRow>(query);
  const matching = (rows ?? []).filter((row) => cardSlug(row.card_name) === slug && (!season || row.season === season));
  const [card] = aggregatePodCards(matching);
  if (!card || (card.ata === null && card.winRate === null)) {
    return null;
  }
  const stats: string[] = [];
  if (card.ata !== null) {
    stats.push(`ATA ${card.ata.toFixed(2)}`);
  }
  if (card.winRate !== null) {
    stats.push(`GP WR ${(card.winRate * 100).toFixed(1)}% over ${card.gamesPlayed} games`);
  }
  const image = await scryfallImageUrl(card.name, card.set);
  const title = season ? `${card.name}: ${season} Season` : card.name;
  return page(title, `${label} Cube ${stats.join(", ")}`, image ? { kind: "url", url: image } : null);
};

type ScryfallCard = { image_uris?: { display?: string }; card_faces?: { image_uris?: { display?: string } }[] };

const scryfallImageUrl = async (name: string, set: string | null): Promise<string | null> => {
  const printing = set ? `&set=${encodeURIComponent(set)}` : "";
  try {
    const resp = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}${printing}`, {
      headers: { accept: "application/json", "user-agent": "LimitedLevelUps/1.0" },
      cf: { cacheTtl: 604800, cacheEverything: true },
    });
    if (!resp.ok) {
      return null;
    }
    const card = (await resp.json()) as ScryfallCard;
    return card.image_uris?.display ?? card.card_faces?.[0]?.image_uris?.display ?? null;
  } catch {
    return null;
  }
};

const podSlugRoute = async (rawSlug: string, tail: string[], deckOwner: string | null): Promise<RouteResolution> => {
  const practice = practiceBoard(rawSlug);
  if (practice && tail.length === 0) {
    return resolved(practiceBoardMeta(practice), `/pods/${practice.code}`);
  }
  const code = rawSlug.toUpperCase();
  const split = rawSlug.lastIndexOf("-");
  const boardQuery = (setCode: string) =>
    `public_pod_draft_events?select=set_code,format_label&set_code=ilike.${queryValue(setCode)}`;
  const eventFields = [
    "event_id",
    "slug",
    "name",
    "set_code",
    "event_date",
    "format_label",
    "total_rounds",
    "participant_count",
    "is_team_draft",
    "is_finalized",
    "champion_player_slug",
    "champion_display_name",
    "champion_record",
  ].join(",");
  const [sets, boards, events, windowBoards] = await Promise.all([
    fetchSets(),
    viewRows<PodBoardRow>(`${boardQuery(rawSlug)}&order=format_label.nullslast&limit=1`),
    viewRows<PodEventRow>(`public_pod_draft_events?select=${eventFields}&slug=ilike.${queryValue(rawSlug)}&limit=1`),
    split > 0 ? viewRows<PodBoardRow>(`${boardQuery(rawSlug.slice(0, split))}&limit=1`) : [],
  ]);
  const meta = podSlugMeta(rawSlug, sets, boards?.[0]?.format_label ?? null);
  const event = events?.[0];
  if (tail.length > 0) {
    return resolved(meta, `/pods/${event?.slug ?? rawSlug}/${tail.join("/")}`, events !== null && !event);
  }
  if (event && deckOwner) {
    const deckQuery = new URLSearchParams({ player: deckOwner, deck: deckOwner, view: "pool" });
    return resolved(await podDeckMeta(event, deckOwner), `/pods/${event.slug}?${deckQuery}`);
  }

  const seasons = podSeasons((sets ?? []).map(toSetSummary));
  const season = seasons.find((s) => s.code === code);
  if (season) {
    return resolved(meta, `/pods/${season.code}`);
  }
  if (boards?.[0]) {
    return resolved(meta, `/pods/${boards[0].set_code}`);
  }
  const windowSeasonCode = rawSlug.slice(split + 1).toUpperCase();
  if (windowBoards?.[0] && seasons.some((s) => s.code === windowSeasonCode)) {
    return resolved(meta, `/pods/${rawSlug.toLowerCase()}`);
  }
  if (event) {
    return resolved({ ...meta, crawlHtml: podEventCrawlHtml(podEventSummary(event, sets)) }, `/pods/${event.slug}`);
  }
  const lookupFailed = sets === null || boards === null || events === null || windowBoards === null;
  return resolved(meta, `/pods/${rawSlug}`, !lookupFailed);
};

type PodEventRow = {
  event_id: string;
  slug: string;
  name: string;
  set_code: string;
  event_date: string;
  format_label: string | null;
  total_rounds: number;
  participant_count: number;
  is_team_draft: boolean;
  is_finalized: boolean;
  champion_player_slug: string | null;
  champion_display_name: string | null;
  champion_record: string | null;
};

type PodDeckOwnerRow = { display_name: string; player_display_name: string | null; player_slug: string | null };

const podDeckMeta = async (event: PodEventRow, deckOwner: string): Promise<RouteMeta> => {
  const rows = await viewRows<PodDeckOwnerRow>(
    `public_pod_draft_event_participants?select=display_name,player_display_name,player_slug` +
      `&event_id=eq.${queryValue(event.event_id)}`,
  );
  const owner = findDeckOwner(rows ?? [], deckOwner);
  const name = owner ? seatDiscordName(owner) : deckOwner;
  const avatar: ImageIntent = owner?.player_slug ? { kind: "avatarProxy", slug: owner.player_slug } : null;
  return page(`${name}'s Deck`, event.name, avatar);
};

const findDeckOwner = (rows: PodDeckOwnerRow[], deckOwner: string): PodDeckOwnerRow | undefined => {
  const wanted = deckOwner.toLowerCase();
  for (const row of rows) {
    if (seatDiscordName(row).toLowerCase() === wanted || row.display_name.toLowerCase() === wanted) {
      return row;
    }
  }
  return undefined;
};

const seatDiscordName = (row: PodDeckOwnerRow): string =>
  podDiscordName({ playerDisplayName: row.player_display_name, displayName: row.display_name });

const podEventSummary = (event: PodEventRow, sets: SetRow[] | null): PodEventSummary => {
  const setName = sets?.find((set) => set.code === event.set_code)?.name;
  const date = new Date(`${event.event_date}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return {
    name: event.name,
    formatName: event.format_label ?? setName ?? event.set_code,
    date,
    playerCount: event.participant_count,
    rounds: event.total_rounds,
    isTeamDraft: event.is_team_draft,
    championName: event.is_finalized ? event.champion_display_name : null,
    championSlug: event.is_finalized ? event.champion_player_slug : null,
    championRecord: event.champion_record,
  };
};

const practiceBoardMeta = (board: PodPracticeBoard): RouteMeta =>
  page(`${board.label} Pod Drafts`, `${board.setCodes.join(" + ")} practice pod standings`, {
    kind: "setSymbol",
    code: board.code,
  });

const podSlugMeta = (rawSlug: string, sets: SetRow[] | null, formatLabel: string | null): RouteMeta => {
  const code = rawSlug.toUpperCase();
  const set = sets?.find((s) => s.code === code);
  if (set) {
    return page(`${code} Pod Drafts`, `${set.name} pod draft results and standings`, { kind: "setSymbol", code });
  }
  // Pod-only custom formats never reach public_sets; their display name lives on the pod events
  if (formatLabel) {
    return page(`${code} Pod Drafts`, `${formatLabel} pod draft results and standings`, { kind: "setSymbol", code });
  }
  const setCodes = new Set((sets ?? []).map((s) => s.code));
  return page(titleCaseSlug(rawSlug, setCodes), "Check seats, logs & replays for this pod draft");
};

const p0p1Route = (rawCode: string | undefined): RouteResolution => {
  const now = Date.now();
  if (rawCode === undefined) {
    return resolved(p0p1Meta(resolveFeaturedContest(now), now), "/p0p1");
  }
  const contest = resolveContestByCode(rawCode, now);
  const hidden = contest === null || (contest.status === "pre" && !contest.comingSoon);
  return resolved(p0p1Meta(contest, now), `/p0p1/${rawCode.toLowerCase()}`, hidden);
};

const hallOfFameRoute = async (rawCode: string | undefined, view: string | undefined): Promise<RouteResolution> => {
  if (rawCode === undefined) {
    const index = page("Set Champions", "Every Set Championship winner and Top 8");
    return resolved({ ...index, noImagePreview: true }, "/hall-of-fame");
  }
  const code = rawCode.toUpperCase();
  const tab = view?.toLowerCase();
  const knownTab = tab === undefined || tab === "bracket" || tab === "top-8" || /^pod-\d+$/.test(tab);
  const canonicalPath = tab ? `/hall-of-fame/${code}/${tab}` : `/hall-of-fame/${code}`;
  const championshipFilter = queryValue(JSON.stringify([{ role: "championship", glyph: code }]));
  const [sets, events, calendar] = await Promise.all([
    fetchSets(),
    viewRows<ChampionshipEventRow>(
      `public_pod_draft_events?select=is_finalized,champion_display_name&set_code=eq.${queryValue(code)}` +
        "&name=ilike.*championship*&name=not.ilike.*pod*&order=event_time.desc&limit=1",
    ),
    viewRows<{ day: string }>(`public_pod_calendar?select=day&entries=cs.${championshipFilter}&limit=1`),
  ]);
  const setName = sets?.find((set) => set.code === code)?.name ?? null;
  const event = events?.[0];
  const day = calendar?.[0]?.day ?? null;
  const exists = setName !== null && (event !== undefined || day !== null);
  const lookupFailed = sets === null || events === null || calendar === null;
  const meta = page(`${code} Set Championship`, setName ? championshipDescription(setName, event, day) : null, {
    kind: "setSymbol",
    code,
  });
  return resolved(meta, canonicalPath, !knownTab || (!exists && !lookupFailed));
};

type ChampionshipEventRow = { is_finalized: boolean; champion_display_name: string | null };

const championshipDescription = (
  setName: string,
  event: ChampionshipEventRow | undefined,
  day: string | null,
): string => {
  if (event?.is_finalized && event.champion_display_name) {
    return `${stripDiscriminator(event.champion_display_name)} is ${setName} Set Champion`;
  }
  const date = day ? ` on ${formatMonthDay(day)}` : "";
  return `See who qualifies for the ${setName} Set Championship${date}`;
};

const formatMonthDay = (day: string): string =>
  new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

const episodesMeta = async (rest: string[]): Promise<RouteMeta> => {
  const slug = rest[0];
  if (!slug) {
    return page("Episodes", "Check out the latest episodes, or search the archive");
  }
  if (slug === "transcripts") {
    if (!rest[1]) {
      return {
        ogTitle: "Episode Transcripts",
        tabTitle: `Transcripts${TITLE_SEPARATOR}${SITE}`,
        siteName: SITE,
        description: "Read the episode library",
        image: null,
      };
    }
    const base = await episodeSlugMeta(rest[1]);
    if (base) {
      return { ...base, description: TRANSCRIPT_READ_DESCRIPTION };
    }
    return page(titleCaseSlug(rest[1], new Set()), TRANSCRIPT_READ_DESCRIPTION);
  }
  if (rest[1]) {
    const meta = await episodeSlugMeta(rest[1]);
    return meta ?? page(titleCaseSlug(rest[1], new Set()), EPISODE_WATCH_FALLBACK);
  }
  if (slug === "shorts") {
    return page("Shorts", "Quick limited tips and highlights in under two minutes");
  }
  if (slug === "audio") {
    return page("Audio", "Listen to the podcast archive");
  }
  const category = categoryFromSlug(slug);
  if (category) {
    return page(`${category} Episodes`, EPISODE_CATEGORY_DESCRIPTIONS[category]);
  }
  const setCode = slug.toUpperCase();
  const setName = await fetchEpisodeSetName(setCode);
  if (setName) {
    return page(`${setCode} Episodes`, `Episodes, set reviews and draft guides for ${setName}`, {
      kind: "setSymbol",
      code: setCode,
    });
  }
  const episodeMeta = await episodeSlugMeta(slug);
  return episodeMeta ?? page(titleCaseSlug(slug, new Set()), EPISODE_WATCH_FALLBACK);
};

// Untapped's value; a small declared square makes WhatsApp render the compact thumbnail instead of a full-bleed square
const META_CRAWLER_THUMB_SIZE = 245;

// Meta crawlers (WhatsApp, FB) flatten transparency to white and lose white-on-transparent set symbols; serve the opaque logo, keep opaque avatars
const metaCrawlerImage = (image: ImageIntent, origin: string): ImageIntent => {
  if (image !== null && (image.kind === "url" || image.kind === "avatarProxy")) return image;
  return { kind: "url", url: `${origin}/llu-logo.png` };
};

const resolveImageUrl = async (image: ImageIntent, origin: string, assets: Fetcher): Promise<string | null> => {
  if (image === null) return null;
  if (image.kind === "url") return image.url;
  if (image.kind === "avatarProxy") return `${origin}/api/avatar/${encodeURIComponent(image.slug)}.png`;
  if (image.kind === "asset") return `${origin}${image.path}`;
  const candidate = `${origin}/set-symbols/${image.code.toLowerCase()}.png`;
  try {
    const resp = await assets.fetch(candidate);
    return resp.ok ? candidate : null;
  } catch {
    return null;
  }
};

type PodBoardRow = { set_code: string; format_label: string | null };

type PlayerLookup = { status: "found"; name: string } | { status: "missing" } | { status: "failed" };

const lookupPlayer = async (slug: string): Promise<PlayerLookup> => {
  const results = await Promise.all(
    IDENTITY_VIEWS.map((view) =>
      viewRows<{ display_name: string | null }>(`${view}?slug=eq.${queryValue(slug)}&select=display_name&limit=1`),
    ),
  );
  for (const rows of results) {
    if (rows?.[0]) {
      return { status: "found", name: rows[0].display_name ?? slugToName(slug) };
    }
  }
  return results.includes(null) ? { status: "failed" } : { status: "missing" };
};

const leaderboardBoardExists = async (setCode: string, sets: SetRow[] | null): Promise<boolean | null> => {
  if (setCode === CUBE_LIFETIME || isMtgoFlashbackCode(setCode) || cubeForBoard(setCode)) {
    return true;
  }
  if (sets === null) {
    return null;
  }
  if (sets.some((set) => set.code === setCode)) {
    return true;
  }
  if (!isCubeSeasonCode(setCode)) {
    return false;
  }
  const rows = await viewRows<{ set_code: string }>(
    `public_cube_seasons?set_code=eq.${queryValue(setCode)}&select=set_code&limit=1`,
  );
  return rows === null ? null : rows.length > 0;
};

const proPlayRoute = (rest: string[]): RouteResolution => {
  const canonicalPath = ["/pro-play", ...rest].join("/").toLowerCase();
  const event = Object.values(FANTASY_EVENTS).find((entry) => entry.slug === rest[0]?.toLowerCase());
  if (!event) {
    return resolved(page("Pro Play", "Fantasy Magic and past Pro Tour results"), canonicalPath);
  }
  const image: ImageIntent = event.crest ? { kind: "asset", path: event.crest } : null;
  const premise = "Put together a team of four Pro Players and score points every time they win a match!";
  const played = `${event.city} ${formatEventDays(event, true)}`;
  const meta: RouteMeta = {
    ogTitle: event.replayOnly ? event.name.replace(/^Magic /, "") : `${event.shortName} Fantasy Magic`,
    tabTitle: `${proPlayTabLabel(event)}${TITLE_SEPARATOR}${SITE}`,
    siteName: SITE,
    description: event.replayOnly ? `Results and player stats from this event, played in ${played}` : premise,
    image,
  };
  return resolved(meta, canonicalPath);
};

const toolsRoute = async (rest: string[]): Promise<RouteResolution> => {
  if (rest.length === 0) {
    return resolved(page("Tools", "Community tools for MTG limited players"), "/tools");
  }
  if (rest[0] === "trophy-mage") {
    return redirect("/trophy-mage", 301);
  }
  const craftDescription = "Importable Decklists for Bulk Crafting";
  const craftImage: ImageIntent = { kind: "asset", path: "/wildcards/mythic-card.png" };
  const rawCode = rest[1];
  if (rawCode === undefined) {
    return resolved(page("Bulk Crafting", craftDescription, craftImage), "/tools/craft");
  }
  const setCode = rawCode.toUpperCase();
  const setName = P0P1_CONTESTS[setCode]?.name ?? setNameFor(await fetchSets(), setCode);
  const meta: RouteMeta = {
    ...page(`${setName} - Craft Tool`, craftDescription, craftImage),
    tabTitle: `${setCode} Bulk Crafting${TITLE_SEPARATOR}${SITE}`,
  };
  return resolved(meta, `/tools/craft/${setCode}`);
};

const wrappedRoute = (rawYear: string | undefined): RouteResolution => {
  const requested = rawYear && WRAPPED_YEAR_SEGMENT.test(rawYear) ? Number(rawYear) : WRAPPED_YEAR;
  const year = requested >= FIRST_WRAPPED_YEAR && requested <= WRAPPED_YEAR ? requested : WRAPPED_YEAR;
  const meta = page(`${year} Wrapped`, WRAPPED_DESCRIPTION, { kind: "asset", path: WRAPPED_OG_IMAGE });
  return resolved({ ...meta, tabTitle: `${year}${TITLE_SEPARATOR}${SITE}` }, `/wrapped/${year}`);
};

const WRAPPED_YEAR_SEGMENT = /^\d{4}$/;

const WRAPPED_OG_IMAGE = "/wrapped/og-image.jpg?v=6";

const WRAPPED_DESCRIPTION = "Review your entire year of Limited events!";

const DAILY_SEALED_DAY = /^\d{4}-\d{2}-\d{2}$/;

const dailySealedRoute = async (rawDay: string | undefined): Promise<RouteResolution> => {
  const day = rawDay && DAILY_SEALED_DAY.test(rawDay) ? rawDay : null;
  const filter = day ? `day=eq.${day}` : "order=day.desc&limit=1";
  const pools = await viewRows<{ day: string; set_code: string; pool_number: number }>(
    `public_daily_sealed_pools?select=day,set_code,pool_number&${filter}`,
  );
  const pool = pools?.[0];
  const path = day ? `/daily-sealed/${day}` : "/daily-sealed";
  if (!pool) {
    return resolved(page("Daily Sealed", DAILY_SEALED_DESCRIPTION), path, rawDay !== undefined);
  }
  const setName = setNameFor(await fetchSets(), pool.set_code);
  const symbol: ImageIntent = { kind: "setSymbol", code: pool.set_code };
  return resolved(page(`Daily Sealed: ${setName} Pool #${pool.pool_number}`, DAILY_SEALED_DESCRIPTION, symbol), path);
};

const DAILY_SEALED_DESCRIPTION = "Build from the same Sealed pool and see what the community picked each day";

const setNameFor = (sets: SetRow[] | null, code: string): string =>
  sets?.find((set) => set.code === code)?.name ?? TIER_LIST_PREVIEW_SETS[code]?.name ?? mtgoSetName(code);

const fetchSets = (): Promise<SetRow[] | null> => viewRows<SetRow>(SET_ROWS_QUERY);

const viewRows = <T>(query: string): Promise<T[] | null> => restRows<T>(query, META_CACHE_TTL);

const queryValue = (segment: string): string => {
  try {
    return encodeURIComponent(decodeURIComponent(segment));
  } catch {
    return encodeURIComponent(segment);
  }
};
