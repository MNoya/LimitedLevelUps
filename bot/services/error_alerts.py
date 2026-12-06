"""Route failures to the bot-spam channel once per signature per cooldown, keeping external one-off blips log-only"""
from __future__ import annotations

import asyncio
import logging
import os
import time
import traceback
import urllib.error
from dataclasses import dataclass

import aiohttp
import discord
import requests
import socketio
from discord.ext import commands

from bot.discord_helpers import run_detached
from bot.services import bot_log


FLUSH_INTERVAL_S = 30.0
REPEAT_COOLDOWN_S = 1800.0
FINGERPRINTS_PER_MESSAGE = 5
DETAIL_MAX_CHARS = 900
TRACE_FRAMES = 4
EXTERNAL_ALERT_AFTER = 3

APP_MARKER = f"{os.sep}bot{os.sep}"
SILENT_LOGGERS = ("bot.services.bot_log", "bot.services.error_alerts")
EXTERNAL_ERRORS = (
    aiohttp.ClientError,
    TimeoutError,
    requests.ConnectionError,
    requests.Timeout,
    socketio.exceptions.ConnectionError,
    discord.DiscordServerError,
)
EXTERNAL_DISCORD_CODES = {
    10015: "interaction token expired",
    10062: "interaction not answered within three seconds",
}
BENIGN_DISCORD_CODES = {
    10003: "unknown channel",
    10008: "unknown message",
    30046: "edit cap on messages over an hour old",
    50083: "thread archived",
}

log = logging.getLogger(__name__)


@dataclass
class PendingAlert:
    detail: str
    count: int
    first_at: float
    external: bool


class ErrorAlertHandler(logging.Handler):
    """Counts failures by signature in memory, since `emit` runs on whichever thread logged; `flush_alerts` sends"""

    def __init__(self) -> None:
        super().__init__(level=logging.WARNING)
        self._pending: dict[str, PendingAlert] = {}
        self._reported_at: dict[str, float] = {}

    def emit(self, record: logging.LogRecord) -> None:
        if not _alertable(record):
            return
        fingerprint = getattr(record, "alert_fingerprint", None) or _signature(record)
        pending = self._pending.get(fingerprint)
        if pending is not None:
            pending.count += 1
            return
        self._pending[fingerprint] = PendingAlert(
            detail=_compose_detail(record), count=1, first_at=time.monotonic(), external=_external(record),
        )

    def drain(self) -> list[tuple[str, str, int]]:
        """The failures due now as `(signature, detail, count)`; one inside its cooldown keeps counting silently"""
        now = time.monotonic()
        due: list[tuple[str, str, int]] = []
        for fingerprint, pending in list(self._pending.items()):
            if len(due) >= FINGERPRINTS_PER_MESSAGE:
                break
            if pending.external and pending.count < EXTERNAL_ALERT_AFTER:
                if now - pending.first_at > REPEAT_COOLDOWN_S:
                    del self._pending[fingerprint]
                continue
            last = self._reported_at.get(fingerprint)
            if last is not None and now - last < REPEAT_COOLDOWN_S:
                continue
            del self._pending[fingerprint]
            self._reported_at[fingerprint] = now
            due.append((fingerprint, pending.detail, pending.count))
        self._forget_stale(now)
        return due

    def _forget_stale(self, now: float) -> None:
        if len(self._reported_at) <= 256:
            return
        cutoff = now - REPEAT_COOLDOWN_S
        self._reported_at = {fp: at for fp, at in self._reported_at.items() if at > cutoff}


def install(bot: commands.Bot) -> ErrorAlertHandler:
    handler = ErrorAlertHandler()
    logging.getLogger().addHandler(handler)
    _install_interaction_error_logging()
    run_detached(flush_alerts(bot, handler), "the error alert flush loop")
    return handler


interaction_log = logging.getLogger("bot.interactions")


def _install_interaction_error_logging() -> None:
    async def view_on_error(self, interaction: discord.Interaction, error: Exception, item) -> None:
        _log_interaction_error(interaction, error, view=self, item=item)

    async def modal_on_error(self, interaction: discord.Interaction, error: Exception) -> None:
        _log_interaction_error(interaction, error, view=self, item=None)

    for view_cls in (discord.ui.View, discord.ui.LayoutView):
        view_cls.on_error = view_on_error
    discord.ui.Modal.on_error = modal_on_error


