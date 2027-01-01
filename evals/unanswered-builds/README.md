# Build Help evals

These check the three decisions of the What's the Build nudge against real questions, by running the bot's own code.

| What | Script | How it's judged |
|---|---|---|
| Did anyone help within the hour? | `score.py` | Scored against labels |
| Does the post ask for anything? | `check_asks_nothing.py` | Scored against labels |
| Which format is the deck? | `check_formats.py` | By eye |
| How many nudges would arrive together? | `check_load.py` | Counted from past messages |
| What is the thread called? | `check_titles.py` | Code checks, labels and a Haiku judge |

## No player content in git

The repo is public, so only the harness is tracked. `labels.json` stores each question as its Discord message id and its right answer. Messages, screenshots and model answers live in `data/`, which git ignores, and can be downloaded again. A question its player deletes is lost: `download.py` lists those and `score.py` skips them.

## Run

From the project root. The downloads only read, and need `DISCORD_BOT_TOKEN_PROD` in `.env`.

```bash
export PYTHONPATH=.
python evals/unanswered-builds/download.py              # messages, about 3 minutes
python evals/unanswered-builds/download.py --images     # screenshots, only for the labeling page
python evals/unanswered-builds/score.py
python evals/unanswered-builds/check_formats.py 16
python evals/unanswered-builds/check_asks_nothing.py    # uses the free AI allowance
python evals/unanswered-builds/check_load.py
python evals/unanswered-builds/check_titles.py --write-again
```

`download.py 2026-04-01` goes back further than the labeled questions.

## The labels

| Set | Questions | Used for |
|---|---|---|
| `train` | 30 | Reading failures and improving the rule |
| `test` | 30 | Checking an improvement |
| `fresh`, `older` | 80 | Unseen, for the final score. Don't read their failures to improve the rule |
| `week` | 23 | The log-only week of 2026-12-24. Its failures were read on 2026-12-31, so it no longer counts as unseen |

`by` says who labeled each one. The owner did 46, including all of `week`, and Claude Opus the rest, before seeing any score.

- **Precision:** of the nudges sent, how many were deserved
- **Recall:** of the unanswered questions, how many got a nudge

## Titles

`title_labels.json` has 60 posts chosen at random, apart from the ones above. The owner and Claude Opus each mark the bot's title good or bad, with a reason when it's bad, without seeing the other's answer, with `label_server.py titles`. A mark is tied to a hash of the title, so it stops counting when a new prompt writes a different one.

The title style is still open. The owner will refine it after reading a week of real titles from the log.

The last 20 posts in the file were used to write the prompt. The first 40 were not, so the score that counts is theirs.

| Titles | Owner's good | Notes |
|---|---|---|
| Version 1, Qwen 3.8 27B | 13 of 20 | Fell back to the player's name when the post had a request, missed the standout card |
| Version 2, Gemma 4 26B | Not marked | Too long, read like sentences |
| Version 3, Gemma 4 26B, 2026-12-24 | Not marked yet | Headlines under 50 characters, the standout card first, color pairs written one way, the player's name when no colors or card open the title |

On version 1, Claude Opus agreed with the owner on 13 of 20 and Haiku on 12, so neither replaces the owner's marks yet.

A prompt of 200 words instead of 700 was tried with Haiku on 2026-12-24. It got 13 titles flagged by the code checks, against 7 with the full prompt, and Haiku's titles were not better than Gemma's 5. Still to try with Gemma.

Haiku judges every title with `title_judge.txt`. Trust its number only while it agrees with the owner on most of the titles they both judged. `check_titles.py` prints that agreement.

## Results, 2026-12-24

On the 80 unseen questions, 28 of which deserved a nudge:

| Detector | Precision | Recall |
|---|---|---|
| Nudge when nobody else wrote | 86% | 43% |
| **The bot's rule** | **89%** | **89%** |
| Gemma 4 26B | 86% to 89% | 86% to 89% |
| Haiku 5.5 | 87% to 90% | 93% |
| Sonnet 5.6 | 90% | 93% |

