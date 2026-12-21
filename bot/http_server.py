"""The bot's HTTP API for the site, each call checked against the signed-in user's Supabase session"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from datetime import date

import aiohttp
from aiohttp import web
from discord.ext import commands
from pydantic import ValidationError

from bot.commands.messages import BOT_LOG_JOINED, BOT_LOG_REJOINED
from bot.config import PRODUCTION_GUILD_ID, is_admin, settings
from bot.database import SessionLocal
from bot.discord_helpers import extract_avatar_hash
from bot.services import bot_log
from bot.commands.authorization import deck_staff_authorized
from bot.services.pod_deck_correction import owned_seats, save_deck_edit
from bot.services.seventeenlands import SeventeenLandsClient
from bot.services.discord_rest import DiscordRest
from bot.services.site_join import JOIN_ERROR_STATUS, SiteIdentity, SiteJoin
from bot.services.wrapped_share import FIRST_WRAPPED_YEAR, MAX_IMAGE_BYTES, SHARE_HTTP_STATUS, WrappedShare
from bot.services.tracker_arena_sync import (
    create_sync_key,
    revoke_sync_key,
    save_arena_sync,
    sync_key_status,
    user_id_for_discord,
    user_id_for_key,
)
from bot.services.tracker_detail import is_tracker_player, run_tracker_refresh
from bot.services.transcript_cards import apply_transcript_edit

log = logging.getLogger(__name__)

_verified_tokens: dict[str, tuple[str, float]] = {}


def _cors_headers() -> dict[str, str]:
    return {
        "Access-Control-Allow-Origin": settings.public_site_url,
        "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Max-Age": "86400",
    }


async def _discord_id_for_token(token: str) -> str | None:
    url = f"{settings.supabase_url.rstrip('/')}/auth/v1/user"
    headers = {"Authorization": f"Bearer {token}", "apikey": settings.supabase_anon_key}
    try:
        async with aiohttp.ClientSession() as http:
            async with http.get(url, headers=headers, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status != 200:
                    return None
                user = await resp.json()
    except Exception:
        log.warning("tracker refresh: token validation failed", exc_info=True)
        return None
    return discord_identity_id(user)


def discord_identity_id(user: dict) -> str | None:
    """The Discord id from the login's identities, which unlike user_metadata the user cannot edit"""
    for identity in user.get("identities") or []:
        if identity.get("provider") != "discord":
            continue
        candidate = str(identity.get("id") or (identity.get("identity_data") or {}).get("provider_id") or "")
        if candidate.isdigit():
            return candidate
    return None


def _run_refresh(discord_id: str, set_code: str | None, event_id: str | None) -> dict:
    with SessionLocal() as session:
        return run_tracker_refresh(session, discord_id, set_code, event_id)


async def _handle_refresh(request: web.Request) -> web.Response:
    discord_id = await _require_user(request)
    if isinstance(discord_id, web.Response):
        return discord_id
    if not is_tracker_player(discord_id):
        return web.json_response({"error": "forbidden"}, status=403, headers=_cors_headers())

    set_code = request.query.get("set_code")
    event_id = request.query.get("event_id")
    result = await asyncio.to_thread(_run_refresh, discord_id, set_code, event_id)
    return web.json_response(result, headers=_cors_headers())


def _run_sync_key_action(discord_id: str, method: str) -> dict | None:
    actions = {"GET": sync_key_status, "POST": create_sync_key, "DELETE": revoke_sync_key}
    with SessionLocal() as session:
        user_id = user_id_for_discord(session, discord_id)
        return actions[method](session, user_id) if user_id else None


async def _handle_sync_key(request: web.Request) -> web.Response:
    discord_id = await _require_user(request)
    if isinstance(discord_id, web.Response):
        return discord_id
    if not is_tracker_player(discord_id):
        return web.json_response({"error": "forbidden"}, status=403, headers=_cors_headers())
    result = await asyncio.to_thread(_run_sync_key_action, discord_id, request.method)
    if result is None:
        return web.json_response({"error": "unknown account"}, status=404, headers=_cors_headers())
    return web.json_response(result, headers=_cors_headers())


def _user_id_for_sync_key(key: str) -> str | None:
    with SessionLocal() as session:
        return user_id_for_key(session, key)


def _save_arena_sync(user_id: str, body: bytes) -> dict:
    with SessionLocal() as session:
        return save_arena_sync(session, user_id, body)


async def _handle_arena_sync(request: web.Request) -> web.Response:
    key = _bearer_token(request)
    user_id = await asyncio.to_thread(_user_id_for_sync_key, key) if key else None
    if not user_id:
        return web.json_response({"error": "unknown sync key"}, status=401)
    body = await request.read()
    try:
        result = await asyncio.to_thread(_save_arena_sync, user_id, body)
    except ValidationError:
        return web.json_response({"error": "invalid body"}, status=400)
    return web.json_response(result)


