import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fetchCardStatsFile } from "./src/data/cardStats";
import { fetchSetCardPool, isSetCode, normalizeScryfallQuery, searchSetCardNames } from "./src/data/setCardPool";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    base: "/",
    define: {
      __BUILD_ID__: JSON.stringify(String(Date.now())),
    },
    plugins: [
      react(),
      routePreloadPlugin(),
      youtubeDevApi(env.YOUTUBE_API_KEY),
      cardImagesDevApi(),
      cardStatsDevApi(),
      setCardsDevApi(),
      cardSearchDevApi(),
      imageCacheDevApi(),
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes("node_modules/@supabase")) {
              return "vendor-supabase";
            }
            if (id.includes("node_modules/@tanstack") || id.includes("node_modules/idb-keyval")) {
              return "vendor-query";
            }
            if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) {
              return "vendor-react";
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/api/card-art": {
          target: "https://cards.17landscapes.com",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/card-art/, ""),
        },
        "/api/tier-list": {
          target: "https://limitedlevelups.com",
          changeOrigin: true,
        },
      },
      allowedHosts: [".ngrok-free.dev", ".ngrok-free.app", ".trycloudflare.com"]
    },
  };
});

const ROUTE_PAGES: Array<[string, string]> = [
  ["^/player/", "PlayerPage"],
  ["^/tier-list(/|$)", "TierListPage"],
  ["^/pods(/|$)", "PodDraftsPage"],
  ["^/daily-sealed(/|$)", "DailySealedPage"],
  ["^/wrapped(/|$)", "WrappedPage"],
  ["^/episodes(/|$)", "EpisodesPage"],
  ["^/tools(/|$)", "ToolsPage"],
  ["^/p0p1(/|$)", "P0P1Page"],
  ["^/community$", "CommunityPage"],
];

function routePreloadPlugin(): Plugin {
  return {
    name: "route-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        const bundle = context.bundle;
        if (!bundle) {
          return html;
        }
        const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
        const entry = chunks.find((chunk) => chunk.isEntry);
        const alreadyLoaded = new Set<string>();
        const collect = (fileName: string, into: Set<string>) => {
          const chunk = bundle[fileName];
          if (into.has(fileName) || chunk?.type !== "chunk") {
            return;
          }
          into.add(fileName);
          chunk.imports.forEach((name) => collect(name, into));
        };
        if (entry) {
          collect(entry.fileName, alreadyLoaded);
        }
        const table: Array<[string, string[]]> = [];
        for (const [pattern, page] of ROUTE_PAGES) {
          const chunk = chunks.find((item) => item.facadeModuleId?.endsWith(`/pages/${page}.tsx`));
          if (!chunk) {
            continue;
          }
          const files = new Set<string>();
          collect(chunk.fileName, files);
          table.push([pattern, [...files].filter((file) => !alreadyLoaded.has(file))]);
        }
        const script = `(function(){var t=${JSON.stringify(table)};var p=location.pathname;t.forEach(function(r){if(new RegExp(r[0]).test(p)){r[1].forEach(function(f){var l=document.createElement("link");l.rel="modulepreload";l.href="/"+f;document.head.appendChild(l)})}})})()`;
        return [{ tag: "script", children: script, injectTo: "head-prepend" }];
      },
    },
  };
}

