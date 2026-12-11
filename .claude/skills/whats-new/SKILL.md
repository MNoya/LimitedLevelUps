---
name: whats-new
description: Propose an entry for the website's What's New feed (frontend/src/data/whats-new.md) after a big website launch. Asks the user whether the launch earns an entry and how to word it, and writes the line only after they approve it. Never adds an entry on its own. Does not commit.
---

# whats-new

The What's New feed is the list of launches we would announce to the player base in Discord. It shows in the header panel and on `/whats-new`, and it stays short so every line is worth reading.

## Who decides

Claude asks the user before adding, editing or removing an entry.

1. Ask whether the launch earns an entry. One short question, with the launch named.
2. On a yes, propose two or three phrasings with the emoji, link and any subline, and let the user pick or rewrite.
3. Write the approved line exactly as approved.

## What earns an entry

- A big launch players can see on the website: a new page, a new game, a new tool or a feature they would talk about
- Never fixes, tweaks, polish, performance or internal tools
- Never bot-only or Discord-only changes
- Never owner-only or admin-only features
- Never per-set content that goes stale or repeats every set, like a Tier List for a new set or a set's P0P1 Challenge opening

## Format

```
## Dec 6, 2026
🎁 Introducing [LLU Wrapped 2026](/wrapped)
  See your year of drafts and share your story card on Discord
```

- A `## Mon D, YYYY` heading per day, newest day first
- One line per launch, led by one emoji that fits it
- An optional subline, indented two spaces, that tells players why they should care
- `[Label](/path)` links the feature's page whenever one exists, and `` `code` `` shows a command

## Wording

- Read the whole feed first and open each line in a way that fits it and doesn't echo its neighbors. Every line should carry the weight of an announcement worth making
- "!" only on a headline launch, and rarely
- No leading "The" and never "Added the"
- No ", with X" tail. The extra detail goes in the subline
- Capitalize named features: Pod Drafts, Tier List, P0P1 Challenge
- No em dashes, no Oxford comma and no closing period
