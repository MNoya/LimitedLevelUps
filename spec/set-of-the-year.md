# Set of the Year

A year-end community poll on limitedlevelups.com where players rank the seven Arena sets of 2026 on an S to F tier board, then see how the community ranked them. Alex asked for it to support his year-end set review episode: he wants community input and an average per set. The link goes in the YouTube description and in a Discord announcement.

Status: built and committed on master in `8820f5ca`, front end and backend, not yet pushed. The Backend section covers storage and rules, and State and handoff covers what is left and how to resume.

## How we got here

Alex proposed a 1 to 10 rating per set with the average shown. Noya proposed a TierMaker-style board. Five layouts were built and compared on the dev server: Poster wall (1 to 10 picker on tall art posters), Year chart (drag bars up a Jan to Dec timeline), Story (a Wrapped-style slide per set), Tier board and Head to head (pairwise picks that sort the sets). The Tier board won because it is the format the player base already knows from TierMaker. The other four layouts live in a git stash, see the handoff doc.

## The sets

`POLL_SETS` in `frontend/src/data/setPoll.ts` hardcodes the seven sets in release order: ECL, TMT, SOS, MSH, HOB, FRA, TRK. Each entry carries the card whose Scryfall art crop stands for the set and the aspect ratio of its logo file in `frontend/public/set-logos/`. The year is `SET_POLL_YEAR`.

## Scoring

- Tiers map to points for the average: S 10, A 8, B 6, C 4, D 2, F 1. A 5 sits between B and C, which keeps Alex's "5 is average" reading.
- A set's community tier is the tier nearest its average.
- The ranking sorts sets by average.

## Principles the design follows

- **No instructional text.** The page explains itself through layout and affordances. No subline describing the game, no "drag here" hints, no keyboard tips.
- **No repeated page name.** The header subtitle already says SET OF THE YEAR, so the page title says something else: RANK THE SETS OF 2026, with the year in the site green. No rainbow shimmer.
- **One screen, no scrolling.** Desktop fits the board, the results and the footer in one viewport. Phones fit everything in one screen down to 360 by 640.
- **People know TierMaker.** No empty-slot outlines at rest.

## The board

- Six tier rows S to F, each with a label block in its tier color. Tier colors run red to green on the same hue scale as the tier list grades.
- Sets start in a tray headed DRAG EACH SET INTO A TIER. On desktop the tray sits to the right of the board. On phones it is pinned under the board as a 4-column grid whose tiles stretch to the full width, so all 7 sets fit on two rows.
- **Tile size fills the board.** Every tile on the board shares one size. The size is the largest that fits the board's height when each tier wraps its sets onto as many lines as it needs. A tier with more sets than fit on one line wraps to a second line and grows, and every tile shrinks together. Empty tiers keep at least one tile's height. Tray tiles keep a fixed size on desktop and fill their grid column on phones.
- Order within a tier is the player's and is saved with the ballot. It is for display only, the community results count tiers.

## Moving sets

- **Pointer dragging, not HTML5 drag and drop.** Native drag never starts from touch, and a swipe scrolled the page instead. Tiles use `touch-action: none` and pointer events, so a drag starts on touch-down after 6px of movement.
- **Tap works too.** Tapping a tile picks it up with a gold ring, then tapping a tier places it at the end of that tier. Tapping the tray puts it back.
- **Insert with shift, like Daily Sealed.** While dragging, a dashed gap in the tier's color opens where the set will land and the other sets glide aside with a 150ms FLIP animation. Dropping on the left half of the first set puts the new one first.
- **Feedback while holding.** Every tier shows a dashed outline in its color while a set is held or dragged. The tier under the pointer gets a solid inset outline and a lighter background.
- **Hover on desktop** grows the tile 4% from its center and brightens it. It never moves the tile, because a lift made the tile slide out from under the cursor and flicker.
- A copy of the tile follows the pointer during a drag.

## Results

