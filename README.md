# Limited Level-Ups

Leaderboard, Discord bot and website for the Limited Level-Ups community, a podcast, YouTube channel and Discord server for Magic: The Gathering Limited players.

Players link their [17lands](https://17lands.com) profile through Discord. The bot pulls their drafts, scores them and ranks players within the current Magic set.

- **Website**: https://limitedlevelups.com/, React, Vite, TanStack Query and Tailwind on Cloudflare Pages
- **Bot**: `discord.py` on Railway
- **Database**: Postgres on Supabase

Both deploy from `master`.

## Layout

```
bot/          Discord bot, 17lands integration, scheduled tasks, scoring in bot/scoring.py
alembic/      Database migrations
frontend/     Website
functions/    Cloudflare Pages Functions
supabase/     Supabase edge functions, config and migrations
docs/         Guides and runbooks
spec/         Feature specs
```

`scoring_buckets.json` and `cube_variants.json` at the root are registries the bot and the website both read.

## Local setup

```bash
docker run -d --name dischord-pg -p 5433:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=devpw -e POSTGRES_DB=dischord \
  postgres:17-alpine

python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/pre-commit install
cp .env.example .env
```

Fill in `DISCORD_BOT_TOKEN` in `.env`, then:

```bash
.venv/bin/alembic upgrade head
.venv/bin/python -m bot.scripts.seed_sets
.venv/bin/python -u -m bot.main
```

Website, on port 5173:

```bash
cd frontend && npm install && npm run dev
```

The website reads production data by default. To read the local database, run `.venv/bin/python -m bot.scripts.local_supabase_proxy` and start the website with `VITE_DATA_MODE=local`. `VITE_DATA_MODE=mock` uses bundled fixtures.

## Tests

```bash
.venv/bin/pytest bot/tests/
npm --prefix frontend test
```

The bot tests need Docker for a Postgres testcontainer, or a `TEST_DATABASE_URL`.

Conventions: `CLAUDE.md`, `bot/CLAUDE.md` and `frontend/CLAUDE.md`
