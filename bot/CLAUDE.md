# Discord bot

- User-facing strings used by more than one command live in `bot/commands/messages.py`. Services hold no user copy.
- **Acknowledge every Discord interaction before any work.** Discord fails a button, select, modal submit or slash command not acknowledged within 3 seconds. Make the answer or a defer the first await, before any query, API call, lock or message edit.
  - To edit the clicked message: `defer()`, then `edit_original_response`
  - To send a new reply: `defer(ephemeral=True, thinking=True)`, then `followup.send`, as in `apply_card_rsvp`. Leave out `ephemeral` for a public reply, because the followup can't change it
  - To open a modal: `send_modal` first, since it can't follow a defer
  - Work nobody is waiting on goes in `run_detached` after the answer
- **Batch edits to a message a crowd can click.** Queue the repaint through `RenderQueue` (`bot/discord_helpers.py`) and re-read state inside it. One edit per click hits Discord's edit limit.
- **Every Discord-facing change ends with how to look at it.** Close the reply with a `**Check on Discord:**` line: the exact `!test` invocation on the local test server, plus any clicks needed to reach the state that changed. Last line, nothing after it. Before writing it, have exactly one local bot running with autoreload: if `pgrep -f bot.main` finds none, start `.venv/bin/watchfiles --filter python '.venv/bin/python -u -m bot.main' bot` in the background and wait for `logged in as` in `logs/bot.log`. A passing test suite is not a look at the output, so don't open with pytest results. Read the state's branch in `bot/commands/test*.py` before naming it, never inferring from its name or docstring: confirm the subcommand exists, that its argument names and order match the handler signature, that any code you pass is a real stored value, and that the state truly reaches the change you made. A wrong invocation costs a round trip.

## Test server

- The dev server is the Discord server "LLU Test", `1465844083107827745`. Post to it with `DISCORD_BOT_TOKEN_TEST`, never `DISCORD_BOT_TOKEN`, which can be switched to production.

## Owner commands

- `!sync`: needed after changing a slash command's name, description or options
- `!guide`: needed after editing `bot/server_guide/*.md`, and when a new set channel is created
- `!test <word>`: previews in `bot/commands/test*.py`. A new render-only preview must be added to `PRODUCTION_SAFE_TESTS` to run on the production server
