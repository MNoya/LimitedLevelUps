# Limited Level-Ups

## Git

- Pushing to `master` deploys to production.
- Solo repo: commit directly to `master`, never a PR.

## Tests

- Tests cover logic, stay few and never pin behavior the user didn't ask for. State a new invariant in the reply instead.

## User-facing copy

- User-facing copy is plain and literal: no phrasal verbs, idioms, em dashes or marketing tone. Many readers are non-native.
- A user-facing message is one short sentence. Add a second only to say what to do. No closing period either way.
- Short labels use sentence case and capitalize named things: "How Team Draft works", "Link the Website".

## Data

- `draft_events` is the source of truth: only add to it, never wipe it. `player_stats` is rebuilt from it on every refresh.
- Scores are computed on read, never stored.
- The scoring formula lives twice, in `bot/scoring.py` and `frontend/src/data/scoring.ts`. Change both.
- After editing `scoring_buckets.json`:
  - Premier's points or rank points: run `bot.scripts.rebuild_player_stats`, because rank weights are stored in `player_stats`
  - A new format: the same rebuild, plus a migration for the format list in the `public_player_format_breakdown` view
  - Anything else: nothing to run
- Arena's current set and the leaderboard's set differ around a release. `active_set_code()` is the set Arena is drafting. `resolve_board_set()` is the set the leaderboard shows, which moves on at the next set's first result.
- `public_sets.is_active` computes the leaderboard's set again in SQL. Change both together.
- Never rewrite 17lands cube expansion names like `Cube - Planar` in `draft_events`. The cube boards split on them. `cube_variants.json` lists the cubes for the bot and the site.
