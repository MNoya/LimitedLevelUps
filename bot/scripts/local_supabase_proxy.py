"""Dev-only PostgREST-shaped proxy over docker postgres. See spec/pod-draft-replays.md for setup."""

from __future__ import annotations

import asyncio
import datetime
import decimal
import json
import logging
import os
import re
import uuid
from collections.abc import Iterable
from typing import Any

from aiohttp import web
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from bot.config import OWNER_DISCORD_ID, PRODUCTION_GUILD_ID, settings

from bot.services.seventeenlands import SeventeenLandsClient
from bot.services.discord_rest import DiscordRest
from bot.services.site_join import JOIN_ERROR_STATUS, SiteIdentity, SiteJoin
from bot.services.wrapped_share import FIRST_WRAPPED_YEAR, MAX_IMAGE_BYTES, SHARE_HTTP_STATUS, WrappedShare
from bot.services.tracker_arena_sync import (
    create_sync_key,
    revoke_sync_key,
    save_arena_sync,
    sync_key_status,
    user_id_for_key,
)
from bot.services.tracker_detail import run_tracker_refresh
from bot.services.discord_attachments import refresh_attachment_urls
from bot.services.pod_deck_correction import save_deck_edit
from bot.services.transcript_cards import apply_transcript_edit


log = logging.getLogger(__name__)

_ALLOWED_VIEWS = {
    "public_daily_sealed_best_builds",
    "public_daily_sealed_builds",
    "public_daily_sealed_pools",
    "public_color_events",
    "public_colors_summary",
    "public_pod_archetype_stats",
    "public_pod_calendar",
    "public_pod_card_stats",
    "public_pod_card_decks",
    "public_pod_championship_rsvps",
    "public_pod_championships",
    "public_pod_championship_seeds",
    "public_cube_seasons",
    "public_cube_season_breakdown",
    "public_cube_season_events",
    "public_episodes",
    "public_fantasy_bracket_picks",
    "public_fantasy_event_state",
    "public_fantasy_lineup_flags",
    "public_fantasy_lineups",
    "public_fantasy_players",
    "public_fantasy_results",
    "public_fantasy_standings",
    "public_episode_transcripts",
    "public_leaderboard",
    "public_p0p1_ballots",
    "public_p0p1_pick_stats",
    "public_p0p1_ratings",
    "public_player",
    "public_player_draft_events",
    "public_player_format_breakdown",
    "public_player_pod_stats",
    "public_pod_draft_event_matches",
    "public_pod_draft_event_participants",
    "public_pod_draft_events",
    "public_pod_draft_log",
    "public_pod_draft_replays",
    "public_pod_player_matches",
    "public_pod_scoring",
    "public_recent_trophies",
    "public_self_reported_events",
    "public_set_poll_results",
    "public_set_poll_status",
    "public_set_tier_ranking",
    "public_set_review_card_mentions",
    "public_sets",
}

_OP_PATTERN = re.compile(r"^(eq|neq|lt|lte|gt|gte|like|ilike|in)\.(.+)$", re.DOTALL)

# Writable tracker tables and their primary keys. Prod scopes these with RLS on auth.uid();
# there is no auth here, so every row is forced onto one dev user
_TRACKER_TABLES = {
    "tracker_draft_notes": ("user_id", "draft_event_id"),
    "tracker_match_notes": ("user_id", "draft_event_id", "match_number"),
    "tracker_collection": ("user_id", "set_code", "card_name"),
    "tracker_collection_syncs": ("user_id", "synced_at"),
    "tracker_set_economy": ("user_id", "set_code"),
    "fantasy_picks": ("user_id", "event_code", "slot", "from_round"),
    "fantasy_bracket_picks": ("user_id", "event_code", "position"),
    "daily_sealed_builds": ("user_id", "day"),
    "daily_sealed_votes": ("user_id", "day"),
    "set_poll_ballots": ("user_id", "year", "set_code"),
    "set_tiers": ("user_id", "set_code"),
}
DEV_USER_ID = "00000000-0000-4000-8000-000000000001"
DEV_JWT_CLAIMS = json.dumps({"sub": DEV_USER_ID})
# public_my_player_accounts scopes itself with auth.jwt(), which does not exist here,
# so serve the same shape for whichever player the dev identity points at
DEV_DISCORD_ID = os.environ.get("DEV_DISCORD_ID", str(OWNER_DISCORD_ID))
MY_ACCOUNTS_SQL = """
    SELECT p.slug, pa.id AS account_id, pa.name AS account_name, count(de.id) AS events
    FROM player_accounts pa
    JOIN players p ON p.id = pa.player_id
    LEFT JOIN draft_events de ON de.account_id = pa.id
    WHERE p.discord_id = :discord_id
    GROUP BY p.slug, pa.id, pa.name
    ORDER BY count(de.id) DESC
"""
MY_PLAYER_SQL = "SELECT slug FROM players WHERE active AND discord_id = :discord_id"
PLAYER_SET_TIERS_SQL = """
    SELECT p.slug, t.set_code, t.score, t.position, p.display_name, NULL AS avatar_url, t.step
    FROM set_tiers t
    JOIN players p ON p.active AND p.discord_id = :discord_id
    WHERE t.user_id = :dev_user
"""
DEV_IDENTITY = SiteIdentity(
    DEV_DISCORD_ID,
    os.environ.get("DEV_USERNAME", "localdev"),
    os.environ.get("DEV_DISPLAY_NAME", "Local Dev"),
    None,
)