Results appear once every set is placed. The DEV pill can also force them on or off.

- **Desktop:** the Community column replaces the tray, right of the board. Its COMMUNITY heading and voter count sit on the title row, vertically centered with the title. The #1 row is exactly as tall as the S row and the list ends level with F.
- **Phones:** a YOURS and COMMUNITY tab pair appears under the title and switches to COMMUNITY when the last set is placed. The voter count sits in the bottom right corner under the list.

Each Community row reads left to right as a ranked podium, then the vote spread, then the grade. The three columns hold constant widths on every row: 48%, 22% and 30% of the row on desktop and 46%, 24% and 30% on phones. The vote spread does not stretch with free space.

- **Rank block.** For 1st to 3rd, a wedge with a gently slanted right edge, borrowed from the Fantasy Magic podium, filled with a diagonal gradient of the shared `MEDAL_COLOR` gold, silver or bronze and carrying a dark number. 4th to 7th get a plain neutral block with a straight edge. The blocks and numbers step down in size from 1st to 3rd. Places 4 to 7 get a smaller neutral block. 1st has a dark crown above its number, and the number itself stays centered in the block and the whole row gets a gold border and a soft gold glow like the Fantasy champion card.
- **Set symbol and logo.** The keyrune symbol in a fixed-width box, then the set logo filling the rest of the podium column. The rank blocks step 76, 68 and 60 px for 1st to 3rd and 48 px for the rest on desktop, so the logos cascade from 1st to 3rd and share one column from 4th to 7th. 1st's logo is 25% bigger on desktop. Logos are sized for equal area, not equal height: a squarer logo gets taller and a wider one shorter, so Lorwyn Eclipsed and Secrets of Strixhaven carry the same weight. Logos stay centered in their slot. Two logos carry their own tweak in `POLL_SETS`, applied as a transform so the row layout does not move: Marvel Super Heroes lifts so SUPER HEROES sits on the center line under its Marvel tag, and Teenage Mutant Ninja Turtles drops slightly.
- **Vote spread.** Six bars F to S in tier colors, in their own full-height darker column with dividers on both sides and a baseline under the bars. A grade with no votes shows no bar but keeps its space. Hovering a bar, or tapping it on a phone, shows the grade letter and its vote count through the site's Tooltip and highlights that bar's column.
- **Row background.** The set's art, blurred and darkened, behind the whole row.
- **Grade.** The community tier letter beside the average. Under it, at the same width and with a clear gap so it reads as separate, the player's own vote: their letter under the community letter and YOU under the average.

Things tried and dropped:

- A full-row art background. It did not land.
- Set names as plain text. The logos read better.
- A YOU column header, a triangle over the player's own bar and grade letters under each bar.
- Per-row vote counts. They differed from the voter total and read as dropped votes.
- A plain gold border on the #1 row, dropped when a review flagged that gold also marks a held set. Gold returned on #1 as part of the podium treatment, and held sets still use a gold ring, so watch whether the two still read as one meaning.

## Where it is linked

- A Set of the Year card leads the Tools page, with the description from the What's New entry and the seven set symbols.
- The last Wrapped 2026 slide, the share screen, has a full-width RANK THE SETS OF 2026 button under the share actions. It opens the poll in the same tab, and Back returns to the share screen.
- What's New, dated Dec 13, 2026: 🏆 Rank the [Sets of 2026](/set-of-the-year)! with the subline Make your personal tier list and check how the community ranked this year's sets.
- No nav item. Wrapped and P0P1 keep the nav spotlight.
- On phones the page counts as a focused page, so What's New sits in the menu instead of the header bar.

## Loading and errors

While the poll status or the results are loading, the Community column shows the same seven grayed podium rows as the locked state, pulsing, with no card. If either request fails, the rows stay grayed behind a card that reads COMMUNITY RESULTS UNAVAILABLE with a TRY AGAIN button. The voter count hides until the real number arrives, so a failed load never shows 0 VOTERS.

## Share

