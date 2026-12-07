from __future__ import annotations

import asyncio
import logging

import discord
from discord import app_commands
from discord.ext import commands
from sqlalchemy import select

from bot import audit, emojis
from bot.commands import descriptions as desc
from bot.commands.messages import (
    MSG_HEAD_TO_HEAD_LIST_LINE,
    MSG_HEAD_TO_HEAD_LIST_TITLE,
    MSG_HEAD_TO_HEAD_NEVER_MET,
    MSG_HEAD_TO_HEAD_NO_MATCHES,
    MSG_HEAD_TO_HEAD_SITE_BUTTON,
    MSG_HEAD_TO_HEAD_SAME_PLAYER,
    MSG_NOT_REGISTERED,
    MSG_PLAYER_NOT_FOUND,
)
from bot.config import settings
from bot.database import SessionLocal
from bot.discord_helpers import EM_SPACE, avatar_url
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
        await interaction.response.defer(thinking=True)
        user_id = str(interaction.user.id)
        audit.event("head_to_head_invoked", user_id=user_id, opponent=opponent)
        result = await asyncio.to_thread(_load_head_to_head, opponent, user_id)
        if isinstance(result, str):
            await interaction.followup.send(result)
            return
        embed, view = result
        await interaction.followup.send(embed=embed, view=view, allowed_mentions=discord.AllowedMentions.none())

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


def render_head_to_head(player: Player, opponent: Player, wins: int, losses: int) -> discord.Embed:
    trailing = wins < losses
    embed = discord.Embed(color=discord.Color.red() if trailing else discord.Color.green())
    played = wins + losses > 0
    embed.set_author(
        name=_side_label(player.display_name, wins, played),
        url=f"{settings.pod_head_to_head_url}/{opponent.slug}",
        icon_url=avatar_url(player.discord_id, player.avatar_hash),
    )
    embed.set_footer(
        text=_side_label(opponent.display_name, losses, played),
        icon_url=avatar_url(opponent.discord_id, opponent.avatar_hash),
    )
    if not played:
        embed.description = MSG_HEAD_TO_HEAD_NEVER_MET
    return embed


def _opponent_link(record: OpponentRecord) -> str:
    if record.slug is None:
        return f"**{record.name}**"
    return f"[**{record.name}**](<{settings.pod_head_to_head_url}/{record.slug}>)"


def _side_label(name: str, wins: int, played: bool) -> str:
    return f"{name}{EM_SPACE}{wins}" if played else name


def render_head_to_head_list(player: Player, records: list[OpponentRecord]) -> discord.Embed:
    embed = discord.Embed(color=discord.Color.green())
    embed.set_author(
        name=MSG_HEAD_TO_HEAD_LIST_TITLE.format(player=player.display_name),
        url=settings.pod_head_to_head_url,
        icon_url=avatar_url(player.discord_id, player.avatar_hash),
    )
    if not records:
        embed.description = MSG_HEAD_TO_HEAD_NO_MATCHES
        return embed
    lines = [
        MSG_HEAD_TO_HEAD_LIST_LINE.format(wins=record.wins, losses=record.losses, opponent=_opponent_link(record))
        for record in records[:LISTED_OPPONENTS]
    ]
    embed.description = "\n".join(lines)
    return embed


def all_opponents_view(count: int) -> discord.ui.View:
    view = discord.ui.View()
    if count == 0:
        return view
    view.add_item(discord.ui.Button(
        label=MSG_HEAD_TO_HEAD_SITE_BUTTON,
        url=settings.pod_head_to_head_url,
        style=discord.ButtonStyle.link,
        emoji=emojis.get_emoji("llu"),
    ))
    return view


def _load_head_to_head(opponent: str | None, user_id: str) -> tuple[discord.Embed, discord.ui.View] | str:
    with SessionLocal() as session:
        own = resolve_player(session, None, user_id)
        if own is None:
            return MSG_NOT_REGISTERED
        if opponent is None:
            records = opponent_records(session, own.id)
            return render_head_to_head_list(own, records), all_opponents_view(len(records))
        rival = _find_opponent(session, opponent, user_id)
        if rival is None:
            return MSG_PLAYER_NOT_FOUND.format(name=opponent)
        if own.id == rival.id:
            return MSG_HEAD_TO_HEAD_SAME_PLAYER
        wins, losses = player_head_to_head(session, own.id, rival.id)
        return render_head_to_head(own, rival, wins, losses), discord.ui.View()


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