async def _cached_discord_id_for_token(token: str) -> str | None:
    now = time.monotonic()
    cached = _verified_tokens.get(token)
    if cached and cached[1] > now:
        return cached[0]
    discord_id = await _discord_id_for_token(token)
    if discord_id:
        for stale in [t for t, (_, expires) in _verified_tokens.items() if expires <= now]:
            del _verified_tokens[stale]
        _verified_tokens[token] = (discord_id, now + 300)
    return discord_id


async def _handle_options(request: web.Request) -> web.Response:
    return web.Response(status=204, headers=_cors_headers())


async def _require_user(request: web.Request) -> str | web.Response:
    token = _bearer_token(request)
    discord_id = await _cached_discord_id_for_token(token) if token else None
    if not discord_id:
        return web.json_response({"error": "not signed in"}, status=401, headers=_cors_headers())
    return discord_id


def _bearer_token(request: web.Request) -> str:
    auth = request.headers.get("Authorization", "")
    return auth[7:].strip() if auth.lower().startswith("bearer ") else ""


async def _require_admin(request: web.Request) -> str | web.Response:
    discord_id = await _require_user(request)
    if isinstance(discord_id, web.Response):
        return discord_id
    if not is_admin(discord_id):
        return web.json_response({"error": "forbidden"}, status=403, headers=_cors_headers())
    return discord_id


def _save_transcript(key: str, incoming: list[dict]) -> tuple[str, int] | list[dict]:
    with SessionLocal() as session:
        return apply_transcript_edit(session, key, incoming)


async def _handle_transcript_edit(request: web.Request) -> web.Response:
    admin = await _require_admin(request)
    if isinstance(admin, web.Response):
        return admin
    try:
        incoming = await request.json()
    except Exception:
        return web.json_response({"error": "invalid body"}, status=400, headers=_cors_headers())
    if not isinstance(incoming, list):
        return web.json_response({"error": "expected a segments array"}, status=400, headers=_cors_headers())
    result = await asyncio.to_thread(_save_transcript, request.match_info["key"], incoming)
    if isinstance(result, tuple):
        message, status = result
        return web.json_response({"error": message}, status=status, headers=_cors_headers())
    return web.json_response({"ok": True, "segments": result}, headers=_cors_headers())


def _deck_target(request: web.Request) -> tuple[str, int]:
    return request.match_info["event_id"], int(request.match_info["seat"])


def _owned_seats(event_id: str, discord_id: str) -> list[int]:
    with SessionLocal() as session:
        return owned_seats(session, event_id, discord_id)


async def _handle_deck_access(request: web.Request) -> web.Response:
    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    staff = deck_staff_authorized(request.app["bot"], user)
    seats = [] if staff else await asyncio.to_thread(_owned_seats, request.match_info["event_id"], user)
    return web.json_response({"staff": staff, "seats": seats}, headers=_cors_headers())


def _save_deck(event_id: str, seat: int, incoming: object, editor: str, staff: bool) -> dict | tuple[str, int]:
    with SessionLocal() as session:
        return save_deck_edit(session, event_id, seat, incoming, editor, staff)


async def _handle_deck_edit(request: web.Request) -> web.Response:
    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    try:
        incoming = await request.json()
    except Exception:
        return web.json_response({"error": "invalid body"}, status=400, headers=_cors_headers())
    event_id, seat = _deck_target(request)
    staff = deck_staff_authorized(request.app["bot"], user)
    result = await asyncio.to_thread(_save_deck, event_id, seat, incoming, user, staff)
    if isinstance(result, tuple):
        message, status = result
        return web.json_response({"error": message}, status=status, headers=_cors_headers())
    log.info(f"deck edit: {user} saved seat {seat} of pod {event_id}")
    return web.json_response({"ok": True, **result}, headers=_cors_headers())


async def _handle_join_status(request: web.Request) -> web.Response:
    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    status = await asyncio.to_thread(request.app["site_join"].status, user)
    return web.json_response(status, headers=_cors_headers())


async def _handle_join(request: web.Request) -> web.Response:
    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "invalid body"}, status=400, headers=_cors_headers())
    if not isinstance(body, dict):
        return web.json_response({"error": "invalid body"}, status=400, headers=_cors_headers())
    link = body.get("link")
    identity = await _site_identity(request.app["bot"], user)
    if identity is None:
        return web.json_response({"error": "unknown Discord account"}, status=401, headers=_cors_headers())
    try:
        kind = await request.app["site_join"].join(identity, link if isinstance(link, str) else None)
    except Exception:
        log.exception(f"site join: failed for {user}")
        return web.json_response({"error": "join failed"}, status=500, headers=_cors_headers())
    return web.json_response({"result": kind}, status=JOIN_ERROR_STATUS.get(kind, 200), headers=_cors_headers())


async def _handle_ensure_player(request: web.Request) -> web.Response:
    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    identity = await _site_identity(request.app["bot"], user)
    if identity is None:
        return web.json_response({"error": "unknown Discord account"}, status=401, headers=_cors_headers())
    slug = await asyncio.to_thread(request.app["site_join"].ensure_player, identity)
    log.info(f"site player: {identity.username} → {slug}")
    return web.json_response({"slug": slug}, headers=_cors_headers())