def _json_default(value: Any) -> Any:
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.isoformat()
    if isinstance(value, decimal.Decimal):
        return float(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    raise TypeError(f"cannot serialize {type(value).__name__}")


def _build_where(query: Iterable[tuple[str, str]]) -> tuple[str, dict[str, Any]]:
    """Every pair is ANDed, so a column filtered twice (a date range) keeps both bounds"""
    clauses: list[str] = []
    params: dict[str, Any] = {}
    for key, raw in query:
        if key in {"select", "order", "limit", "offset"}:
            continue
        if key == "or":
            alternatives = []
            for term in raw.strip().removeprefix("(").removesuffix(")").split(","):
                column, _, filter_expr = term.partition(".")
                clause = _filter_clause(column, filter_expr, params)
                if clause:
                    alternatives.append(clause)
            if alternatives:
                clauses.append(f"({' OR '.join(alternatives)})")
            continue
        clause = _filter_clause(key, raw, params)
        if clause:
            clauses.append(clause)
    return (" AND ".join(clauses), params)


def _filter_clause(column: str, raw: str, params: dict[str, Any]) -> str | None:
    m = _OP_PATTERN.match(raw)
    if not m:
        return None
    op, value = m.group(1), m.group(2)
    if op == "in":
        items = value.strip()
        if items.startswith("(") and items.endswith(")"):
            items = items[1:-1]
        parts = [p.strip().strip('"') for p in items.split(",") if p.strip()]
        if not parts:
            return None
        binds = []
        for part in parts:
            bind = f"p{len(params)}"
            params[bind] = part
            binds.append(f":{bind}")
        return f'"{column}" IN ({", ".join(binds)})'
    sql_op = {"eq": "=", "neq": "!=", "lt": "<", "lte": "<=", "gt": ">", "gte": ">=", "like": "LIKE", "ilike": "ILIKE"}[
        op
    ]
    bind = f"p{len(params)}"
    params[bind] = value
    return f'"{column}" {sql_op} :{bind}'


async def _handle_view(request: web.Request) -> web.Response:
    view = request.match_info["view"]
    if view in _TRACKER_TABLES:
        return await _handle_tracker(request, view)
    if view == "public_my_player":
        with request.app["engine"].connect() as conn:
            rows = conn.execute(text(MY_PLAYER_SQL), {"discord_id": DEV_DISCORD_ID}).mappings().all()
        return web.json_response([dict(r) for r in rows])
    if view == "public_player_set_tiers":
        where_sql, params = _build_where(request.query.items())
        sql = f"SELECT * FROM ({PLAYER_SET_TIERS_SQL}) tiers" + (f" WHERE {where_sql}" if where_sql else "")
        params |= {"discord_id": DEV_DISCORD_ID, "dev_user": DEV_USER_ID}
        with request.app["engine"].connect() as conn:
            rows = conn.execute(text(sql), params).mappings().all()
        return web.json_response([dict(r) for r in rows])
    if view == "public_my_player_accounts":
        with request.app["engine"].connect() as conn:
            rows = conn.execute(text(MY_ACCOUNTS_SQL), {"discord_id": DEV_DISCORD_ID}).mappings().all()
        return web.Response(
            body=json.dumps([dict(r) for r in rows], default=_json_default), content_type="application/json"
        )
    if view not in _ALLOWED_VIEWS:
        return web.json_response({"error": f"view {view!r} not allowed"}, status=403)
    if request.method != "GET":
        return web.json_response({"error": f"{view!r} is read-only"}, status=405)

    engine = request.app["engine"]
    cols = request.query.get("select", "*")
    where_sql, params = _build_where(request.query.items())

    sql = f"SELECT {cols} FROM {view}"
    if where_sql:
        sql += f" WHERE {where_sql}"
    sql += _page_sql(request)

    with engine.begin() as conn:
        conn.execute(text("SELECT set_config('request.jwt.claims', :claims, true)"), {"claims": DEV_JWT_CLAIMS})
        rows = conn.execute(text(sql), params).mappings().all()
    body = json.dumps([dict(r) for r in rows], default=_json_default)
    return web.Response(body=body, content_type="application/json")


def _page_sql(request: web.Request) -> str:
    sql = ""
    order = request.query.get("order")
    if order:
        sql += f" ORDER BY {_order_by_sql(order)}"
    limit = request.query.get("limit")
    if limit and limit.isdigit():
        sql += f" LIMIT {int(limit)}"
    offset = request.query.get("offset")
    if offset and offset.isdigit():
        sql += f" OFFSET {int(offset)}"
    return sql


def _order_by_sql(order: str) -> str:
    terms = []
    for term in order.split(","):
        col, _, modifiers = term.partition(".")
        direction = modifiers.split(".")[0].upper()
        terms.append(f'"{col}" {direction if direction in {"ASC", "DESC"} else "ASC"}')
    return ", ".join(terms)


async def _handle_tracker(request: web.Request, table: str) -> web.Response:
    engine = request.app["engine"]
    pk = _TRACKER_TABLES[table]

    if request.method == "GET":
        where_sql, params = _build_where(request.query.items())
        sql = f'SELECT {request.query.get("select", "*")} FROM {table} WHERE "user_id" = :dev_user'
        params["dev_user"] = DEV_USER_ID
        if where_sql:
            sql += f" AND {where_sql}"
        sql += _page_sql(request)
        with engine.connect() as conn:
            rows = conn.execute(text(sql), params).mappings().all()
        return web.Response(
            body=json.dumps([dict(r) for r in rows], default=_json_default), content_type="application/json"
        )

    if request.method == "DELETE":
        where_sql, params = _build_where(request.query.items())
        sql = f'DELETE FROM {table} WHERE "user_id" = :dev_user'
        params["dev_user"] = DEV_USER_ID
        if where_sql:
            sql += f" AND {where_sql}"
        with engine.begin() as conn:
            conn.execute(text(sql), params)
        return web.Response(status=204)

    payload = await request.json()
    rows = payload if isinstance(payload, list) else [payload]
    if not rows:
        return web.Response(status=204)

    with engine.begin() as conn:
        for row in rows:
            values = {key: _json_param(value) for key, value in {**row, "user_id": DEV_USER_ID}.items()}
            cols = list(values)
            col_sql = ", ".join(f'"{c}"' for c in cols)
            bind_sql = ", ".join(f":{c}" for c in cols)
            updates = [c for c in cols if c not in pk]
            set_sql = ", ".join(f'"{c}" = EXCLUDED."{c}"' for c in updates)
            conflict_sql = ", ".join(f'"{c}"' for c in pk)
            sql = f"INSERT INTO {table} ({col_sql}) VALUES ({bind_sql}) ON CONFLICT ({conflict_sql}) "
            sql += f"DO UPDATE SET {set_sql}" if updates else "DO NOTHING"
            conn.execute(text(sql), values)
    return web.Response(status=204)


def _json_param(value: Any) -> Any:
    return json.dumps(value) if isinstance(value, dict) else value


def _run_refresh(sessions: sessionmaker, set_code: str | None, event_id: str | None) -> dict:
    with sessions() as session:
        return run_tracker_refresh(session, DEV_DISCORD_ID, set_code, event_id)


async def _handle_refresh(request: web.Request) -> web.Response:
    set_code = request.query.get("set_code")
    event_id = request.query.get("event_id")
    result = await asyncio.to_thread(_run_refresh, request.app["sessions"], set_code, event_id)
    return web.json_response(result)


def _run_sync_key_action(sessions: sessionmaker, method: str) -> dict:
    actions = {"GET": sync_key_status, "POST": create_sync_key, "DELETE": revoke_sync_key}
    with sessions() as session:
        return actions[method](session, DEV_USER_ID)


async def _handle_sync_key(request: web.Request) -> web.Response:
    return web.json_response(await asyncio.to_thread(_run_sync_key_action, request.app["sessions"], request.method))


def _save_arena_sync(sessions: sessionmaker, key: str, body: bytes) -> dict | None:
    with sessions() as session:
        user_id = user_id_for_key(session, key)
        return save_arena_sync(session, user_id, body) if user_id else None


async def _handle_arena_sync(request: web.Request) -> web.Response:
    key = request.headers.get("Authorization", "").removeprefix("Bearer ")
    result = await asyncio.to_thread(_save_arena_sync, request.app["sessions"], key, await request.read())
    if result is None:
        return web.json_response({"error": "unknown sync key"}, status=401)
    return web.json_response(result)


def _save_transcript(sessions: sessionmaker, key: str, incoming: list[dict]) -> tuple[str, int] | list[dict]:
    with sessions() as session:
        return apply_transcript_edit(session, key, incoming)


async def _handle_transcript_edit(request: web.Request) -> web.Response:
    incoming = await request.json()
    if not isinstance(incoming, list):
        return web.json_response({"error": "expected a segments array"}, status=400)
    result = await asyncio.to_thread(_save_transcript, request.app["sessions"], request.match_info["key"], incoming)
    if isinstance(result, tuple):
        message, status = result
        return web.json_response({"error": message}, status=status)
    return web.json_response({"ok": True, "segments": result})


def _save_deck(sessions: sessionmaker, event_id: str, seat: int, incoming: object) -> dict | tuple[str, int]:
    with sessions() as session:
        return save_deck_edit(session, event_id, seat, incoming, DEV_DISCORD_ID, staff=True)


async def _handle_deck_edit(request: web.Request) -> web.Response:
    incoming = await request.json()
    event_id = request.match_info["event_id"]
    seat = int(request.match_info["seat"])
    result = await asyncio.to_thread(_save_deck, request.app["sessions"], event_id, seat, incoming)
    if isinstance(result, tuple):
        message, status = result
        return web.json_response({"error": message}, status=status)
    return web.json_response({"ok": True, **result})


async def _handle_deck_access(request: web.Request) -> web.Response:
    return web.json_response({"staff": True, "seats": []})


async def _handle_refresh_deck_url(request: web.Request) -> web.Response:
    body = await request.json()
    if body.get("channelId") and body.get("messageId"):
        table, column = "self_reported_events", "screenshot_url"
        where = "source_channel_id = :a AND source_message_id = :b"
        keys = {"a": body["channelId"], "b": body["messageId"]}
    else:
        table, column = "pod_draft_participants", "deck_screenshot_url"
        where = "event_id = :a AND display_name = :b"
        keys = {"a": body.get("eventId"), "b": body.get("displayName")}
    with request.app["engine"].connect() as conn:
        row = conn.execute(text(f"SELECT id, {column} FROM {table} WHERE {where}"), keys).first()
    url = row[1] if row else None
    if not url or "discordapp" not in url or not settings.discord_bot_token:
        return web.json_response({"url": url, "refreshed": False})
    token = settings.discord_bot_token.get_secret_value()
    try:
        refreshed = (await asyncio.to_thread(refresh_attachment_urls, [url], token)).get(url)
    except Exception:
        log.warning("discord refresh failed", exc_info=True)
        refreshed = None
    if not refreshed:
        return web.json_response({"url": url, "refreshed": False})
    with request.app["engine"].begin() as conn:
        conn.execute(text(f"UPDATE {table} SET {column} = :url WHERE id = :id"), {"url": refreshed, "id": row[0]})
    return web.json_response({"url": refreshed, "refreshed": True})


async def _handle_join_status(request: web.Request) -> web.Response:
    status = await asyncio.to_thread(request.app["site_join"].status, DEV_DISCORD_ID)
    return web.json_response(status)


async def _handle_join(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "invalid body"}, status=400)
    link = body.get("link") if isinstance(body, dict) else None
    kind = await request.app["site_join"].join(DEV_IDENTITY, link if isinstance(link, str) else None)
    return web.json_response({"result": kind}, status=JOIN_ERROR_STATUS.get(kind, 200))


