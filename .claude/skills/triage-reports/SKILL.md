---
name: triage-reports
description: Triage the untriaged cards in the Todoist ToDo section, both Discord player reports the owner flagged with 📝 and the owner's own cards. For each one, find the cause in the code and prod data, polish the card, leave an uncommitted fix on master when the fix is clear, and post the findings as a Todoist comment. Reads prod, never writes it. Never commits or pushes. Run it by hand as /triage-reports.
---

# triage-reports

Turn each new card in 🔧 ToDo into investigated work. Scripts run as `.venv/bin/python -m bot.scripts.todoist_reports <command>`, written below as `reports <command>`.

## 1. Find the cards

`reports list` prints every ToDo card without the `triaged` label. Leave `triaged` cards alone unless the owner names one. If the list is empty, reply `No new cards` and stop.

A card with a Discord link also carries:

- `messages_before`: what was said in the channel before the report. Vague words like "this" usually point at one of these. Open an attachment when the answer is in the image.
- `owner_followups`: what the owner said after it. Treat these as decisions: build what they promised and don't ask what they already answered.

If they are missing, the token `DISCORD_BOT_TOKEN_PROD` is missing or stale. Say so in chat and triage from the title.

## 2. Investigate

- The player's words are a symptom. Read the code path that produces what they see, on the bot and on the site.
- Read the card's comments and attachments. The owner's own cards often hold only a screenshot.
- Check git and prod first: the work may already be done.
- Query prod with `set -a; . ./.env.supabase; set +a` then `psql "$SUPABASE_READONLY_DB_URL"`, SELECT only. Never use `SUPABASE_DB_URL` or a session-level `SET`.
- Use the `fetch-player` skill when drafts are missing.
- Check the hand-kept registries: `bot/sets.py`, `cube_variants.json`, `event_calendar.json`, `scoring_buckets.json` and `frontend/src/data/constants.ts`.

Then run `reports rename <task_id> "<title>" <description_file>`:

- Title: the problem or request in a few plain words, like `Remove the Pairings option from /draft`.
- Description: the messages that matter, verbatim, one per line as `**author:** message`, then the original `Reported by:` line and Discord link. Keep the owner's own description on a card without a link.

Give this session the same title with `set_session_title`, adding `and N more` for several cards.

## 3. Act

- **Clear fix:** make it, run its tests and leave it uncommitted. Then `reports start <task_id> <label> [<label> ...]` moves the card to 🚧 In Progress. Labels: `bot` or `website`, `pods`, `leaderboard`, `tierlist` or `episodes`, plus `bug` or `big` when they fit.
- **Needs a decision:** write no code. Give the options, your recommendation first.
- **Working as intended or not reproducible:** say what the player saw and why.

## 4. Comment once

`reports comment <task_id> <comment_file>` posts the findings and marks a ToDo card `triaged`. The owner reads it on mobile. Use only the lines that apply:

```
Cause: one or two sentences, with the evidence
Fix: what changed
Questions: only what the owner has to decide
```

- No commit, push, deploy or test status. Assume the owner pushes.
- No reply drafted for the player, on the card or in chat.
- No further comment when wording or details change later. The ship comment covers the final state.

## 5. Finish

End with one line per card in chat, led by an emoji for its state, then ask what the owner has to decide. Cards they defer stay in 🔧 ToDo.

The session that commits a fix runs `reports ship <task_id> <comment_file>`, which moves the card to 🚀 Shipped. The comment is `Commit: <subject>` and one or two short bullets on what changed.

## Rules

- Commit only when the owner asks. Never push.
- Never write to the prod database, Railway, Cloudflare or Discord.
- Complete a card only on the owner's word.
