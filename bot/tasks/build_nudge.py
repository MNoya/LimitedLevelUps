from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands

from bot.config import settings
from bot.discord_helpers import channel_matching_name, first_image_url
from bot.services.build_questions import NUDGE_AFTER, ChatMessage, find_questions, needs_nudge, to_chat_message
from bot.services.deck_format import guess_deck_format
from bot.services.deck_posts import follow_ups, question_text
from bot.services.deck_title import ask_for_title, asks_nothing, title_from_answer

log = logging.getLogger(__name__)


def init_build_nudge(bot: commands.Bot) -> None:
    if not settings.build_nudge_enabled:
        return
    nudger = BuildNudger(bot, started_at=datetime.now(timezone.utc))
    bot.pod_scheduler.add_job(
        nudger.check, "interval", minutes=nudger.CHECK_EVERY_MINUTES, id="build-nudge", replace_existing=True,
    )
    log.info(f"build-nudge: checking every {nudger.CHECK_EVERY_MINUTES} minutes, log only")


class BuildNudger:
    CHECK_EVERY_MINUTES = 5
    HISTORY_WINDOW = timedelta(hours=24)

    def __init__(self, bot: commands.Bot, started_at: datetime) -> None:
        self.bot = bot
        self.checked_until = started_at

    async def check(self) -> None:
        guild = self.bot.get_guild(settings.discord_guild_id) if settings.discord_guild_id else None
        channel = channel_matching_name(guild, settings.whats_the_build_channel_name) if guild else None
        if channel is None:
            return
        now = datetime.now(timezone.utc)
        try:
            recent = channel.history(after=now - self.HISTORY_WINDOW, limit=None, oldest_first=True)
            history = [message async for message in recent]
        except discord.HTTPException:
            log.warning("build-nudge: history read failed, retrying next check", exc_info=True)
            return
        player_messages = {message.id: message for message in history if is_player_message(message)}
        messages = [to_chat_message(message) for message in player_messages.values()]
        questions = self.questions_due(messages, now)
        self.checked_until = now
        for due in questions:
            question = player_messages[due.id]
            try:
                unanswered = needs_nudge(due, messages) and not await helped_in_thread(question, until=now)
                await log_decision(question, unanswered)
            except Exception:
                log.exception(f"build-nudge: question {due.id} failed")

    def questions_due(self, messages: list[ChatMessage], now: datetime) -> list[ChatMessage]:
        return [
            question for question in find_questions(messages)
            if self.checked_until < question.sent_at + NUDGE_AFTER <= now
        ]


async def log_decision(question: discord.Message, unanswered: bool) -> None:
    image_url = first_image_url(question)
    deck_format = await asyncio.to_thread(guess_deck_format, image_url, settings) if image_url else None
    try:
        posts = [question, *await follow_ups(question)]
    except discord.HTTPException:
        posts = [question]
    text = question_text(posts, clean=True)
    answer = await asyncio.to_thread(ask_for_title, text, settings)
    title = title_from_answer(answer, question.author.display_name) if answer else None
    decision = nudge_decision(unanswered, answer)
    log.info(f"build-nudge: {decision} {question.jump_url} format={deck_format} title={title!r}")


def nudge_decision(unanswered: bool, title_answer: str | None) -> str:
    if not unanswered:
        return "helped"
    if title_answer is not None and asks_nothing(title_answer):
        return "asks nothing"
    return "would nudge"


def is_player_message(message: discord.Message) -> bool:
    return not message.author.bot and message.type in (discord.MessageType.default, discord.MessageType.reply)


async def helped_in_thread(question: discord.Message, until: datetime) -> bool:
    if not question.flags.has_thread:
        return False
    try:
        thread = question.thread or await question.fetch_thread()
        async for message in thread.history(before=until, oldest_first=True):
            if is_player_message(message) and message.author != question.author:
                return True
    except discord.HTTPException:
        log.warning(f"build-nudge: thread read failed for {question.id}", exc_info=True)
    return False