// Dev stand-in for functions/api/card-stats: local override, baked file, ?bake=1 live build, else production
function cardStatsDevApi(): Plugin {
  return {
    name: "card-stats-dev-api",
    configureServer(server) {
      server.middlewares.use("/api/card-stats", async (req, res) => {
        res.setHeader("content-type", "application/json");
        const url = new URL(req.url ?? "", "http://localhost");
        const setCode = url.pathname.replace(/^\//, "").toUpperCase();
        const bake = url.searchParams.has("bake");
        try {
          const fileName = `${setCode.toLowerCase()}.json`;
          const localOverride = await readFile(path.resolve(__dirname, `../cache/card-stats/${fileName}`), "utf8")
            .catch(() => null);
          const baked = await readFile(path.resolve(__dirname, `public/card-stats/${fileName}`), "utf8").catch(() => null);
          if (localOverride ?? baked) {
            res.end(localOverride ?? baked);
            return;
          }
          if (bake) {
            res.end(JSON.stringify(await fetchCardStatsFile(setCode, null)));
            return;
          }
          const production = await fetch(`https://limitedlevelups.com/api/card-stats/${setCode}`);
          res.statusCode = production.status;
          res.end(await production.text());
        } catch {
          res.statusCode = 502;
          res.end("{}");
        }
      });
    },
  };
}

function setCardsDevApi(): Plugin {
  const cached = new Map<string, string>();
  return {
    name: "set-cards-dev-api",
    configureServer(server) {
      server.middlewares.use("/api/set-cards", async (req, res) => {
        res.setHeader("content-type", "application/json");
        const setCode = new URL(req.url ?? "", "http://localhost").pathname.replace(/^\//, "").toUpperCase();
        if (!isSetCode(setCode)) {
          res.statusCode = 400;
          res.end("{}");
          return;
        }
        try {
          const body = cached.get(setCode) ?? JSON.stringify(await fetchSetCardPool(setCode));
          cached.set(setCode, body);
          res.end(body);
        } catch {
          res.statusCode = 502;
          res.end("{}");
        }
      });
    },
  };
}

function cardSearchDevApi(): Plugin {
  const cached = new Map<string, string>();
  return {
    name: "card-search-dev-api",
    configureServer(server) {
      server.middlewares.use("/api/card-search", async (req, res) => {
        res.setHeader("content-type", "application/json");
        const url = new URL(req.url ?? "", "http://localhost");
        const setCode = url.pathname.replace(/^\//, "").toUpperCase();
        const query = normalizeScryfallQuery(url.searchParams.get("q") ?? "");
        if (!isSetCode(setCode) || !query) {
          res.statusCode = 400;
          res.end("[]");
          return;
        }
        const key = `${setCode}|${query.toLowerCase()}`;
        try {
          const body = cached.get(key) ?? JSON.stringify(await searchSetCardNames(setCode, query));
          cached.set(key, body);
          res.end(body);
        } catch {
          res.statusCode = 502;
          res.end("[]");
        }
      });
    },
  };
}

// Dev-only stand-in for functions/api/card-images.ts, which serves the same map in production (mirrors
// that logic, the same way the youtube dev/prod endpoints do).
const CHUNK = 75;
const COLLECTION_URL = "https://api.scryfall.com/cards/collection";

function cardImagesDevApi(): Plugin {
  return {
    name: "card-images-dev-api",
    configureServer(server) {
      server.middlewares.use("/api/card-images", async (req, res) => {
        res.setHeader("content-type", "application/json");
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("{}");
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk as Buffer);
          }
          const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
          res.end(JSON.stringify(await resolveCardImagesCached(body)));
        } catch {
          res.statusCode = 502;
          res.end("{}");
        }
      });
    },
  };
}

function frontFaceName(name: string): string {
  const separator = name.indexOf("//");
  return (separator === -1 ? name : name.slice(0, separator)).trim();
}

async function fetchChunkWithRetry(chunk: { name: string; set: string }[], attempt = 0): Promise<Response> {
  try {
    const res = await fetch(COLLECTION_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "LimitedLevelUps/1.0" },
      body: JSON.stringify({ identifiers: chunk }),
    });
    if (res.status === 429 && attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      return fetchChunkWithRetry(chunk, attempt + 1);
    }
    return res;
  } catch (error) {
    if (attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      return fetchChunkWithRetry(chunk, attempt + 1);
    }
    throw error;
  }
}

