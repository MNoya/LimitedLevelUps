# Backup plan, 2026-12-06

Decision: back up the database off-site every week, keeping the 4 newest dumps plus 2 monthly for about 2 months of history. Copy the trophy screenshots, pod 3-0 decks and `/trophy` posts, off-site too. Every other deck screenshot stays on Discord.

## What the app keeps and where

| Data | Lives in | Can it be rebuilt? | Protected |
|---|---|---|---|
| Players, pods, matches, decklists, draft logs, self-reported trophies, fantasy picks, P0P1 votes, Set Awards, tier lists, episode transcripts | Supabase Postgres, `public` schema | No. Pod data, votes and trophies exist nowhere else. Transcripts cost GPU time and Claude API calls to regenerate | Supabase daily backups for 7 days, plus the weekly dump once set up |
| `draft_events` and `player_stats` | Supabase Postgres | Mostly. `refresh_stats` re-pulls 17lands history, but only for players whose token is still valid | Same as above |
| Site logins | Supabase Postgres, `auth` schema | No. Players would sign in again | Same as above |
| Trophy screenshots: pod 3-0 decks and `/trophy` posts | Discord attachments. The `refresh-deck-url` edge function renews expired links through the original message | No | The weekly screenshot archive once set up |
| Other pod deck screenshots | Discord attachments | The deck itself is rebuilt from the stored card list, only the picture is lost | Discord. Lost only if the message, thread or channel is deleted, and mods archive pod threads without deleting them |
| Live card stats | Cloudflare KV `llu-card-stats` | Yes. The refresh cron writes them every 4 hours | Not needed |
| Avatars, podcast media, share images, 17lands cache, logs | External sources, the browser or local disk | Yes, or not worth keeping | Not needed |
| Code, `event_calendar.json`, static assets | GitHub | Yes | GitHub |
| Secrets and env vars | Railway, Cloudflare and GitHub settings plus the local `.env*` files | Rotated by `docs/disaster-recovery.md` | Only the local `.env*` files |

## Why the database needs an outside copy

Supabase Pro keeps 7 days of daily backups, restores roll the whole project back to that day, and its docs say deleting a project deletes its backups too. The project and its billing sit in Alex's org, so a failed payment, a compromised account or an accidental delete would take the data and every backup with it.

The weekly dump covers that. The 4 newest dumps plus the first dump of each of the 2 latest earlier months give 9 to 12 weeks of history for damage nobody notices within Supabase's 7 days. Much of the data, `draft_events` above all, can also be pulled again from 17lands, so the dumps matter most for what exists only here: pods, trophies, votes and transcripts.

## Only trophy screenshots get copied

The database already holds every pod deck's card list, so a lost screenshot loses the picture and not the deck. Trophy screenshots are the ones worth keeping: the 3-0 deck of each pod and every `/trophy` post. Measured on prod on 2026-12-06:

| | Count | Last 30 days |
|---|---|---|
| Pod deck screenshots, all | 3,990 | 544 |
| Pod deck screenshots, 3-0 | 500, one in eight | 82 |
| `/trophy` screenshots | 507 | 37 |

The trophy set is about 1,000 images at about 1.8 MB each, so about **1.8 GB today, growing about 215 MB a month**, about 4.4 GB a year from now. Copying every pod screenshot instead would be about 7 GB today and past R2's free 10 GB within a year. Cloudflare has no free cold storage: R2 Standard is free to 10 GB and then $0.015 per GB a month, and R2 Infrequent Access has no free tier.

## Setup

| Piece | What | Cost |
|---|---|---|
| Weekly dump | `python -m bot.scripts.backup_db --keep 4 --monthly 2` against the prod URL | Free on GitHub Actions or a local timer |
| Weekly trophy screenshot archive | `python -m bot.scripts.archive_screenshots` against the prod URL with the bot token, keeping the folder between runs so only new images download, then synced to R2 | Free on the same runner |
| Off-site storage | A Cloudflare R2 bucket on an account outside Alex's billing, such as the martinnoya account. Measured on 2026-12-06: the prod database is 348 MB, up from 276 MB on Oct 8, and its dump is 54 MB and takes under a minute. At about 36 MB of growth a month, 6 dumps are about 330 MB now and about 700 MB a year from now. With the trophy screenshots the bucket holds about 2.2 GB now and about 5 GB a year from now | Free within R2's 10 GB for about two years |

The refresh-cron Railway image has neither `pg_dump` nor an S3 client, so a scheduled GitHub Actions workflow is the simpler runner: the Ubuntu runner can install `postgresql-client-17` and already has the AWS CLI for R2. The fallback is a weekly systemd timer on the local machine that runs both scripts and syncs the folders to R2 with `rclone`. The screenshot archive only downloads images missing from its folder, so a GitHub Actions runner, which starts empty, should sync the folder down from R2 first.

**Restoring:** `pg_restore --no-owner --dbname=<target> <file>` restores a dump into an empty database. It reports one ignorable error because the `public` schema already exists. A restore into a fresh Supabase project needs `--schema public` unless the target's own `auth` tables are dropped first.

## The scripts

`bot/scripts/backup_db.py` dumps the `public` and `auth` schemas with `pg_dump --format=custom`, checks the file reads back through `pg_restore --list` and keeps the newest 4 plus the first dump of the latest earlier month. The password goes through `PGPASSWORD`, never the command line, the folder is 0700 and each dump 0600. Tested against the local database: a 32.8 MB dump of 41 tables restored into a scratch database with identical row counts. `pg_dump` must be version 17 or newer to dump the prod server, which runs PostgreSQL 17.6. A read-only run against prod on 2026-12-06 wrote a 54.1 MB dump of 67 tables.

`bot/scripts/archive_screenshots.py` downloads the screenshots of pod participants with 3 or more match wins into `<out-dir>/pod-trophies` and every `/trophy` screenshot into `<out-dir>/self-reported`, named by row id, skipping files already saved. It renews expired URLs through Discord's refresh endpoint with the bot token. Tested read-only against prod on 22 images.

## Your steps

1. Create an R2 bucket and an access key on an account you control.
2. Pick the runner: GitHub Actions with `SUPABASE_DB_URL`, `DISCORD_BOT_TOKEN` and the R2 keys as repo secrets, or a local systemd timer with `rclone`.
3. Store the `.env*` files in a password manager.
