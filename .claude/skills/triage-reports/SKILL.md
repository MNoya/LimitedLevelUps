---
name: triage-reports
description: Triage every card in the Todoist ToDo section that has not been triaged yet, the Discord player reports the owner flagged with 📝 and the owner's own cards. For each one, find the cause in the code and prod data, polish the card, leave an uncommitted fix on master when the fix is clear, post the findings as a Todoist comment, then ask the owner what to do with the open cards. Reads prod, never writes it. Never commits, pushes or replies in Discord. Run it by hand as /triage-reports.
---

# triage-reports

The LLU project's 🔧 ToDo section holds two kinds of card. When the owner reacts 📝 to a Discord message, the bot files it there with the `discord` label: the title is the player's message, and the description starts with `Reported by: <username>` and ends with the message's Discord link. The owner also adds cards of their own by hand. This skill turns every new card into investigated work so the owner opens a finished diagnosis instead of a bare note.

Work in `/home/mnoya/Projects/Personal/LimitedLevelUps`. Read its `CLAUDE.md` and the project memory first: they hold the architecture, the conventions and where prod lives.

## 1. Find the cards

```bash
.venv/bin/python -m bot.scripts.todoist_reports list
```

It prints every card in 🔧 ToDo that lacks the `triaged` label, and names the ones it skipped. A `triaged` card was already studied and waits for the owner to pick it up: don't investigate it, comment on it or ask about it unless the owner names it. If the list is empty, reply `No new cards` and stop.

A card with a Discord link also carries what was said around it in Discord, read with the prod bot token `DISCORD_BOT_TOKEN_PROD` from `.env`:

- `messages_before`: the last messages in the channel before the report, from everyone. A vague report like "at that time" or "this" usually points at one of them, such as a poll or a screenshot. Open an attachment URL when the answer is in the image.
- `owner_followups`: every message the owner sent in the channel after the report. The owner often answers the player right away and says what they will do, so treat these as the owner's decisions: build what they promised and drop the questions they already answered.

When these keys are missing or `discord_context` says unavailable, the token is missing or stale. Say so in chat, then triage from the title and ask for context in the comment.

## 2. Investigate each card

Leave the card in 🔧 ToDo while you investigate. Read its comments and attachments with the Todoist tools, since the owner's own cards often carry a screenshot instead of a description.

Treat the player's words as a symptom: the real cause is usually one step removed. The cause of the first report was a cube season declared from WotC's announced date while Arena opened the queues a week earlier.

- Read the code path that produces what the player sees, on the bot and on the site.
- Check prod read-only. `set -a; . ./.env.supabase; set +a` then `psql "$SUPABASE_READONLY_DB_URL"` for SELECTs, never `SUPABASE_DB_URL` and never a session-level `SET`, or the site's public views over the REST API with the publishable key from `frontend/src/data/public-supabase-config.ts`. Never INSERT, UPDATE, DELETE or run DDL against prod.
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
- A card without a Discord link keeps the owner's description unless it is empty, and gets no `Reported by:` line.

Then rename this Claude session to the same title with `mcp__ccd_session_mgmt__set_session_title` and session_id `self`, so the sidebar names the work. When a run triages several reports, use the first report's title and add `and N more`.

## 3. Act on what you found

Pick one per report:

- **Clear fix.** Make it in the checkout, follow the repo conventions in `CLAUDE.md` and run the tests that cover the change. Leave the change uncommitted, then move the card to 🚧 In Progress. This is the only move a run makes on its own:
  ```bash
  .venv/bin/python -m bot.scripts.todoist_reports start <task_id> <label> [<label> ...]
  ```
  Pass every label that fits: `bot` or `website` for where the change lives, `pods`, `leaderboard`, `tierlist` or `episodes` for the feature, `bug` when something was broken and `big` for a large change. The card keeps its `discord` label.
- **Needs a decision.** When the fix depends on product intent, copy wording or an architectural choice, write no code. Lay out the options with your recommendation first.
- **Working as intended or not reproducible.** Say what the player saw and why, with the evidence.

## 4. Post the findings

Write the comment to a file in your scratchpad, then:

```bash
.venv/bin/python -m bot.scripts.todoist_reports comment <task_id> <comment_file>
```

Commenting on a card in 🔧 ToDo also adds the `triaged` label, so the next run skips it. The owner removes the label to have it triaged again. The label drops when the card moves to 🚧 In Progress or 🚀 Shipped.

A card with a fix stays in 🚧 In Progress until it is committed. Every other card stays in 🔧 ToDo. The owner reads it on mobile, so keep it to a few lines in this shape:

```
Cause: one or two sentences, with the evidence
Fix: what changed, tests run ✅/❌
Questions: only what the owner has to decide
Reply: a short message the owner can paste to the player
```

Drop the lines that don't apply. The reply line follows the owner's voice: conversational, a thank-you, the outcome stated plainly.

## 5. Review with the owner

End the run with one line per card in chat, each led by an emoji for its state: the title and what you left. Put the findings the owner needs to decide in that closing reply, and ask about the open cards in the next-step box under it, with your recommendation first. A card with several separate decisions can use a question card instead, with short options only.

Act on the answers:

- **Build it:** make the fix, then move the card to 🚧 In Progress with its labels.
- **Defer or skip:** leave the card in 🔧 ToDo as it is.
- **Close it:** complete the card, only on the owner's word.

## Rules

- Never commit, push or merge.
- Never write to the prod database, Railway, Cloudflare or Discord.
- Complete a task only when the owner says to close it. Otherwise the moves, the rename and the comments are the only writes to Todoist.
- Once the owner has the fix committed, the session that commits it ships the report with a `Commit: <subject>` line and one or two short bullets, which posts them and moves it to the top of 🚀 Shipped:
  ```bash
  .venv/bin/python -m bot.scripts.todoist_reports ship <task_id> <comment_file>
  ```
- Writing: plain prose, no em dashes, no parenthetical asides, no Oxford commas.

