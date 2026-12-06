from __future__ import annotations

import asyncio
import logging

import discord
from discord import app_commands
from discord.ext import commands
from sqlalchemy import select

from bot import audit
from bot.commands import descriptions as desc
from bot.commands.messages import (
    MSG_HEAD_TO_HEAD_LIST_LINE,
    MSG_HEAD_TO_HEAD_LIST_TITLE,
    MSG_HEAD_TO_HEAD_NEVER_MET,
    MSG_HEAD_TO_HEAD_NO_MATCHES,
    MSG_HEAD_TO_HEAD_RECORD,
    MSG_HEAD_TO_HEAD_SITE_LINK,
    MSG_HEAD_TO_HEAD_SAME_PLAYER,
    MSG_HEAD_TO_HEAD_TITLE,
    MSG_NOT_REGISTERED,
    MSG_PLAYER_NOT_FOUND,
)
from bot.config import settings
from bot.database import SessionLocal
from bot.models import Player
from bot.services.player_stats import resolve_player
from bot.services.pod_elo import OpponentRecord, opponent_records, player_head_to_head

logger = logging.getLogger(__name__)

LISTED_OPPONENTS = 3


class HeadToHead(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="head-to-head", description=desc.HEAD_TO_HEAD)
    @app_commands.describe(opponent="Player to compare against (leave empty to list everyone you've played)")
    @app_commands.allowed_contexts(guilds=True, dms=True, private_channels=False)
    @app_commands.allowed_installs(guilds=True, users=False)
    async def head_to_head(self, interaction: discord.Interaction, opponent: str | None = None) -> None:
        ephemeral = interaction.guild is not None
        await interaction.response.defer(ephemeral=ephemeral, thinking=True)
        user_id = str(interaction.user.id)
        audit.event("head_to_head_invoked", user_id=user_id, opponent=opponent)
        result = await asyncio.to_thread(_load_head_to_head, opponent, user_id)
        if isinstance(result, str):
            await interaction.followup.send(result, ephemeral=ephemeral)
            return
        await interaction.followup.send(
            embed=result, ephemeral=ephemeral, allowed_mentions=discord.AllowedMentions.none(),
        )

    @head_to_head.autocomplete("opponent")
    async def _opponent_autocomplete(
        self, interaction: discord.Interaction, current: str,
    ) -> list[app_commands.Choice[str]]:
        records = await asyncio.to_thread(_own_opponents, str(interaction.user.id))
        typed = current.strip().lower()
        choices = []
        for record in records:
            if record.slug is None or typed not in record.name.lower():
                continue
            choices.append(app_commands.Choice(name=record.name[:100], value=record.slug))
        return choices[:25]


def render_head_to_head(player_name: str, opponent_name: str, wins: int, losses: int) -> discord.Embed:
    embed = discord.Embed(
        title=MSG_HEAD_TO_HEAD_TITLE.format(player=player_name, opponent=opponent_name),
        color=discord.Color.green(),
    )
    if wins + losses:
        embed.description = MSG_HEAD_TO_HEAD_RECORD.format(wins=wins, losses=losses)
    else:
        embed.description = MSG_HEAD_TO_HEAD_NEVER_MET
    return embed


def render_head_to_head_list(player_name: str, records: list[OpponentRecord]) -> discord.Embed:
    embed = discord.Embed(title=MSG_HEAD_TO_HEAD_LIST_TITLE.format(player=player_name), color=discord.Color.green())
    if not records:
        embed.description = MSG_HEAD_TO_HEAD_NO_MATCHES
        return embed
    lines = [
        MSG_HEAD_TO_HEAD_LIST_LINE.format(wins=record.wins, losses=record.losses, opponent=record.name)
        for record in records[:LISTED_OPPONENTS]
    ]
    lines.append(MSG_HEAD_TO_HEAD_SITE_LINK.format(count=len(records), url=settings.pod_head_to_head_url))
    embed.description = "\n".join(lines)
    return embed


def _load_head_to_head(opponent: str | None, user_id: str) -> discord.Embed | str:
    with SessionLocal() as session:
        own = resolve_player(session, None, user_id)
        if own is None:
            return MSG_NOT_REGISTERED
        if opponent is None:
            return render_head_to_head_list(own.display_name, opponent_records(session, own.id))
        rival = _find_opponent(session, opponent, user_id)
        if rival is None:
            return MSG_PLAYER_NOT_FOUND.format(name=opponent)
        if own.id == rival.id:
            return MSG_HEAD_TO_HEAD_SAME_PLAYER
        wins, losses = player_head_to_head(session, own.id, rival.id)
        return render_head_to_head(own.display_name, rival.display_name, wins, losses)


def _find_opponent(session, opponent: str, user_id: str) -> Player | None:
    by_slug = session.execute(
        select(Player).where(Player.slug == opponent, Player.active.is_(True))
    ).scalar_one_or_none()
    return by_slug or resolve_player(session, opponent, user_id)


def _own_opponents(user_id: str) -> list[OpponentRecord]:
    with SessionLocal() as session:
        own = resolve_player(session, None, user_id)
        if own is None:
            return []
        return opponent_records(session, own.id)


async def setup(bot: commands.Bot) -> None:
    await bot.add_cog(HeadToHead(bot))
