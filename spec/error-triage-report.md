# Error triage report, 2026-12-06

## Scope and method

- Source: Railway stdout of the `DischordLeaderboard` service, read only with `railway logs <deployment> --since --until --json`.
- Window: 2026-11-29 14:25 UTC to 2026-12-06 15:30 UTC, ten deployments. Railway keeps about seven days of deploy logs on this plan, so the eleven older deployments in the 2-3 week range returned nothing. Each query caps at 500 lines, so the pull split time into slices until no slice hit the cap.
- Every WARNING, ERROR and CRITICAL line was grouped by logger site plus exception type. 256 distinct warning or error records in total, 20 of them carry a traceback or log at ERROR, which is what `error_alerts` treats as alertable.
- `refresh-cron` was sampled too: the tail of each of its recent deployments has no warnings or errors. It never posts to Discord.
- Prod database reads were refused by the session's permission policy, so the slot-roll bug below is diagnosed from logs and code alone.

## Alertable groups

These are the records the old `error_alerts` would page bot-spam with, after its existing drop list (Discord codes 10003, 10008, 30046, 50083 and aiohttp connection resets).

| Signature | Count | First seen | Last seen | Class | Example | Outcome |
|---|---|---|---|---|---|---|
| `IntegrityError` at `pod_daily_poll._roll_slot` via `fire_slot_expiry`: duplicate key on `uq_pod_signal_message_bucket_date` | 1 | 12-01 02:00 | 12-01 02:00 | Bug | `LATE\|TRK` for 2026-12-01 already exists on launcher 1577070954532831346 | Fixed |
| `HTTPException 50035` at `pod_rsvp._update_native_event`: "Cannot update start time of non-scheduled event" | 1 | 11-29 21:51 | 11-29 21:51 | Bug | postpone of native event 1576593427494346832 | Already fixed by da449647 on 11-29 |
| `NotFound 10062` at `pod_deck_color.DeckColorSelect.callback` | 2 | 12-05 19:30 | 12-05 19:30 | External, latency | defer sent at once, Discord answered Unknown interaction 5 to 11 s later | Log-only unless it repeats |
| `NotFound 10062` at `pod_tournament._handle_result_submission` defer | 2 | 12-05 19:38 | 12-05 19:38 | External, latency | same 10-minute window as above | Log-only unless it repeats |
| `NotFound 10015` at `pod_tournament._handle_result_submission` edit | 3 | 12-05 19:38 | 12-05 19:38 | External, follows the 10062 | result still recorded, only the reply edit failed | Log-only unless it repeats |
| `CancelledError` from `socketio` read loop | 1 | 11-29 21:12 | 11-29 21:12 | Shutdown noise | redeploy teardown | Dropped |

Records with a traceback that were already dropped by the existing list, kept here for the count:

| Signature | Count | First seen | Last seen | Class | Note |
|---|---|---|---|---|---|
| `HTTPException 50083` at `pod_launch._retire_registered_message` | 33 | 11-29 22:25 | 12-06 15:00 | Wasted work | The daily launcher retire pass fetches and edits cards inside archived threads. Fixed to skip archived threads |
| `NotFound 10008` for launcher 1577543981355769918 at `_rerender_poll` and `_close_launcher_message` | 4 | 12-02 15:00 | 12-05 15:00 | Data, self-limiting | The 12-02 launcher message was deleted. The close pass retries it daily until `LAUNCHER_CLOSE_LOOKBACK_DAYS` runs out, so it stops on its own |
| `HTTPException 50083` in `pod_draft_manager._on_disconnect` | 1 | 12-03 02:53 | 12-03 02:53 | Wasted work | same archived-thread edit during pod teardown |

## Warnings without a traceback

These never page, but two of them hide real problems.

| Signature | Count | First seen | Last seen | Class | Note |
|---|---|---|---|---|---|
| APScheduler `Run time of job ... was missed by 0:00:01.x` | 23 | 11-30 07:00 | 12-05 18:00 | Bug | The skipped job never runs. 19 of them at 18:00 UTC and 4 at 07:00 UTC, every day: `fire_watch_party` 8, `fire_underfill` 7, `fire_slot_underfill` 4, `fire_prerelease_post` 4. Pod underfill nudges were silently lost. Fixed |
| discord.py `We are being rate limited` | 44 | 11-29 18:49 | 12-06 15:00 | Load | Mostly at 15:00 UTC when the daily launcher posts and retires the previous cards, plus `thread-members` PUTs while seating a pod. The archived-thread skip removes part of the 15:00 burst |
| `socketio` "Server sent close packet" | 28 | 11-29 21:12 | 12-06 02:00 | By design | Draftmancer socket teardown after every pod |
| `[VOICE] invite_failed guest=True` | 23 | 11-29 19:34 | 12-05 19:20 | By design | The community server refuses guest invites, so every voice invite costs one failed request before the plain invite. See open decisions |
| `[DRAFT] players_disconnected` | 20 | 11-29 19:11 | 12-03 23:01 | Player behaviour | Drafters dropping from Draftmancer |
| `PyNaCl`/`davey` not installed | 18 | 11-29 21:12 | 12-06 14:29 | Boot noise | Logged by discord.py on every start; voice audio is unused |
| `... not found` for a deleted pod from a reminder or underfill job | 5 | 11-29 22:50 | 11-30 18:20 | Handled | A job firing for a pod canceled earlier; the handler skips it |