async def _handle_ensure_player(request: web.Request) -> web.Response:
    slug = await asyncio.to_thread(request.app["site_join"].ensure_player, DEV_IDENTITY)
    return web.json_response({"slug": slug})


async def _handle_wrapped_share(request: web.Request) -> web.Response:
    year = request.query.get("year", "")
    if not (year.isdigit() and FIRST_WRAPPED_YEAR <= int(year) <= datetime.date.today().year):
        return web.json_response({"error": "invalid year"}, status=400)
    try:
        image = await request.read()
    except web.HTTPRequestEntityTooLarge:
        return web.json_response({"result": "bad_image"}, status=400)
    try:
        outcome = await request.app["wrapped_share"].share(DEV_DISCORD_ID, int(year), image)
    except Exception:
        log.exception("wrapped share: failed")
        return web.json_response({"error": "share failed"}, status=500)
    return web.json_response(
        {"result": outcome.kind, "postUrl": outcome.post_url}, status=SHARE_HTTP_STATUS.get(outcome.kind, 200)
    )


async def _log_announce(kind: str, display_name: str) -> None:
    log.info(f"bot log would post: {display_name} {kind}")


@web.middleware
async def _cors_middleware(request: web.Request, handler):
    if request.method == "OPTIONS":
        resp = web.Response(status=204)
    else:
        resp = await handler(request)
    resp.headers["Access-Control-Allow-Origin"] = "*"
    requested = request.headers.get("Access-Control-Request-Headers")
    resp.headers["Access-Control-Allow-Headers"] = requested or "*"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
    return resp


