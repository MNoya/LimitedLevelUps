---
name: triage-reports
description: Investigate the Discord player reports the owner flagged with 📝, which the bot filed into the Todoist ToDo section with the discord label. For each new one, find the cause in the code and prod data, leave an uncommitted fix on master when the fix is clear, and post the findings and any open questions as a Todoist comment. Reads prod, never writes it. Never commits, pushes or replies in Discord. Run it by hand as /triage-reports.
---

# triage-reports

When the owner reacts 📝 to a Discord message, the bot files it as a Todoist task in the LLU project's 🔧 ToDo section with the `discord` label. The title is the player's message. The description starts with `Reported by: <username>` and ends with the message's Discord link. This skill turns each new one into investigated work so the owner opens a finished diagnosis instead of a bare report.

Work in `/home/mnoya/Projects/Personal/DischordLeaderboard`. Read its `CLAUDE.md` and the project memory first: they hold the architecture, the conventions and where prod lives.

## 1. Find new reports

```bash
.venv/bin/python -m bot.scripts.todoist_reports list
```

It prints the `discord` tasks still in 🔧 ToDo. If the list is empty, reply `No new reports` and stop.

Each report also carries what was said around it in Discord, read with the prod bot token `DISCORD_BOT_TOKEN_PROD` from `.env`:

- `messages_before`: the last messages in the channel before the report, from everyone. A vague report like "at that time" or "this" usually points at one of them, such as a poll or a screenshot. Open an attachment URL when the answer is in the image.
- `owner_followups`: every message the owner sent in the channel after the report. The owner often answers the player right away and says what they will do, so treat these as the owner's decisions: build what they promised and drop the questions they already answered.

When these keys are missing or `discord_context` says unavailable, the token is missing or stale. Say so in chat, then triage from the title and ask for context in the comment.

## 2. Investigate each report

Move the report to 🚧 In Progress as you start on it, so the board shows it is being worked:

```bash
.venv/bin/python -m bot.scripts.todoist_reports start <task_id>
```

Treat the player's words as a symptom: the real cause is usually one step removed. The cause of the first report was a cube season declared from WotC's announced date while Arena opened the queues a week earlier.

- Read the code path that produces what the player sees, on the bot and on the site.
- Check prod read-only. `set -a; . ./.env.supabase; set +a` then `psql "$SUPABASE_DB_URL"` for SELECTs, or the site's public views over the REST API with the publishable key from `frontend/src/data/public-supabase-config.ts`. Never INSERT, UPDATE, DELETE or run DDL against prod.
- When a player says their drafts are missing, use the `fetch-player` skill.
- Check the hand-maintained registries a report often points at: `bot/sets.py`, `cube_variants.json`, `event_calendar.json`, `scoring_buckets.json` and `frontend/src/data/constants.ts`.
- The Discord link's channel tells where it was said. The message itself is the title. Read it together with `messages_before` and `owner_followups`, and ask for context in the comment only when those still leave it ambiguous.

Once you understand the problem or request, rename the card so the board reads as work rather than chat:

```bash
.venv/bin/python -m bot.scripts.todoist_reports rename <task_id> "<title>" <description_file>
```

- The title names the problem or the request in a few plain words, like `TRK Powered Cube season missing from the leaderboard` or `Remove the Pairings option from /draft`. Sentence case, no closing period, user mentions written as names.
- The description is the related discussion: the original message first, then the replies that matter from `messages_before` and `owner_followups`, one per line as `**author:** message`. Keep them verbatim, drop the unrelated chatter and write mentions as `@Name`. Describe an attachment only as far as you opened it.
- End the description with the original `Reported by:` line and the Discord link, unchanged.

Then rename this Claude session to the same title with `mcp__ccd_session_mgmt__set_session_title` and session_id `self`, so the sidebar names the work. When a run triages several reports, use the first report's title and add `and N more`.

## 3. Act on what you found

Pick one per report:

- **Clear fix.** Make it in the checkout, follow the repo conventions in `CLAUDE.md` and run the tests that cover the change. Leave the change uncommitted.
- **Needs a decision.** When the fix depends on product intent, copy wording or an architectural choice, write no code. Lay out the options with your recommendation first.
- **Working as intended or not reproducible.** Say what the player saw and why, with the evidence.

## 4. Post the findings

Write the comment to a file in your scratchpad, then:

```bash
.venv/bin/python -m bot.scripts.todoist_reports comment <task_id> <comment_file>
```

The report stays in 🚧 In Progress until its fix is committed. The owner reads it on mobile, so keep it to a few lines in this shape:

```
Cause: one or two sentences, with the evidence
Fix: what changed, tests run ✅/❌
Questions: only what the owner has to decide
Reply: a short message the owner can paste to the player
```

Drop the lines that don't apply. The reply line follows the owner's voice: conversational, a thank-you, the outcome stated plainly.

## Rules

- Never commit, push or merge.
- Never write to the prod database, Railway, Cloudflare or Discord.
- Never complete a task. The moves, the rename and the comments are the only writes to Todoist.
- Once the owner has the fix committed, the session that commits it ships the report with a `Commit: <subject>` line and one or two short bullets, which posts them and moves it to the top of 🚀 Shipped:
  ```bash
  .venv/bin/python -m bot.scripts.todoist_reports ship <task_id> <comment_file>
  ```
- Writing: plain prose, no em dashes, no parenthetical asides, no Oxford commas.

End with one line per report in chat: the title and what you left.