async def _site_identity(bot: commands.Bot, discord_id: str) -> SiteIdentity | None:
    user = _guild_member(bot, int(discord_id)) or bot.get_user(int(discord_id))
    if user is None:
        try:
            user = await bot.fetch_user(int(discord_id))
        except Exception:
            log.warning(f"site join: could not fetch Discord user {discord_id}", exc_info=True)
            return None
    return SiteIdentity(discord_id, str(user), user.display_name, extract_avatar_hash(user))


def _guild_member(bot: commands.Bot, discord_id: int):
    for guild in bot.guilds:
        member = guild.get_member(discord_id)
        if member is not None:
            return member
    return None


async def _handle_wrapped_share(request: web.Request) -> web.Response:
    user = await _require_user(request)
    if isinstance(user, web.Response):
        return user
    year = request.query.get("year", "")
    if not (year.isdigit() and FIRST_WRAPPED_YEAR <= int(year) <= date.today().year):
        return web.json_response({"error": "invalid year"}, status=400, headers=_cors_headers())
    try:
        image = await request.read()
    except web.HTTPRequestEntityTooLarge:
        return web.json_response({"result": "bad_image"}, status=400, headers=_cors_headers())
    try:
        outcome = await request.app["wrapped_share"].share(user, int(year), image)
    except Exception:
        log.exception("wrapped share: failed")
        return web.json_response({"error": "share failed"}, status=500, headers=_cors_headers())
    return web.json_response(
        {"result": outcome.kind, "postUrl": outcome.post_url},
        status=SHARE_HTTP_STATUS.get(outcome.kind, 200),
        headers=_cors_headers(),
    )


def _site_join_for(bot: commands.Bot) -> SiteJoin:
    async def announce(kind: str, display_name: str) -> None:
        template = BOT_LOG_JOINED if kind == "joined" else BOT_LOG_REJOINED
        await bot_log.get(bot).post_plain(template.format(name=display_name))

    return SiteJoin(SessionLocal, SeventeenLandsClient(), announce)


async def start_tracker_http_server(bot: commands.Bot) -> web.AppRunner | None:
    """Bind the tracker refresh endpoint when a port is set"""
    raw_port = settings.tracker_http_port or os.environ.get("PORT")
    if not raw_port:
        log.info("tracker HTTP server: no port set, not starting (dev uses the local proxy)")
        return None
    app = web.Application(client_max_size=MAX_IMAGE_BYTES)
    app["bot"] = bot
    app["site_join"] = _site_join_for(bot)
    app["wrapped_share"] = WrappedShare(
        SessionLocal,
        DiscordRest(settings.discord_bot_token.get_secret_value() if settings.discord_bot_token else ""),
        settings.discord_guild_id or PRODUCTION_GUILD_ID,
        settings.feedback_channel_id,
        f"{settings.public_site_url.rstrip('/')}/wrapped",
    )
    app.router.add_post("/tracker/refresh", _handle_refresh)
    app.router.add_route("OPTIONS", "/tracker/refresh", _handle_options)
    app.router.add_get("/tracker/sync-key", _handle_sync_key)
    app.router.add_post("/tracker/sync-key", _handle_sync_key)
    app.router.add_delete("/tracker/sync-key", _handle_sync_key)
    app.router.add_route("OPTIONS", "/tracker/sync-key", _handle_options)
    app.router.add_post("/tracker/arena-sync", _handle_arena_sync)
    app.router.add_post("/episodes/{key}/transcript", _handle_transcript_edit)
    app.router.add_route("OPTIONS", "/episodes/{key}/transcript", _handle_options)
    app.router.add_post("/pods/{event_id}/decks/{seat:\\d+}", _handle_deck_edit)
    app.router.add_route("OPTIONS", "/pods/{event_id}/decks/{seat:\\d+}", _handle_options)
    app.router.add_get("/pods/{event_id}/decks/access", _handle_deck_access)
    app.router.add_route("OPTIONS", "/pods/{event_id}/decks/access", _handle_options)
    app.router.add_post("/wrapped/share", _handle_wrapped_share)
    app.router.add_route("OPTIONS", "/wrapped/share", _handle_options)
    app.router.add_get("/join", _handle_join_status)
    app.router.add_post("/join", _handle_join)
    app.router.add_route("OPTIONS", "/join", _handle_options)
    app.router.add_post("/player", _handle_ensure_player)
    app.router.add_route("OPTIONS", "/player", _handle_options)
    app.router.add_get("/health", lambda _r: web.json_response({"ok": True}))
    runner = web.AppRunner(app)
    await runner.setup()
    port = int(raw_port)
    await web.TCPSite(runner, "0.0.0.0", port).start()
    log.info(f"tracker HTTP server listening on :{port}")
    return runner