def _ensure_dev_user(engine) -> None:
    """Satisfy the tracker tables' foreign key when the local database carries a Supabase auth schema"""
    with engine.begin() as conn:
        has_auth = conn.execute(
            text(
                "SELECT EXISTS(SELECT 1 FROM information_schema.tables "
                "WHERE table_schema = 'auth' AND table_name = 'users')"
            )
        ).scalar()
        if has_auth:
            conn.execute(text("INSERT INTO auth.users (id) VALUES (:id) ON CONFLICT DO NOTHING"), {"id": DEV_USER_ID})


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        raise SystemExit("DATABASE_URL is required (point at docker postgres)")

    app = web.Application(middlewares=[_cors_middleware], client_max_size=MAX_IMAGE_BYTES)
    app["engine"] = create_engine(db_url)
    app["sessions"] = sessionmaker(bind=app["engine"], autoflush=False, autocommit=False)
    _ensure_dev_user(app["engine"])
    app["site_join"] = SiteJoin(app["sessions"], SeventeenLandsClient(), _log_announce)
    app["wrapped_share"] = WrappedShare(
        app["sessions"],
        DiscordRest(settings.discord_bot_token.get_secret_value() if settings.discord_bot_token else ""),
        settings.discord_guild_id or PRODUCTION_GUILD_ID,
        settings.feedback_channel_id,
        "http://localhost:5187/wrapped",
    )
    app.router.add_post("/tracker/refresh", _handle_refresh)
    app.router.add_route("OPTIONS", "/tracker/refresh", _handle_refresh)
    app.router.add_get("/tracker/sync-key", _handle_sync_key)
    app.router.add_post("/tracker/sync-key", _handle_sync_key)
    app.router.add_delete("/tracker/sync-key", _handle_sync_key)
    app.router.add_route("OPTIONS", "/tracker/sync-key", _handle_sync_key)
    app.router.add_post("/tracker/arena-sync", _handle_arena_sync)
    app.router.add_post("/episodes/{key}/transcript", _handle_transcript_edit)
    app.router.add_route("OPTIONS", "/episodes/{key}/transcript", _handle_transcript_edit)
    app.router.add_post("/pods/{event_id}/decks/{seat:\\d+}", _handle_deck_edit)
    app.router.add_route("OPTIONS", "/pods/{event_id}/decks/{seat:\\d+}", _handle_deck_edit)
    app.router.add_get("/pods/{event_id}/decks/access", _handle_deck_access)
    app.router.add_route("OPTIONS", "/pods/{event_id}/decks/access", _handle_deck_access)
    app.router.add_post("/functions/v1/refresh-deck-url", _handle_refresh_deck_url)
    app.router.add_route("OPTIONS", "/functions/v1/refresh-deck-url", _handle_refresh_deck_url)
    app.router.add_post("/wrapped/share", _handle_wrapped_share)
    app.router.add_get("/join", _handle_join_status)
    app.router.add_post("/join", _handle_join)
    app.router.add_post("/player", _handle_ensure_player)
    app.router.add_get("/rest/v1/{view}", _handle_view)
    app.router.add_post("/rest/v1/{view}", _handle_view)
    app.router.add_delete("/rest/v1/{view}", _handle_view)
    app.router.add_route("OPTIONS", "/rest/v1/{view}", _handle_view)

    port = int(os.environ.get("LOCAL_PROXY_PORT", "3001"))
    log.info(f"local supabase proxy → docker postgres, listening on http://0.0.0.0:{port}")
    log.info(f"set VITE_SUPABASE_URL=http://localhost:{port} in frontend/.env.local")
    web.run_app(app, host="0.0.0.0", port=port, print=None)


if __name__ == "__main__":
    main()
