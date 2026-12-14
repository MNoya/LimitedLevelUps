"""The /join steps for a player signed in on the website, reached through the bot's HTTP API"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from bot import audit
from bot.models import Player
from bot.services.pod_replays import schedule_recent_pod_replay_capture
from bot.services.refresh import refresh_one_player_for_all_sets
from bot.services.self_reported_events import get_or_create_player
from bot.services.seventeenlands import SeventeenLandsClient
from bot.services.token_link import check_signup_eligibility, link_token, outcome_log_suffix

log = logging.getLogger(__name__)

JoinKind = Literal[
    "linked",
    "relinked",
    "rejoined",
    "joined",
    "needs_link",
    "invalid_format",
    "rejected_by_17lands",
    "token_in_use",
    "too_many_tries",
    "busy",
]
PlayerState = Literal["new", "needs_link", "relink", "left", "joined"]
FetchStatus = Literal["fetching", "done", "failed"]
JOIN_ERROR_STATUS = {
    "needs_link": 400,
    "invalid_format": 422,
    "rejected_by_17lands": 422,
    "token_in_use": 409,
    "busy": 409,
    "too_many_tries": 429,
}
Announce = Callable[[Literal["joined", "rejoined"], str], Awaitable[None]]


@dataclass(frozen=True)
class SiteIdentity:
    discord_id: str
    username: str
    display_name: str
    avatar_hash: str | None


@dataclass
class HistoryFetch:
    status: FetchStatus
    events: int = 0


@dataclass
class _LinkStep:
    kind: JoinKind
    player_id: str | None
    fetch_history: bool = False


class SiteJoin:
    def __init__(self, sessions: Callable[[], Session], client: SeventeenLandsClient, announce: Announce) -> None:
        self._sessions = sessions
        self._client = client
        self._announce = announce
        self._in_flight: set[str] = set()
        self._attempts: dict[str, list[float]] = {}
        self._fetches: dict[str, HistoryFetch] = {}
        self._tasks: set[asyncio.Task] = set()

    def status(self, discord_id: str) -> dict:
        with self._sessions() as session:
            player = session.execute(select(Player).where(Player.discord_id == discord_id)).scalar_one_or_none()
            state = _player_state(player)
        fetch = self._fetches.get(discord_id)
        return {"state": state, "fetch": None if fetch is None else {"status": fetch.status, "events": fetch.events}}

    async def join(self, identity: SiteIdentity, link: str | None) -> JoinKind:
        discord_id = identity.discord_id
        if discord_id in self._in_flight:
            return "busy"
        if link and not self._allow_attempt(discord_id):
            return "too_many_tries"
        self._in_flight.add(discord_id)
        try:
            step = await asyncio.to_thread(self._link, identity, link)
        finally:
            self._in_flight.discard(discord_id)

        audit.event("site_join_result", user_id=discord_id, kind=step.kind, player_id=step.player_id)
        suffix = outcome_log_suffix(step.kind, link) if link else ""
        log.info(f"site join: {identity.username} → {step.kind} {suffix}")
        if step.fetch_history:
            self._start_history_fetch(discord_id, step.player_id)
        if step.kind == "linked":
            await self._announce("joined", identity.display_name)
        if step.kind == "rejoined":
            await self._announce("rejoined", identity.display_name)
        return step.kind

    def ensure_player(self, identity: SiteIdentity) -> str:
        try:
            slug = self._get_or_create_player_slug(identity)
        except IntegrityError:
            slug = self._get_or_create_player_slug(identity)
        audit.event("site_player_ensured", user_id=identity.discord_id, slug=slug)
        return slug

    def _get_or_create_player_slug(self, identity: SiteIdentity) -> str:
        with self._sessions() as session:
            player = get_or_create_player(
                session,
                discord_id=identity.discord_id,
                discord_username=identity.username,
                display_name=identity.display_name,
                avatar_hash=identity.avatar_hash,
            )
            slug = player.slug
            session.commit()
        return slug

    def _link(self, identity: SiteIdentity, link: str | None) -> _LinkStep:
        with self._sessions() as session:
            check = check_signup_eligibility(session, identity.discord_id, avatar_hash=identity.avatar_hash)
            if check.kind in ("reactivated", "opted_in"):
                fetchable = check.kind == "reactivated" and not session.get(Player, check.player_id).token_invalid
                return _LinkStep("rejoined", check.player_id, fetch_history=fetchable)
            token_invalid = check.kind == "already_signed_up" and session.get(Player, check.player_id).token_invalid
            if check.kind == "already_signed_up" and not token_invalid:
                return _LinkStep("joined", check.player_id)
            if not link:
                return _LinkStep("needs_link", check.player_id)
            result = link_token(
                session,
                self._client,
                identity.discord_id,
                identity.username,
                identity.display_name,
                link,
                identity.avatar_hash,
                opt_in=True,
            )
        if result.kind == "linked" and token_invalid:
            return _LinkStep("relinked", result.player_id, fetch_history=True)
        return _LinkStep(result.kind, result.player_id, fetch_history=result.kind == "linked")

    def _allow_attempt(self, discord_id: str) -> bool:
        attempts_allowed = 5
        window_s = 10 * 60
        now = time.monotonic()
        recent = [at for at in self._attempts.get(discord_id, []) if now - at < window_s]
        allowed = len(recent) < attempts_allowed
        if allowed:
            recent.append(now)
        self._attempts[discord_id] = recent
        return allowed

    def _start_history_fetch(self, discord_id: str, player_id: str) -> None:
        self._fetches[discord_id] = HistoryFetch("fetching")
        task = asyncio.create_task(self._fetch_history(discord_id, player_id))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _fetch_history(self, discord_id: str, player_id: str) -> None:
        try:
            summary = await asyncio.to_thread(self._pull_history, player_id)
        except Exception:
            log.warning(f"site join: history fetch failed for player {player_id}", exc_info=True)
            summary = {"status": "error"}
        if summary.get("status") == "updated":
            self._fetches[discord_id] = HistoryFetch("done", summary.get("events", 0))
        else:
            self._fetches[discord_id] = HistoryFetch("failed")
        schedule_recent_pod_replay_capture(player_id, self._client)

    def _pull_history(self, player_id: str) -> dict:
        with self._sessions() as session:
            summary = refresh_one_player_for_all_sets(session, self._client, player_id)
            session.commit()
        return summary


def _player_state(player: Player | None) -> PlayerState:
    if player is None:
        return "new"
    if not player.seventeenlands_token:
        return "needs_link"
    if not player.active or not player.leaderboard_opt_in:
        return "left"
    if player.token_invalid:
        return "relink"
    return "joined"