## What was fixed

- **Slot roll race.** Every format of a launcher slot shares one start time, so each format's `fire_slot_expiry` fires in the same second and each calls `_roll_slot`. Two rolls ran at once in worker threads, both saw no open next-day row and both inserted one; the second hit the unique key and crashed its job before clearing its nudges. `_roll_slot` now holds an `asyncio.Lock`, so the second roll runs after the first and re-uses its rows, which `roll_slot_forward_sync` already does idempotently. No test: the fix is a lock around existing idempotent code, and a race test would only exercise asyncio.
- **Skipped scheduler jobs.** `AsyncIOScheduler()` ran with APScheduler's default one-second misfire grace. When several jobs share a minute their synchronous parts hold the loop for just over a second, and every coroutine job started after that is dropped with only a WARNING. The scheduler now uses a 30-second grace with `coalesce=True`, so a job that starts a second late runs a second late. 30 seconds covers the observed 1.0 to 1.3 s stalls while a job armed for a time minutes in the past is still skipped as before.
- **Archived threads in the retire pass.** `_retire_registered_message` returns early when the resolved channel is an archived thread, which saves a fetch and a failing edit per old pod every morning.

## Alerting changes in `bot/services/error_alerts.py`

The existing design already batched one embed per 30-second flush and reported each fingerprint once per 30-minute cooldown with the count it gathered while silent. The changes keep that and add three things:

- **Signature is exception type plus crash site.** A field reads like `IntegrityError at bot/tasks/pod_daily_poll.py:2122 _roll_slot ×2`, and two different failures at one line no longer merge into one count.
- **External errors stay log-only until they repeat.** Network and upstream failures alert only when the same signature happens three times inside the cooldown window; fewer than three are dropped from the alert queue once the window passes. A persisting outage still pages, a single blip only logs. External means: aiohttp client errors, timeouts, `requests` connection errors and timeouts, `requests` and `urllib` 5xx responses, `urllib` URL errors, socket.io connection errors, Discord 5xx and 429, and Discord codes 10062 and 10015, the expired-interaction pair that only appears when Discord or the loop is slow.
- **Cancellation is dropped.** `asyncio.CancelledError` only shows up during teardown.

One test covers the new branch: an external error is quiet below the threshold and due at it.

## Follow-up: the one-second stalls at 18:00 and 07:00 UTC

**Cause.** Measuring how late each APScheduler job started against its scheduled time shows a step of about 250 ms after every start of `fire_roster_reminder`, `fire_underfill` and `open_ondemand_lobby`. Each of them opens its first `SessionLocal()` directly on the event loop. One pre-ping, query and rollback against Supabase costs about 250 ms of round trips, and nothing else can run during them. The stalls are not specific to 07:00 and 18:00. Those are the minutes when the most pod jobs share a start: 18:00 UTC is 13:00 ET, an hour before the 14:00 ET pods, when the T-1h underfill checks, roster reminders and set-channel jobs line up. On 2026-12-03 at 18:00, three roster reminders and two underfill checks in a row pushed `fire_watch_party` 1.25 s late. 07:00 UTC is 02:00 ET, when `archive_past_threads` starts together with the hourly jobs. Minutes with lobby opens show the same 250 ms steps.

**Fix.** The DB check at the top of those three jobs, and the status write in `open_ondemand_lobby`, now run in `asyncio.to_thread`, reusing the existing `_load_event_for_roster_by_id` and `_load_event_by_id_for_nudge` helpers where one already loaded the same row. The checks and their order are unchanged. With the misfire grace from the first pass, a stall can no longer drop a job, and these jobs no longer cause one.

**Still on the loop.** About 60 other async functions open `SessionLocal()` inline, mostly slash-command and button handlers, which run one at a time per click and do not stack the way scheduled jobs do. Moving them is a wider refactor and was left alone. The busiest candidates are `leaderboard`, `pod_tournament.save_deck_colors` and `live_deck_state_lookup`, and `pod_draft_manager._mark_socket_status`.

## Follow-up: guest voice invites

Every voice offer on prod asked Discord for a guest invite first and was refused, 23 times out of 23, before the plain invite worked 23 times out of 23. Discord refuses guest invites on Community servers. `voice_invite_url` now skips the guest attempt when the guild lists the `COMMUNITY` feature, so prod sends one request per offer and a non-Community test server still gets the guest invite. A test covers the skip.

## Needs your decision

1. **The external threshold of 3.** It is a guess from one week of data where no external error repeated more than three times. Raise it if bot-spam still gets blips.
2. **Log retention.** Railway kept only seven days, so this report covers one week, not the 2-3 weeks asked for. A longer view needs either a higher Railway plan or shipping logs elsewhere.
3. **The remaining inline `SessionLocal()` calls in async handlers.** Worth a dedicated pass if interaction latency becomes a complaint.
