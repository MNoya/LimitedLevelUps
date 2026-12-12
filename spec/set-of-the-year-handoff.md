# Set of the Year: handoff

Where the work stood on 2026-12-12 when the session was compacted. The product and design decisions are in `set-of-the-year.md`. This file covers state, open questions and how to resume.

## State

- Nothing is committed. All work sits uncommitted on master next to other sessions' uncommitted bot changes, which are not part of this feature.
- The page is reachable at `/set-of-the-year` and is not linked from the nav.
- The ballot is saved in the browser and, once signed in, in `set_poll_ballots`. Community results come from `public_set_poll_results`; mock data now only backs mock mode and the DEV pill's forced results.
- The Tier board is the only layout left on the page.

## Files

- `frontend/src/data/setPoll.ts`: the seven sets, tier points, the ballot store with per-tier order, and `communityResults`, the mock results used in mock mode and by the forced results state.
- `frontend/src/data/setPollDevState.ts`: the dev switch for the results phase.
- `frontend/src/pages/SetPollPage.tsx`: the page and its DevStatePanel.
- `frontend/src/components/setPoll/TierBoard.tsx`: the board, tray, pointer drag, insert-with-shift, tile fitting, the dev-only reset and the phone tabs.
- `frontend/src/components/setPoll/ShareTierList.tsx`: the SHARE button, the background image build, the share modal and the fixed-size share card.
- `frontend/src/components/setPoll/tileFit.ts`: the uniform tile fit shared by the board and the share card.
- `frontend/src/components/setPoll/CommunityRanking.tsx`: the Community column and its podium rows.
- `frontend/src/components/setPoll/parts.tsx`: set art, set logo and the score number.
- `frontend/src/components/PageShell.tsx`: gained a `fillPhone` prop that locks the page to one screen below `lg` and hides the footer there.
- `frontend/src/App.tsx`: the route.

## Stashes

Stash positions shift, so find them by message with `git stash list`.

- "Set poll all layout variants (Tier board, Poster wall, Story, Head to head)": the whole feature as it stood before the trim, with all four layouts and the layout switcher. Applying it on top of the current files conflicts, so apply it in a scratch worktree to borrow pieces.
- "Set poll Year chart layout": the Year chart component on its own. Noya liked its drag interaction. If it comes back it should be seven bars side by side without the empty months.

## Open decisions

Ask Noya before building any of these.

- **Vote storage.** Built, see [set-of-the-year-backend.md](set-of-the-year-backend.md): migration `s0y2p0l1l2a6`, `frontend/src/data/setPollApi.ts`, the proxy allowlists and `bot/tests/test_set_poll.py`. Its Open section lists what is left.
- **Voting window.** When voting opens and closes, and whether results stay hidden until a player finishes their own ballot as they do now.
- **Who can vote.** Any Discord login, as Daily Sealed allows, or only linked LLU players.
- **Copy.** Every label is a placeholder for Noya to confirm: the title, the header subtitle, DRAG EACH SET INTO A TIER, YOURS, COMMUNITY, YOU, VOTERS, SHARE, SHARE YOUR TIER LIST and the share card title MY SETS OF 2026. The strings live in `TierBoard.tsx`, `CommunityRanking.tsx`, `ShareTierList.tsx` and `SetPollPage.tsx`.
- **Results release rule.** Results unlock at 10 voters. Decide whether a release date should join it.
- **Tests.** None were written. Candidate logic if Noya wants tests: `fitTileHeight`, `placeAt` ordering and the tier aggregation once real data exists.

## Before launch

- Remove the DevStatePanel and the dev stores once the variants are picked.
- Decide where the page is linked from: nav, Tools, a Discord announcement and the YouTube description.
- Ask whether the launch earns a What's New entry, using the whats-new skill.

## Known issues

- **Drag on phones felt choppy.** Reworked: the ghost moves through a ref once per animation frame and React only re-renders when the drop target changes; the Community column, the share card and the tile faces are memoized. A frame where the target changes still costs about 12 to 16 ms on a desktop CPU. Confirm on a real phone.
- **Tile size can change mid-drag.** The gap counts as a tile, so when it pushes a tier onto a second line, every tile resizes while dragging.
- **Card art is low resolution.** Scryfall's largest art crop is 626 by 457 pixels. It is fine for tiles and the blurred background, but too soft for anything near full width.

## Resume

1. Run `bot.scripts.local_supabase_proxy` against the docker database, then start the dev server from `frontend/` with `VITE_DATA_MODE=local`. Prod mode has no poll tables until the migration ships.
2. Open `/set-of-the-year` on the LAN address.
3. Use the DEV pill at the bottom right to force the results phase, including the locked state.
4. Browser storage keys: `setPollBallot:2026`, `setPollOrder:2026`, `setPollPhase`, `setPollRowBackground`, `setPollOwnVote`. Clearing the first two empties the board.
