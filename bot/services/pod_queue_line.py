from __future__ import annotations

import asyncio
import logging

import discord
from discord.ext import commands

from bot.discord_helpers import BuriedCardCounter, RenderQueue, resolve_pod_chat_channel
from bot.services import pod_launch
from bot.services.pod_launch import QueueSnapshot
from bot.services.pod_rally import build_rally_line, queue_target
from bot.tasks.pod_underfill import chat_lines_linking, edit_keeping_pings

log = logging.getLogger(__name__)


class QueueChatLines:
    EDIT_DELAY_S = 2.0
    REPOST_DELAY_S = 60.0

    def __init__(self) -> None:
        self._signal_by_card: dict[int, str] = {}
        self._buried = BuriedCardCounter()
        self._edits = RenderQueue(self.EDIT_DELAY_S)
        self._reposts = RenderQueue(self.REPOST_DELAY_S)
        self._lock = asyncio.Lock()

    def refresh(self, bot: commands.Bot, signal_id: str) -> None:
        self._edits.request(signal_id, lambda: self.sync(bot, signal_id))

    def note_message(self, bot: commands.Bot, message: discord.Message) -> None:
        if not self._signal_by_card:
            return
        chat = resolve_pod_chat_channel(bot)
        if chat is None or message.channel.id != chat.id:
            return
        for card_id, signal_id in self._signal_by_card.items():
            if message.author.id == bot.user.id and str(card_id) in message.content:
                continue
            self._buried.note(card_id)
            if self._buried.is_buried(card_id):
                self._reposts.request(signal_id, lambda signal_id=signal_id: self.sync(bot, signal_id))

    async def sync(
        self, bot: commands.Bot, signal_id: str, *, ping_role: discord.Role | None = None, to_bottom: bool = False,
    ) -> None:
        async with self._lock:
            queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
            chat = resolve_pod_chat_channel(bot)
            if queue is None or chat is None:
                return
            try:
                await self._sync_lines(bot, chat, queue, ping_role, to_bottom)
            except discord.HTTPException:
                log.warning(f"could not update the pod-draft-chat line of queue {signal_id}", exc_info=True)

    async def _sync_lines(
        self, bot: commands.Bot, chat: discord.abc.Messageable, queue: QueueSnapshot, ping_role: discord.Role | None,
        to_bottom: bool,
    ) -> None:
        card_id = int(queue.message_id)
        lines = [line async for line in chat_lines_linking(bot, chat, queue.jump_url)]
        if not queue.is_open:
            self._signal_by_card.pop(card_id, None)
            await _delete_all(lines)
            return

        body = build_rally_line(queue_target(queue))
        move_down = to_bottom or ping_role is not None or self._buried.is_buried(card_id)
        if lines and not move_down:
            if card_id not in self._signal_by_card:
                self._buried.posted(card_id)
            self._signal_by_card[card_id] = queue.signal_id
            await edit_keeping_pings(lines[0], body)
            await _delete_all(lines[1:])
            return

        content = f"{body} {ping_role.mention}" if ping_role is not None else body
        pinged = [ping_role] if ping_role is not None else False
        await chat.send(content, allowed_mentions=discord.AllowedMentions(roles=pinged, users=False, everyone=False))
        self._signal_by_card[card_id] = queue.signal_id
        self._buried.posted(card_id)
        await _delete_all(lines)


async def _delete_all(messages: list[discord.Message]) -> None:
    for message in messages:
        try:
            await message.delete()
        except discord.NotFound:
            continue


queue_chat_lines = QueueChatLines()
