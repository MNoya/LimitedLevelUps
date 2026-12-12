# Set of the Year backend proposal

Built on 2026-12-12 and uncommitted. Decisions are recorded at the end; what is still open is under Open. It follows the pattern Daily Sealed and P0P1 already use, and it enforces the voting window and the results threshold in the database the way Daily Sealed does, so the rules hold even for someone querying the API directly.

## What it needs to do

- Store one ballot per signed-in player per year: a tier for each of the 7 sets and the order inside each tier.
- Let a player change their ballot until voting closes.
- Show the community results live, but only once at least 10 players have placed a set.
- Show the current voter count at all times, so the locked view can say how close the unlock is.
- Close voting at a set time and freeze the results.

## Identity

Voting needs the existing Discord sign-in, the same as P0P1 and Daily Sealed. That is what makes one ballot per player possible and keeps the count honest.

The board works signed out today because ballots live in the browser. The proposal keeps that: a signed-out player ranks freely, and the ballot is saved locally. When they finish, the Community column asks them to sign in with Discord to submit, and the local ballot uploads on sign-in. A signed-in player's ballot saves to the database on every change, with the local copy as a cache.

## Tables

`set_poll_ballots`, one row per player per set:

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid | FK to auth.users, cascade on delete when the auth schema exists |
| `year` | smallint | 2026 |
| `set_code` | text | one of the year's 7 sets |
| `score` | smallint | the tier score: S 10, A 8, B 6, C 4, D 2, F 1 |
| `position` | smallint | order inside the tier, so the player's board and share image come back as they left them |
| `updated_at` | timestamptz | default now() |

- Primary key `(user_id, year, set_code)`.
- RLS on, with select, insert, update and delete policies on `auth.uid() = user_id`. Authenticated gets CRUD grants on the table.
- A row per set keeps the aggregates plain SQL and lets the existing upsert pattern write one changed set at a time.

`set_poll_years`, one row per poll:

| Column | Type | Notes |
|---|---|---|
| `year` | smallint | primary key |
| `set_codes` | text[] | the 7 eligible sets |
| `opens_at` | timestamptz | voting opens |
| `closes_at` | timestamptz | voting closes and results freeze |
| `min_voters` | smallint | 10 |

Keeping the window and threshold in a row means a date change is one UPDATE instead of a migration or a deploy. Daily Sealed keeps its window in a SQL function because its window rolls every day. This one is set once per year.

`set_poll_voters`, the private name table the other features use. It has user_id, name and avatar_url, is filled by a SECURITY DEFINER trigger and has no grants. It is only needed if we ever show who voted. The first version does not, so this can wait.

## Checks in the database

A BEFORE INSERT OR UPDATE trigger on `set_poll_ballots`, modeled on `daily_sealed_check_vote`, rejects a write when:

- `now()` is outside `opens_at` to `closes_at` for that year
- `set_code` is not in that year's `set_codes`
- `score` is not one of the six tier scores

Deletes go through the same window check, so a ballot cannot be withdrawn after close.

## Public views

`public_set_poll_status`, one row per year, always readable:

- `year`, `voters` (players with at least one placed set), `min_voters`, `opens_at`, `closes_at`, `unlocked`

`public_set_poll_results`, one row per set, empty until the threshold is met:

- `year`, `set_code`, `votes`, `average`, and one count per tier from S to F
- Every placed set counts, so a half-finished ballot still adds its sets. Sets can end up with different vote totals.
- The view returns no rows while `voters < min_voters`, so the locked state is real, not just hidden in the browser.

Both views get SELECT for anon and authenticated, with the guarded grant block from the Daily Sealed migrations. Any later change uses CREATE OR REPLACE, never DROP, so the grants survive.

## Site changes

- `frontend/src/data/setPollApi.ts` with fetch and upsert calls shaped like `dailySealedApi.ts`, plus matching mock-mode fixtures so `VITE_DATA_MODE=mock` keeps working.
- `useBallot` keeps its interface. Signed in, it writes through to the API. Signed out, it stays local, then uploads on sign-in.
- The Community column reads `public_set_poll_status` and `public_set_poll_results` through TanStack Query, refetching on focus and every minute while the page is open. That reads as live without Supabase Realtime.
- The locked view and its count read from the status view. The DEV phase options stay until launch so each state can still be forced.
- Add `/set-of-the-year` to `matchesAppRoute` in `functions/_middleware.ts`.
- The mock `communityResults` goes away.

## Bot side

- One Alembic migration for the two tables, the trigger, the policies, the views and the grants, following `v8o1t2e3d4s5_daily_sealed_votes.py`.
- ORM models in `bot/models.py` so `alembic check` stays clean.
- Deploying the bot runs the migration on prod, so the site change must ship after or with it.

## Tests

A few pytest cases against the trigger and the views, since those carry the rules:

- a write outside the window is rejected
- an unknown set code is rejected
- the results view is empty below the threshold and filled at it
- a ballot missing a set still counts the sets it has

The wording and the layout are checked by eye on the site, not in tests.

## Decisions

Made by Noya on 2026-12-12:

- Signed-out players rank freely with the ballot saved in the browser. Submitting asks for Discord sign-in, and the local ballot uploads on sign-in.
- Voting closes on Dec 31 at 11:59 PM ET and the results freeze there. It opens when the feature ships.
- Every placed set counts toward that set's average, so partial ballots count.
- The voter count, and the 10-voter unlock, counts every signed-in player with at least one set placed.
- Results unlock at 10 voters with no release date.
- The window, the sets and the minimum live in the `set_poll_years` row.

## Open

- Copy for the sign-in button, SIGN IN WITH DISCORD TO COUNT YOUR VOTE, and the page's link preview, Set of the Year with Rank the sets of 2026.
- After voting closes the board still lets a player drag, but saves are refused. Decide what a closed poll looks like.
- A signed-out player sees YOU pills from their unsaved ballot. Decide whether those wait for sign-in.
