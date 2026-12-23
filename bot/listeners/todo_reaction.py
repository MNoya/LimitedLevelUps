"""Owner reacts 📝 on a message → the bot files it as a task in the Todoist ToDo section"""

from __future__ import annotations

import logging

import aiohttp
import discord
from discord.ext import commands

from bot.config import OWNER_DISCORD_ID, settings
from bot.discord_helpers import image_attachments, message_caption
from bot.services import todoist

log = logging.getLogger(__name__)

PENCIL_EMOJI = "📝"
REPORT_LABEL = "discord"
TITLE_MAX_CHARS = 500


class TodoReactionListener(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot
        self.filed: set[int] = set()

    @commands.Cog.listener()
    async def on_raw_reaction_add(self, payload: discord.RawReactionActionEvent) -> None:
        if payload.user_id != OWNER_DISCORD_ID or str(payload.emoji) != PENCIL_EMOJI:
            return
        if settings.todoist_api_token is None or payload.message_id in self.filed:
            return
        self.filed.add(payload.message_id)
        message = await self._fetch_message(payload.channel_id, payload.message_id)
        if message is None:
            self.filed.discard(payload.message_id)
            return
        token = settings.todoist_api_token.get_secret_value()
        try:
            task_id = await todoist.create_task(
                token,
                task_title(message_caption(message) or "", len(message.attachments)),
                f"Reported by: {message.author.name}\n\n{message.jump_url}",
                settings.todoist_project_id,
                settings.todoist_section_id,
                [REPORT_LABEL],
            )
        except aiohttp.ClientError:
            log.warning(f"[TODO] could not file msg={message.id} to Todoist", exc_info=True)
            self.filed.discard(payload.message_id)
            return
        log.info(f"[TODO] filed msg={message.id} author={message.author.id} to Todoist")
        await self._attach_images(token, task_id, message)

    async def _attach_images(self, token: str, task_id: str, message: discord.Message) -> None:
        for attachment in image_attachments(message):
            try:
                data = await attachment.read()
                await todoist.attach_file(token, task_id, attachment.filename, data, attachment.content_type)
            except (aiohttp.ClientError, TimeoutError, discord.HTTPException):
                log.warning(f"[TODO] could not attach {attachment.filename} of msg={message.id}", exc_info=True)

    async def _fetch_message(self, channel_id: int, message_id: int) -> discord.Message | None:
        try:
            channel = self.bot.get_channel(channel_id) or await self.bot.fetch_channel(channel_id)
            return await channel.fetch_message(message_id)
        except discord.HTTPException:
            log.info(f"[TODO] could not fetch message {message_id}", exc_info=True)
            return None


def task_title(content: str, attachment_count: int) -> str:
    title = " ".join(content.split())
    if not title:
        return f"{attachment_count} attachment(s)" if attachment_count else "Empty message"
    if len(title) > TITLE_MAX_CHARS:
        title = title[: TITLE_MAX_CHARS - 3].rstrip() + "..."
    return title


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(TodoReactionListener(bot))
