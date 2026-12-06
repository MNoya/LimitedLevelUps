"""Posts a player's Wrapped share card to the site feedback channel for the bot's HTTP API"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from bot import audit
from bot.commands.messages import MSG_WRAPPED_SHARED, MSG_WRAPPED_SHARED_AS_PLAYER
from bot.models import Player
from bot.services.discord_rest import DiscordRest, FilePost

log = logging.getLogger(__name__)

ShareKind = Literal["posted", "not_a_player", "too_soon", "bad_image", "failed"]
SHARE_HTTP_STATUS = {"not_a_player": 403, "too_soon": 429, "bad_image": 400, "failed": 502}
MAX_IMAGE_BYTES = 1024 * 1024
FIRST_WRAPPED_YEAR = 2026
WEBHOOK_NAME = "LLU Wrapped"


@dataclass(frozen=True)
class ShareOutcome:
    kind: ShareKind
    post_url: str | None = None


@dataclass(frozen=True)
class _Sharer:
    slug: str
    display_name: str
    avatar_hash: str | None


class WrappedShare:
    def __init__(
        self,
        sessions: Callable[[], Session],
        rest: DiscordRest,
        guild_id: int,
        channel_id: int,
        wrapped_url: str,
    ) -> None:
        self._sessions = sessions
        self._rest = rest
        self._guild_id = guild_id
        self._channel_id = channel_id
        self._wrapped_url = wrapped_url
        self._posted_at: dict[str, float] = {}
        self._post_urls: dict[tuple[str, int], str] = {}
        self._webhook: tuple[str, str] | None = None

    async def share(self, discord_id: str, year: int, image: bytes) -> ShareOutcome:
        image_type = _image_type(image)
        if image_type is None or len(image) > MAX_IMAGE_BYTES:
            return ShareOutcome("bad_image")
        if not self._claim_slot(discord_id):
            return ShareOutcome("too_soon", self._post_urls.get((discord_id, year)))
        sharer = await asyncio.to_thread(self._sharer, discord_id)
        if sharer is None:
            self._posted_at.pop(discord_id, None)
            return ShareOutcome("not_a_player")
        extension = "jpg" if image_type == "image/jpeg" else "png"
        filename = f"{sharer.slug}-{year}-wrapped.{extension}"
        try:
            post = await asyncio.to_thread(self._post, discord_id, sharer, year, filename, image, image_type)
        except Exception:
            self._posted_at.pop(discord_id, None)
            raise
        if not post.posted:
            self._posted_at.pop(discord_id, None)
            return ShareOutcome("failed")
        audit.event("wrapped_shared", user_id=discord_id, year=year, message_id=post.message_id)
        log.info(f"wrapped share: {sharer.slug} posted their {year} card as message {post.message_id}")
        post_url = f"https://discord.com/channels/{self._guild_id}/{self._channel_id}/{post.message_id}"
        self._post_urls[(discord_id, year)] = post_url
        return ShareOutcome("posted", post_url)

    def _post(
        self, discord_id: str, sharer: _Sharer, year: int, filename: str, image: bytes, image_type: str
    ) -> FilePost:
        webhook = self._webhook or self._rest.channel_webhook(self._channel_id, WEBHOOK_NAME)
        self._webhook = webhook
        username = sharer.display_name[:80]
        if webhook is not None and _webhook_name_allowed(username):
            content = MSG_WRAPPED_SHARED_AS_PLAYER.format(year=year, url=self._wrapped_url)
            avatar = _avatar_url(discord_id, sharer.avatar_hash)
            post = self._rest.post_webhook_file(webhook, content, username, avatar, filename, image, image_type)
            if post.posted or not post.rejected:
                return post
            if post.status in (401, 404):
                self._webhook = None
        content = MSG_WRAPPED_SHARED.format(discord_id=discord_id, year=year, url=self._wrapped_url)
        return self._rest.post_channel_file(self._channel_id, content, filename, image, image_type)

    def _claim_slot(self, discord_id: str) -> bool:
        cooldown_s = 60 * 60
        now = time.monotonic()
        last = self._posted_at.get(discord_id)
        if last is not None and now - last < cooldown_s:
            return False
        self._posted_at[discord_id] = now
        return True

    def _sharer(self, discord_id: str) -> _Sharer | None:
        with self._sessions() as session:
            row = session.execute(
                select(Player.slug, Player.display_name, Player.avatar_hash).where(
                    Player.discord_id == discord_id, Player.active.is_(True)
                )
            ).one_or_none()
        return None if row is None else _Sharer(row.slug, row.display_name, row.avatar_hash)


def _image_type(image: bytes) -> str | None:
    if image.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if image.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    return None


def _avatar_url(discord_id: str, avatar_hash: str | None) -> str:
    if avatar_hash:
        return f"https://cdn.discordapp.com/avatars/{discord_id}/{avatar_hash}.png?size=128"
    return f"https://cdn.discordapp.com/embed/avatars/{(int(discord_id) >> 22) % 6}.png"


def _webhook_name_allowed(username: str) -> bool:
    lowered = username.lower()
    return bool(username.strip()) and "discord" not in lowered and "clyde" not in lowered
