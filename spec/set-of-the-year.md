# Set of the Year

A year-end community poll on limitedlevelups.com where players rank the seven Arena sets of 2026 on an S to F tier board, then see how the community ranked them. Alex asked for it to support his year-end set review episode: he wants community input and an average per set. The link goes in the YouTube description and in a Discord announcement.

Status: front end built on master, uncommitted, with mock community results and a ballot saved only in the browser. No backend yet. See `set-of-the-year-handoff.md` for what is left and how to resume.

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
- Sets start in a tray headed DRAG EACH SET INTO A TIER. On desktop the tray sits to the right of the board. On phones it is pinned under the board and its tiles wrap instead of scrolling sideways.
- **Tile size fills the board.** Every tile on the board shares one size. The size is the largest that fits the board's height when each tier wraps its sets onto as many lines as it needs. A tier with more sets than fit on one line wraps to a second line and grows, and every tile shrinks together. Empty tiers keep at least one tile's height. Tray tiles keep a fixed size.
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

## Loading and errors

While the poll status or the results are loading, the Community column shows the same seven grayed podium rows as the locked state, pulsing, with no card. If either request fails, the rows stay grayed behind a card that reads COMMUNITY RESULTS UNAVAILABLE with a TRY AGAIN button. The voter count hides until the real number arrives, so a failed load never shows 0 VOTERS.

## Share

Once all 7 sets are placed, a SHARE button opens a modal with an image of the player's own tier list. The image is portrait 1080 by 1350, built from a 540 by 675 card at 2x, so every player gets the same size whatever their screen and it fills a phone screen in the modal. The card shows the title and the six tier rows with art tiles sized by the same fit as the phone board. A small stamp of the LLU logo and LimitedLevelUps.com/Set-Of-The-Year in Wrapped's style, where capital letters print larger, sits in the bottom right corner of the F row, since players rarely fill F. All seven sets in one tier wrap onto two lines. The image builds in the background once the ballot is complete and the art has loaded, so it is usually ready before the button is pressed. The modal offers Share on devices that can share files, Download, and Copy where the browser can write images to the clipboard. On desktop SHARE is a large filled green button centered in the title row between the page title and the COMMUNITY heading. On phones it is a green icon button in the top right corner of the title row, so it is there on both the Yours and Community tabs while the title stays centered. On desktop it only shows once the ballot is complete and the Community column is showing; on phones once the ballot is complete.

## Locked results

Community results stay hidden until the poll has `SET_POLL_MIN_VOTERS` voters, 10, so early voters do not see a ranking built from a handful of ballots. Until then the Community column shows seven grayed podium rows with no sets behind a card that reads RESULTS UNLOCK AT 10 VOTES with a progress bar and the current count. The count comes from `public_set_poll_status` and the minimum from the `set_poll_years` row. The DEV pill's Results locked option forces this state with 6 of 10 voters.

## Reset

RESET is a development tool and only renders on the dev server, as a floating button above the DEV pill at the bottom right, outside the page layout. It clears every tier and the order at once, with no confirmation.
