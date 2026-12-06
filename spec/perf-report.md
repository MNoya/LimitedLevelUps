# Performance check, 2026-12-06

Method: Chrome emulating a phone (390x844, 4x CPU slowdown, Fast 4G) driven through the chrome-devtools MCP, with an in-page script reading LCP, layout shifts, long tasks over 50 ms (TBT) and Resource Timing after a 4 s settle. The devtools Lighthouse tool excludes performance and no full trace was run. Desktop was not measured. Prod was read-only.

## Prod baseline (mobile, cold cache)

| Page | LCP ms | CLS | TBT ms | JS KB (gzip) | Supabase requests | Image KB |
|---|---|---|---|---|---|---|
| / | 5068 | 0.017 | 210 | 595 | 14 | 1036 |
| /leaderboard | 1348 | 0.004 | 101 | 596 | 11 | 173 |
| /tier-list | 2520 | 0 | 991 | 595 | 0 | 173 |
| /pods | 616 | 0 | 62 | 595 | 14 | 173 |
| /daily-sealed | 2500 | 0 | 42 | 595 | 2 | 173 |
| /player/ironick/TRK | 2644 | 0 | 93 | 595 | 20 | 241 |
| /wrapped | 716 | 0 | 33 | 641 | 0 | 335 |

Every page paid for the same 2.07 MB (603 KB gzip) entry chunk because only Wrapped and Pro Play were lazy.

## Changes (branch claude/perf-check-47a730)

1. Every page except Home, Leaderboard and NotFound is a lazy route in `frontend/src/App.tsx` under one `Suspense` with a blank background fallback. Entry chunk 2072 KB to 1048 KB (gzip 603 to 314).
2. `manualChunks` in `frontend/vite.config.ts` splits react, supabase and tanstack into vendor chunks. Entry chunk is now 579 KB (gzip 178), and the vendors cache across deploys.
3. Default `staleTime: 30_000` in `frontend/src/main.tsx`. Remounting a component or revisiting a route inside 30 s reuses data instead of refetching. Queries that set their own `staleTime` or `refetchInterval` are unaffected, and `invalidateQueries` still forces a refetch.

4. Route chunks are preloaded: `index.html` gets an inline `modulepreload` script per route at build time (`routePreloadPlugin` in `vite.config.ts`), and links preload their page on hover, focus or touch.
5. A `vite:preloadError` handler reloads the page once after a deploy removes a chunk.

## After (local `vite preview` on 5178 vs the old build on 5177, same throttling)

| Page | Metric | Before | After |
|---|---|---|---|
| /leaderboard | JS transferred | 589 KB | 309 KB |
| /leaderboard | LCP | 1260 ms | 996 ms |
| /leaderboard | TBT | 117 ms | 118 ms |
| /tier-list | LCP | 2104 ms | 2324 ms |
| /tier-list | TBT | 304 ms | 128 ms |

Other pages were not re-measured: JS transfer on a second local load is served from cache and unreliable, so the entry-chunk sizes above are the trustworthy number. Local runs are noisy (about plus or minus 300 ms LCP). Supabase request counts did not change; the leaderboard still makes 11. The 30 s `staleTime` only shows on in-app navigation, which was not measured. `npm test` (41) and `npm run build` pass. I did not click through each lazy route by hand beyond loading /leaderboard and /tier-list.

## Regression check (cold direct visits, mobile emulation, old master build vs this branch)

| Page | LCP before | LCP after | JS KB before | JS KB after |
|---|---|---|---|---|
| / | 4096 | 1516 | 589 | 309 |
| /leaderboard | 1260 | 996 | 589 | 309 |
| /pods | 1252 | 1570 | 589 | 415 |
| /daily-sealed | 4700 | 2036 | 589 | 316 |
| /player/ironick/TRK | 2612 | 1988 | 589 | 316 |
| /wrapped | 1400 | 1236 | 589 | 312 |
| /tier-list | 2104 | 2324 | 589 | not re-run |

- /pods was the one clear regression, about 550 ms slower. Its page chunk pulls 28 small shared chunks, and the browser only found them after the entry script ran.
- A build step now writes an inline script into `index.html` that adds `modulepreload` links for the route's chunks at parse time. That cut /pods to about 1570 ms, still roughly 300 ms slower than the single bundle.
- Links preload their page chunk on hover, focus or touch (`frontend/src/lib/preload-pages.ts`), so in-app navigation rarely waits for a chunk. Checked on the leaderboard: hovering a player link fetched the player page chunk.
- Local numbers are noisy by about 300 ms. The /daily-sealed and Home "before" figures are inflated by image requests that fail locally.

## Bigger ideas that need your call, ranked

1. Home LCP is 5 s with 1 MB of images (71 requests). Card art and logos are not sized or resized. Serve resized card images or WebP, and give the hero image `fetchpriority`. Biggest remaining user-visible win.
2. The 579 KB entry chunk still holds Leaderboard, Home and `realApi.ts` (97 KB). Splitting `realApi` per domain or lazy-loading Home sections would cut it further.
3. Player profile makes 20 Supabase requests and Home 14. A SQL view or RPC that returns the page payload in one call would remove the waterfall (views and migrations were out of scope).
4. Leaderboard fires 11 requests; some may be mergeable into the main view.
5. Tier List TBT was 991 ms on prod. The grid renders every card at once; virtualize or render by tier on demand.
6. `public/llu-logo-transparent-v2.png` is 473 KB and `llu-logo.png` 335 KB. Resize or convert to WebP or SVG (an SVG already exists).
7. The Fantasy replay JSON (170 to 300 KB each) is already lazy; `fantasyDemo` (260 KB) could be loaded only when the demo opens.
8. Run a real Lighthouse performance pass, including desktop, from the command line. The MCP Lighthouse tool skips performance, and `npx` downloads were blocked in this session.