async function resolveCardImages(body: {
  identifiers?: { name?: unknown; set?: unknown }[];
}): Promise<{ images: Record<string, string>; layouts: Record<string, string> }> {
  const byKey = new Map<string, { name: string; set: string }>();
  for (const item of Array.isArray(body?.identifiers) ? body.identifiers : []) {
    if (typeof item?.name !== "string" || typeof item?.set !== "string") {
      continue;
    }
    const name = frontFaceName(item.name);
    const set = item.set.toLowerCase();
    byKey.set(`${set}|${name.toLowerCase()}`, { name, set });
  }
  const identifiers = Array.from(byKey.values());
  const images: Record<string, string> = {};
  const layouts: Record<string, string> = {};
  for (let i = 0; i < identifiers.length; i += CHUNK) {
    const res = await fetchChunkWithRetry(identifiers.slice(i, i + CHUNK));
    if (!res.ok) {
      continue;
    }
    const page = (await res.json()) as { data?: any[] };
    for (const card of page.data ?? []) {
      const key = `${card.set.toLowerCase()}|${frontFaceName(card.name).toLowerCase()}`;
      const image = card.image_uris?.grid ?? card.card_faces?.[0]?.image_uris?.grid ?? null;
      if (image) {
        images[key] = image;
      }
      if (card.layout) {
        layouts[key] = card.layout;
      }
    }
  }
  return { images, layouts };
}

const IMAGE_CACHE_DIR = path.resolve(__dirname, "../review/.image-cache");
const CARD_IMAGES_CACHE = path.join(IMAGE_CACHE_DIR, "card-images.json");
const CACHED_IMAGE_HOSTS = ["cards.scryfall.io", "api.scryfall.com", "cdn.discordapp.com", "media.discordapp.net"];

async function resolveCardImagesCached(body: { identifiers?: { name?: unknown; set?: unknown }[] }) {
  const known: Record<string, string> = JSON.parse((await readFile(CARD_IMAGES_CACHE, "utf8").catch(() => "{}")) || "{}");
  const missing: { name: string; set: string }[] = [];
  const images: Record<string, string> = {};
  const layouts: Record<string, string> = {};
  for (const item of Array.isArray(body?.identifiers) ? body.identifiers : []) {
    if (typeof item?.name !== "string" || typeof item?.set !== "string") {
      continue;
    }
    const key = `${item.set.toLowerCase()}|${frontFaceName(item.name).toLowerCase()}`;
    const layout = known[`${LAYOUT_PREFIX}${key}`];
    if (known[key] && layout) {
      images[key] = known[key];
      layouts[key] = layout;
    } else {
      missing.push({ name: item.name, set: item.set });
    }
  }
  if (missing.length > 0) {
    const fetched = await resolveCardImages({ identifiers: missing });
    Object.assign(images, fetched.images);
    Object.assign(layouts, fetched.layouts);
    const fetchedLayouts = Object.entries(fetched.layouts).map(([key, layout]) => [`${LAYOUT_PREFIX}${key}`, layout]);
    await mkdir(IMAGE_CACHE_DIR, { recursive: true });
    await writeFile(
      CARD_IMAGES_CACHE,
      JSON.stringify({ ...known, ...fetched.images, ...Object.fromEntries(fetchedLayouts) }),
    );
  }
  return { images, layouts };
}

const LAYOUT_PREFIX = "layout|";