def _log_interaction_error(interaction: discord.Interaction, error: Exception, *, view, item) -> None:
    item_name = type(item).__name__ if item is not None else None
    label = f"{type(view).__name__}.{item_name}" if item_name else type(view).__name__
    custom_id = getattr(item, "custom_id", None) or (interaction.data or {}).get("custom_id")
    channel = interaction.channel
    where = f"#{channel.name}" if getattr(channel, "name", None) else getattr(channel, "id", "?")
    context = f"{label}\nuser {interaction.user} ({interaction.user.id}) in {where}\ncustom_id {custom_id}"
    interaction_log.error(context, exc_info=error, extra={"alert_context": context})


async def flush_alerts(bot: commands.Bot, handler: ErrorAlertHandler) -> None:
    while True:
        await asyncio.sleep(FLUSH_INTERVAL_S)
        due = handler.drain()
        if not due:
            continue
        try:
            await bot_log.get(bot).post_plain(embed=_alert_embed(due))
        except Exception:  # noqa: BLE001 - the alarm must outlive a failure to sound it
            log.warning("could not post the error alert", exc_info=True)


def _alert_embed(due: list[tuple[str, str, int]]) -> discord.Embed:
    total = sum(count for _, _, count in due)
    title = f"{total} error{'s' if total != 1 else ''}"
    if len(due) > 1:
        title = f"{title} across {len(due)} sites"
    embed = discord.Embed(title=title, color=discord.Color.red())
    for fingerprint, detail, count in due:
        name = f"{fingerprint}  ×{count}" if count > 1 else fingerprint
        embed.add_field(name=name[:256], value=(detail or "—")[:1024], inline=False)
    return embed


def _alertable(record: logging.LogRecord) -> bool:
    if record.name.startswith(SILENT_LOGGERS):
        return False
    if _benign(record):
        return False
    return record.levelno >= logging.ERROR or record.exc_info is not None


def _benign(record: logging.LogRecord) -> bool:
    error = _logged_error(record)
    if isinstance(error, (aiohttp.ClientConnectionError, asyncio.CancelledError)):
        return True
    return isinstance(error, discord.HTTPException) and error.code in BENIGN_DISCORD_CODES


def _external(record: logging.LogRecord) -> bool:
    error = _logged_error(record)
    if isinstance(error, EXTERNAL_ERRORS):
        return True
    if isinstance(error, discord.HTTPException):
        return error.status == 429 or error.code in EXTERNAL_DISCORD_CODES
    if isinstance(error, requests.HTTPError):
        return error.response is not None and error.response.status_code >= 500
    if isinstance(error, urllib.error.HTTPError):
        return error.code >= 500
    return isinstance(error, urllib.error.URLError)


def _logged_error(record: logging.LogRecord) -> BaseException | None:
    return record.exc_info[1] if record.exc_info else None


def _signature(record: logging.LogRecord) -> str:
    error = _logged_error(record)
    site = _crash_site(record)
    if error is None:
        return site
    return f"{type(error).__name__} at {site}"


def _crash_site(record: logging.LogRecord) -> str:
    frames = _app_frames(record)
    if frames:
        return frames[-1]
    return f"{record.module}.{record.funcName}:{record.lineno}"


def _app_frames(record: logging.LogRecord) -> list[str]:
    if not record.exc_info:
        return []
    frames: list[str] = []
    for frame in traceback.extract_tb(record.exc_info[2]):
        marker = frame.filename.find(APP_MARKER)
        if marker == -1:
            continue
        rel = frame.filename[marker + 1 :]
        frames.append(f"{rel}:{frame.lineno} {frame.name}")
    return frames


def _compose_detail(record: logging.LogRecord) -> str:
    context = getattr(record, "alert_context", None) or record.getMessage()
    parts = [context, _exception_line(record)]
    frames = _app_frames(record)
    if len(frames) > 1:
        callers = frames[:-1][-TRACE_FRAMES:]
        parts.append("via " + " → ".join(callers))
    detail = "\n".join(part for part in parts if part)
    return detail[:DETAIL_MAX_CHARS]


def _exception_line(record: logging.LogRecord) -> str:
    error = _logged_error(record)
    if error is None:
        return ""
    return f"{type(error).__name__}: {error}"