One or two questions of difference mean nothing at this size. The format guess was right on 14 of 16 screenshots.

## Results, 2026-12-31

The log-only week, labeled by the owner: the bot's rule had 75% precision and 100% recall, with 9 of 12 nudges deserved. All three wrong nudges went to players who were not asking for help.

An unanswered post is now skipped when the title model answers `NONE`, which means the post asks nothing. `check_asks_nothing.py` compares both on every label:

| Set | Deserved before | Deserved after | Deserved ones lost |
|---|---|---|---|
| `train` | 10 of 11 | 9 of 10 | 1 |
| `test` | 13 of 14 | 13 of 14 | 0 |
| `fresh` | 16 of 18 | 16 of 18 | 0 |
| `older` | 9 of 10 | 8 of 8 | 1 |
| `week` | 9 of 12 | 9 of 10 | 0 |
| **All** | **57 of 65** | **55 of 60** | **2** |

A failed call or a post without text still gets a nudge. The week's 20 titles were all good for the owner. The format guess was right on 16 of 18 screenshots. Both mistakes were Theros decks called cube, because the bot had no card list for that set.

`bot/data/older_set_cards.json` now has the card names of the older Arena sets without 17lands stats in the repo, from Scryfall. Both Theros decks are now right. On 133 labeled screenshots, no other guess changed.

Two title prompts were tried on 60 posts and not kept: a rule against joining two questions, and two more examples. The examples fixed 3 of 5 weak titles and made several good ones flatter. The title prompt also decides whether a post asks for anything, so run `check_asks_nothing.py` after any change to it.

## Busy days, to solve before release

The nudge was built and tested in a quiet week. When many players ask and few get an answer, as on the first days of a set, the bot could post many nudges in a row, each one pinging a different player. That would look like spam.

`check_load.py` counts it on past messages. From 2026-10-01 to 2026-12-31, which includes the Star Trek release but not the first two days of Reality Fracture:

| | With the help players really got | If nobody answered anyone |
|---|---|---|
| Most nudges in 5 minutes | 2 | 3 |
| Most nudges in 1 hour | 3 | 6 |
| Most nudges in 12 hours | 9 | 28 |
| Busiest day | 11 | 40 |

Before the first release day with the nudge on:

- Decide what happens when several nudges are due together. The owner's idea is one message that mentions every waiting player, with buttons that answer each one differently.
- Decide if there is a limit per hour or per day, and who is nudged first.
- Run `check_load.py` again with the next release day in the data.
- Test five nudges due in the same check on the test server.

## The log-only trial

`trial.py` collects the bot's `build-nudge:` lines from every Railway deploy into `data/trial_log.json` and writes `data/trial_report.md`: totals, then each question with its format, title, text, label and how long direct help took. Run `download.py` first so the texts and times are there.

Railway keeps logs for about 7 days and splits them by deploy, so run `trial.py` at least twice during a one-week trial. It only adds what is new. A `format=None` or `title=None` can mean that the AI found nothing or that the call failed. The report counts the failed calls.

## Changing the rule

1. Read the failures of `train` and change `bot/services/build_questions.py`.
2. Run `score.py`. An improvement has to hold on `test` and on the unseen sets.
3. When two versions nearly always agree, more random questions won't tell them apart. `disagreements.py master` lists the questions where the rule differs from the one on `master`. Read those.

## Other tools

- `run_model.py haiku fresh older` answers the same questions with a model, and `score.py` then shows it next to the rule. `haiku` and `sonnet` use `claude -p`, for evals only. `gemma` and `qwen` use Cloudflare's free allowance.
- `new_set.py week 80 2026-12-26` picks up to 80 unlabeled questions for a new set, asked since that date. The date is optional.
- `label_server.py week` opens the labeling page for a set, also on the local network.

## Limits

- Posts without an attachment or deck link are not covered.
- The bot also checks whether someone helped in the post's own Discord thread. These evals don't.
- Opus labeled most questions, so Claude models may score a little high.