Once all 7 sets are placed, a SHARE button opens a modal with an image of the player's own tier list. The image is portrait 1080 by 1350, built from a 540 by 675 card at 2x, so every player gets the same size whatever their screen and it fills a phone screen in the modal. The card shows the title and the six tier rows with art tiles sized by the same fit as the phone board. A small stamp of the LLU logo and LimitedLevelUps.com/Set-Of-The-Year in Wrapped's style, where capital letters print larger, sits in the bottom right corner of the F row, since players rarely fill F. All seven sets in one tier wrap onto two lines. The image builds in the background once the ballot is complete and the art has loaded, so it is usually ready before the button is pressed. The modal offers Share on devices that can share files, Download, and Copy where the browser can write images to the clipboard. On desktop SHARE is a large filled green button centered in the title row between the page title and the COMMUNITY heading. On phones it is a green icon button in the top right corner of the title row, so it is there on both the Yours and Community tabs while the title stays centered. On desktop it only shows once the ballot is complete and the Community column is showing; on phones once the ballot is complete.

## Locked results

Community results stay hidden until the poll has `SET_POLL_MIN_VOTERS` voters, 10, so early voters do not see a ranking built from a handful of ballots. Until then the Community column shows seven grayed podium rows with no sets behind a card that reads RESULTS UNLOCK AT 10 VOTES with a progress bar and the current count. The count comes from `public_set_poll_status` and the minimum from the `set_poll_years` row. The DEV pill's Results locked option forces this state with 6 of 10 voters.

## Reset

RESET is a development tool and only renders on the dev server, as a floating button above the DEV pill at the bottom right, outside the page layout. It clears every tier and the order at once, with no confirmation.

## Backend

Built on the pattern Daily Sealed and P0P1 use: the browser writes the signed-in player's own rows straight to a table guarded by RLS, and public results come through `public_*` views. Like Daily Sealed, the window and the threshold are enforced in the database, so they hold even for someone calling the API directly. Migration `s0y2p0l1l2a6_set_poll_ballots.py`.

Decisions made by Noya on 2026-12-12:

- Signed-out players rank freely with the ballot saved in the browser. Finishing shows SIGN IN WITH DISCORD TO COUNT YOUR VOTE, and the local ballot uploads on sign-in.
- Voting closes on Dec 31 at 11:59 PM ET and the results freeze there.
- Every placed set counts toward that set's average, so partial ballots count and sets can end up with different vote totals.
- The voter count, and the 10-voter unlock, counts every signed-in player with at least one set placed. No release date.
- The window, the sets and the minimum live in a database row, so a change is one UPDATE.

Tables:

- `set_poll_ballots`: one row per player per set, keyed on `(user_id, year, set_code)`, with `score` (S 10, A 8, B 6, C 4, D 2, F 1), `position` inside the tier and `updated_at`. RLS select, insert, update and delete policies on `auth.uid() = user_id`; authenticated gets CRUD grants.
- `set_poll_years`: one row per poll with `set_codes`, `opens_at`, `closes_at` and `min_voters`. The 2026 row opens 2026-12-12 and closes 2026-12-31 23:59:59 ET with a minimum of 10. RLS on with no policy, so only the views and the trigger read it.

Checks: the trigger `set_poll_check_ballot` runs before every insert, update and delete. It refuses writes outside the window, a set outside the year's list and a score that is not a tier score, so a ballot also cannot change or be withdrawn after close.

Views, granted SELECT to anon and authenticated:

- `public_set_poll_status`: `year`, `voters`, `min_voters`, `opens_at`, `closes_at`, `unlocked`. Always readable.
- `public_set_poll_results`: `year`, `set_code`, `votes`, `average` and `tier_s` to `tier_f`. Returns no rows until the poll is unlocked.

Any later change to the views uses CREATE OR REPLACE, never DROP, so the grants survive.