function imageCacheDevApi(): Plugin {
  return {
    name: "image-cache-dev-api",
    configureServer(server) {
      server.middlewares.use("/__image", async (req, res) => {
        const upstream = new URL(req.url ?? "", "http://localhost").searchParams.get("u") ?? "";
        let target: URL;
        try {
          target = new URL(upstream);
        } catch {
          res.statusCode = 400;
          res.end();
          return;
        }
        if (!CACHED_IMAGE_HOSTS.includes(target.hostname)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const isDiscord = target.hostname.endsWith("discordapp.com") || target.hostname.endsWith("discordapp.net");
        const cacheKey = isDiscord ? `${target.hostname}${target.pathname}` : target.href;
        const file = path.join(IMAGE_CACHE_DIR, createHash("sha1").update(cacheKey).digest("hex"));
        res.setHeader("cache-control", "public, max-age=31536000, immutable");
        const cached = await readFile(file).catch(() => null);
        if (cached) {
          res.setHeader("content-type", (await readFile(`${file}.type`, "utf8").catch(() => null)) ?? "image/jpeg");
          res.end(cached);
          return;
        }
        try {
          const response = await fetch(target, { headers: { "user-agent": "LimitedLevelUps/1.0" } });
          if (!response.ok) {
            res.statusCode = response.status;
            res.end();
            return;
          }
          const bytes = Buffer.from(await response.arrayBuffer());
          const type = response.headers.get("content-type") ?? "image/jpeg";
          await mkdir(IMAGE_CACHE_DIR, { recursive: true });
          await writeFile(file, bytes);
          await writeFile(`${file}.type`, type);
          res.setHeader("content-type", type);
          res.end(bytes);
        } catch {
          res.statusCode = 502;
          res.end();
        }
      });
    },
  };
}

const CHANNEL_HANDLE = "limitedlevel-ups";
const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";

function youtubeDevApi(key: string | undefined): Plugin {
  return {
    name: "youtube-dev-api",
    configureServer(server) {
      server.middlewares.use("/api/youtube", async (req, res) => {
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "public, max-age=3600");
        if (!key) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: "Set YOUTUBE_API_KEY in frontend/.env to use /api/youtube in dev" }));
          return;
        }
        try {
          const recent = new URL(req.url ?? "", "http://localhost").searchParams.has("recent");
          const videos = await fetchUploads(key, recent ? 1 : 10);
          res.end(JSON.stringify({ videos }));
        } catch (error) {
          res.statusCode = 502;
          res.end(JSON.stringify({ error: String(error) }));
        }
      });
    },
  };
}

async function fetchUploads(key: string, maxPages: number) {
  const channelUrl = `${YOUTUBE_API}/channels?part=contentDetails&forHandle=${CHANNEL_HANDLE}&key=${key}`;
  const channelRes = await fetch(channelUrl);
  const channelJson = await channelRes.json();
  const uploads = channelJson?.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) {
    throw new Error("Could not resolve uploads playlist");
  }

  const videos: Array<Record<string, string>> = [];
  let pageToken = "";
  for (let page = 0; page < maxPages; page += 1) {
    const url =
      `${YOUTUBE_API}/playlistItems?part=snippet&maxResults=50&playlistId=${uploads}&key=${key}` +
      (pageToken ? `&pageToken=${pageToken}` : "");
    const res = await fetch(url);
    const json = await res.json();
    for (const item of json.items ?? []) {
      const snippet = item.snippet ?? {};
      const videoId = snippet.resourceId?.videoId;
      const title = snippet.title ?? "";
      if (!videoId || title === "Private video" || title === "Deleted video") {
        continue;
      }
      const thumbs = snippet.thumbnails ?? {};
      const best = thumbs.maxres ?? thumbs.standard ?? thumbs.high ?? thumbs.medium ?? thumbs.default;
      videos.push({
        id: videoId,
        title,
        publishedAt: snippet.publishedAt ?? "",
        description: snippet.description ?? "",
        thumbnail: best?.url ?? "",
        duration: "",
      });
    }
    if (!json.nextPageToken) {
      break;
    }
    pageToken = json.nextPageToken;
  }
  await attachDurations(videos, key);
  return videos;
}

async function attachDurations(videos: Array<Record<string, string>>, key: string) {
  for (let start = 0; start < videos.length; start += 50) {
    const chunk = videos.slice(start, start + 50);
    const ids = chunk.map((video) => video.id).join(",");
    const res = await fetch(`${YOUTUBE_API}/videos?part=contentDetails&id=${ids}&key=${key}`);
    const json = await res.json();
    const byId = new Map<string, string>();
    for (const item of json.items ?? []) {
      if (item.id) {
        byId.set(item.id, item.contentDetails?.duration ?? "");
      }
    }
    for (const video of chunk) {
      video.duration = byId.get(video.id) ?? "";
    }
  }
}
