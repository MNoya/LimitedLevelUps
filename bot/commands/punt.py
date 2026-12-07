from __future__ import annotations

import asyncio
import logging
import random
from datetime import datetime, timezone

import discord
from discord.ext import commands

from bot import audit
from bot.database import SessionLocal
from bot.discord_helpers import extract_avatar_hash, first_image_url
from bot.services.pod_backfill import strip_cdn_dims
from bot.services.punts import LastPunt, RecordedPunt, elapsed_parts, exact_elapsed_parts, last_server_punt, record_punt
from bot.services.self_reported_events import get_or_create_player

logger = logging.getLogger(__name__)

MSG_PUNT_REACTIONS = (
    "Unlucky",
    "Sorry that happened",
    "We are better than this",
    "Well, that wasn't ideal",
    "Not ideal",
    "It happens",
    "Not your finest moment",
    "I'm sure it made sense at the time",
    "_Variance_",
    "That's one way to play it",
    "Next game will be better",
    "Interesting decision",
    "Well, that's unfortunate",
    "At least you noticed",
    "A minor setback",
    "A learning opportunity",
)
MSG_PUNT_INCIDENT_NOUNS = ("Incident", "Misplay", "Blunder", "Mishap", "Punt", "Tragic Slip", "Miscalculation")
MSG_PUNT_FIRST_INCIDENT = "-# Punt **#1** recorded"
MSG_PUNT_INCIDENT = "-# {noun} **#{number}** recorded. {streak}"
MSG_PUNT_STREAKS = (
    "**{elapsed}** without a punt",
    "**{elapsed}** since the last one",
    "**{elapsed}** punt-free",
    "The streak lasted **{elapsed}**",
)
MSG_PUNT_LAST = (
    "**{elapsed}** since the last recorded punt - **#{number}** by **{punter}**",
    "Last punt: **#{number}** by **{punter}**, **{elapsed}** ago",
    "**{elapsed}** without a punt. Last one was **#{number}** by **{punter}**",
)
MSG_PUNT_ADD_YOURS = "-# `!punt description / img` to add yours"
MSG_PUNT_NONE = "No recorded punts... yet\n-# `!punt description / img` to save one"
UNDER_A_MINUTE = "less than a minute"


async def setup(bot: commands.Bot) -> None:
    bot.add_command(punt)


@commands.command(name="punt")
async def punt(ctx: commands.Context, *, description: str = "") -> None:
    description = description.strip()
    image_url = first_image_url(ctx.message)
    if description or image_url:
        recorded = await asyncio.to_thread(_record, ctx.author, ctx.message, description or None, image_url)
        audit.event("punt_recorded", user_id=str(ctx.author.id), number=recorded.number)
        reaction = random.choice(MSG_PUNT_REACTIONS)
        noun = random.choice(MSG_PUNT_INCIDENT_NOUNS)
        message = recorded_message(recorded, reaction, noun, random.choice(MSG_PUNT_STREAKS))
        await ctx.reply(message, allowed_mentions=discord.AllowedMentions.none())
        return
    last = await asyncio.to_thread(_last_server_punt)
    message = last_punt_message(last, datetime.now(timezone.utc), random.choice(MSG_PUNT_LAST))
    await ctx.reply(message, allowed_mentions=discord.AllowedMentions.none())


def recorded_message(recorded: RecordedPunt, reaction: str, noun: str, streak: str) -> str:
    if recorded.since_previous is None:
        incident = MSG_PUNT_FIRST_INCIDENT
    else:
        elapsed = _spoken_elapsed(elapsed_parts(recorded.since_previous))
        streak_text = _sentence_case(streak.format(elapsed=elapsed))
        incident = MSG_PUNT_INCIDENT.format(noun=noun, number=recorded.number, streak=streak_text)
    return f"{reaction}\n{incident}"


def last_punt_message(last: LastPunt | None, now: datetime, line: str) -> str:
    if last is None:
        return MSG_PUNT_NONE
    elapsed = _spoken_elapsed(exact_elapsed_parts(now - last.created_at))
    punter = discord.utils.escape_markdown(last.punter)
    headline = _sentence_case(line.format(elapsed=elapsed, number=last.number, punter=punter))
    return f"{headline}\n{MSG_PUNT_ADD_YOURS}"


def _spoken_elapsed(parts: list[tuple[int, str]]) -> str:
    if not parts:
        return UNDER_A_MINUTE
    return " ".join(f"{amount} {unit}{'' if amount == 1 else 's'}" for amount, unit in parts)


def _sentence_case(text: str) -> str:
    markup = len(text) - len(text.lstrip("*_"))
    return text[:markup] + text[markup : markup + 1].upper() + text[markup + 1 :]


def _record(
    author: discord.abc.User, message: discord.Message, description: str | None, image_url: str | None
) -> RecordedPunt:
    with SessionLocal() as session:
        player = get_or_create_player(
            session,
            discord_id=str(author.id),
            discord_username=author.name,
            display_name=author.display_name,
            avatar_hash=extract_avatar_hash(author),
        )
        recorded = record_punt(
            session,
            player_id=player.id,
            description=description,
            image_url=strip_cdn_dims(image_url) if image_url else None,
            source_channel_id=str(message.channel.id),
            source_message_id=str(message.id),
            created_at=message.created_at,
        )
        session.commit()
    logger.info(f"punt: {author.id} recorded punt #{recorded.number}")
    return recorded


def _last_server_punt() -> LastPunt | None:
    with SessionLocal() as session:
        return last_server_punt(session)