Site: `frontend/src/data/setPollApi.ts` holds the status and results queries, which refresh every minute and on tab focus, and `useBallotSync`. When a player signs in it loads their saved ballot if the browser has none, otherwise it uploads the browser's ballot; after that every change saves about 600 ms after the last move. Mock mode serves the mock results. The local proxy allows both views and the ballots table.

Tests in `bot/tests/test_set_poll.py`: writes outside the window are refused, a set outside the poll or a score off the tiers is refused, and results stay hidden until enough players have placed a set.

## State and handoff

- Committed on master in `8820f5ca`, not pushed. Pushing deploys the site and the bot, and the bot creates the poll tables on prod when it boots. Until then the dev server in prod data mode shows COMMUNITY RESULTS UNAVAILABLE.
- The DEV pill stays: Noya wants its forced results states. It and RESET only render on the dev server.

Files:

- `frontend/src/data/setPoll.ts`: the seven sets with their logo tweaks, tier points, the ballot store with per-tier order, and `communityResults`, the mock results for mock mode and the forced results state.
- `frontend/src/data/setPollApi.ts`: the poll queries and ballot sync.
- `frontend/src/data/setPollDevState.ts`: the DEV switch for the results phase.
- `frontend/src/pages/SetPollPage.tsx`: the page, the Community notice logic and the DEV pill.
- `frontend/src/components/setPoll/TierBoard.tsx`: the board, tray, pointer drag, insert-with-shift, tile fitting, RESET and the phone tabs.
- `frontend/src/components/setPoll/CommunityRanking.tsx`: the Community column, its podium rows and the locked, loading and error views.
- `frontend/src/components/setPoll/ShareTierList.tsx`: the SHARE button, the background image build, the share modal and the share card.
- `frontend/src/components/setPoll/tileFit.ts`: the uniform tile fit shared by the board and the share card.
- `frontend/src/components/setPoll/parts.tsx`: set art, set logo and the score number.
- `frontend/src/components/PageShell.tsx`: the `fillPhone` prop that locks the page to one screen below `lg` and hides the footer there.

Stashes, found by message with `git stash list` since positions shift:

- "Set poll all layout variants (Tier board, Poster wall, Story, Head to head)": the feature before the other layouts were cut. Apply it in a scratch worktree to borrow pieces.
- "Set poll Year chart layout": the Year chart on its own. If it comes back it should be seven bars side by side without the empty months.

Open, ask Noya first:

- Copy still to confirm: the title, the header subtitle, YOURS, COMMUNITY, YOU, VOTERS, SHARE, SHARE YOUR TIER LIST, the share card title MY SETS OF 2026, SIGN IN WITH DISCORD TO COUNT YOUR VOTE and the link preview, Set of the Year with Rank the sets of 2026. Approved: DRAG EACH SET INTO A TIER, COMMUNITY RESULTS UNAVAILABLE and the What's New entry.
- After voting closes the board still lets a player drag, but saves are refused. Decide what a closed poll looks like.
- A signed-out player sees YOU pills from their unsaved ballot. Decide whether those wait for sign-in.
- Post the link in the Discord announcement and the YouTube description of the year-end episode.

Known issues:

- A frame where the drop target changes still costs about 12 to 16 ms on a desktop CPU. Confirm the drag feels smooth on a real phone.
- The drop gap counts as a tile, so when it pushes a tier onto a second line every tile resizes while dragging.
- Scryfall's largest art crop is 626 by 457 pixels, fine for tiles and blurred backgrounds but too soft near full width.

Resume:

1. Run `bot.scripts.local_supabase_proxy` against the docker database, then start the dev server from `frontend/` with `VITE_DATA_MODE=local`. Prod data mode has no poll tables until the migration ships.
2. Open `/set-of-the-year` on the LAN address. The DEV pill at the bottom right forces each results state.
3. Browser storage keys: `setPollBallot:2026`, `setPollOrder:2026` and `setPollPhase`. Clearing the first two empties the board; signed in, the ballot comes back from the database.
