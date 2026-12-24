# Build Help evals

You own these evals: keep them working, add questions and labels, and improve the scripts without asking. `README.md` has the commands, the label sets and the latest results.

## When to run

- Only when the nudge rule, the format guess, the title prompt or one of their models changes, or when the owner asks for a review. Never in CI and not as part of the bot's tests.
- Update the results in `README.md` after a change that moves them, with the date.

## Safety

- The repo is public. Players' messages, names, screenshots and model answers stay in `data/`. Never quote them in a tracked file, a test or a commit message. A question is its Discord message id and its label, nothing else.
- Only read from Discord. Keep the pause between requests in `download.py`.
- Paid models run only through `claude -p`. Everything else stays on Cloudflare's free allowance of 10,000 neurons a day, which the live bot shares and which resets at 00:00 UTC. While the bot is live, keep title tests to one or two runs a day.

## Keeping the score honest

- Never change a label that says `"by": "owner"`. If one looks wrong, ask.
- Label new questions before looking at what the rule answered.
- Improve the rule from the failures in `train` only. Once you read the failures of an unseen set to change the rule, it no longer counts as unseen: say so in `README.md` and add a new set.
- Change the title prompt for a pattern across several posts, never for one bad title, and don't use a real post as its example. The owner refines the titles from the log-only week, so keep the rules few and general.
- The scripts import the bot's code. Never copy the rule or a prompt in here.
