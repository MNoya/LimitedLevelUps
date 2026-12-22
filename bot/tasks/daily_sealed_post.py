from __future__ import annotations

import asyncio
import io
import logging
import re
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands

from bot import audit
from bot.commands.messages import MSG_POD_ADDED, MSG_POD_REMOVED
from bot.config import settings
from bot.database import SessionLocal
from bot.discord_helpers import message_text
from bot.services.containers import as_view, build_container
from bot.models import DailySealedPool
from bot.services.daily_sealed import TURNOVER_TIME, TURNOVER_TZ, default_gih_loader, serving_day, turnover_instant
from bot.services.daily_sealed_deck_image import DeckImageTitle, best_build_png
from bot.services.daily_sealed_post import (
    DAILY_SEALED_ROLE_NAME,
    MIN_BUILDS_TO_VOTE,
    BestBuild,
    BuildDeck,
    PoolSummary,
    best_build,
    best_build_line,
    top_gih_build,
    build_daily_sealed_post,
    build_deck,
    build_vote_callout,
    builder_discord_id,
    pool_summary,
    pool_url,
    vote_is_open,
    vote_url,
)
from bot.services.format_schedule import latest_set_channel
from bot.services.mock_lobby_card import set_symbol_url
from bot.services.pod_roles import find_role, role_mention, toggle_role
from bot.sets import set_name_for

log = logging.getLogger(__name__)

RETRY_HOURS = f"{TURNOVER_TIME.hour}-{TURNOVER_TIME.hour + 4}"
ROLE_BUTTON_ID = "daily_sealed:role"

MSG_ROLE_BUTTON = "Notify me"
MSG_VOTE_TODAY_BUTTON = "Vote Today's Best Build"
MSG_VOTE_YESTERDAY_BUTTON = "Vote Best Build"
MSG_ROLE_FAILED = "Couldn't update your role. Ask an Admin"
BEST_BUILD_IMAGE_NAME = "best-build.png"
BEST_BUILD_LABEL = "BEST BUILD"
TOP_GIH_LABEL = "TOP BUILD BY GIH WR"

def init_daily_sealed_post(bot: commands.Bot) -> None:
    bot.pod_scheduler.add_job(
        fire_daily_sealed_post, "cron", args=[bot], hour=RETRY_HOURS, minute="0,30", timezone=TURNOVER_TZ,
        id="daily-sealed-post", replace_existing=True,
    )
    log.info(f"daily-sealed: armed from {TURNOVER_TIME:%H:%M} {TURNOVER_TZ.key}, retrying every 30 minutes")
    bot.pod_scheduler.add_job(
        fire_daily_sealed_vote_callout, "cron", args=[bot], minute="0,30",
        timezone=TURNOVER_TZ, id="daily-sealed-vote-callout", replace_existing=True,
    )


async def fire_daily_sealed_post(bot: commands.Bot) -> None:
    if bot.user is None:
        return
    guild = bot.get_guild(settings.discord_guild_id) if settings.discord_guild_id else None
    if guild is None:
        return
    channel = latest_set_channel(guild.channels)
    if channel is None:
        log.warning("daily-sealed: no latest set channel, skipping")
        return
    today = serving_day(datetime.now(timezone.utc))
    today_summary, yesterday_summary = await asyncio.to_thread(load_post_summaries, today)
    if today_summary is None:
        log.warning(f"daily-sealed: no pool stored for {today}, retrying later")
        return
    mention = role_mention(guild, DAILY_SEALED_ROLE_NAME)
    since = turnover_instant(today) - timedelta(minutes=5)
    try:
        if not await _already_posted(channel, bot.user, pool_url(today), since):
            await send_daily_sealed_post(channel, today_summary, yesterday_summary, mention)
            audit.event("daily_sealed_post", day=today.isoformat(), channel_id=str(channel.id))
            log.info(f"daily-sealed: posted {today} in #{channel.name}")
    except discord.HTTPException:
        log.warning(f"daily-sealed: post for {today} failed, retrying later", exc_info=True)


async def fire_daily_sealed_vote_callout(bot: commands.Bot) -> None:
    if bot.user is None:
        return
    guild = bot.get_guild(settings.discord_guild_id) if settings.discord_guild_id else None
    channel = latest_set_channel(guild.channels) if guild else None
    if channel is None:
        return
    now = datetime.now(timezone.utc)
    today = serving_day(now)
    summary, best = await asyncio.to_thread(load_callout_summaries, today)
    if summary is None or not vote_is_open(summary, now):
        return
    try:
        if await _already_posted(channel, bot.user, vote_url(today), turnover_instant(today)):
            return
        await send_vote_callout(channel, summary, best, await best_build_image_or_none(bot, guild, best))
        audit.event("daily_sealed_vote_callout", day=today.isoformat(), channel_id=str(channel.id))
        log.info(f"daily-sealed: posted the {today} vote call-out in #{channel.name}")
    except discord.HTTPException:
        log.warning(f"daily-sealed: vote call-out for {today} failed, retrying later", exc_info=True)


async def send_vote_callout(
    channel: discord.abc.Messageable, today: PoolSummary, best: BestBuild | None, image: bytes | None,
) -> discord.Message:
    text = best_build_line(best, with_votes=image is None) if best is not None else build_vote_callout(today)
    container = build_container(text, None)
    files = []
    if image:
        container.add_item(discord.ui.MediaGallery(discord.MediaGalleryItem(f"attachment://{BEST_BUILD_IMAGE_NAME}")))
        files.append(discord.File(io.BytesIO(image), filename=BEST_BUILD_IMAGE_NAME))
    buttons = discord.ui.ActionRow()
    buttons.add_item(discord.ui.Button(label=MSG_VOTE_TODAY_BUTTON, emoji="🗳️", url=vote_url(today.day)))
    return await channel.send(
        view=as_view(container, buttons), files=files, allowed_mentions=discord.AllowedMentions.none(),
    )


async def send_daily_sealed_post(
    channel: discord.abc.Messageable, today: PoolSummary, yesterday: PoolSummary | None, mention: str,
) -> discord.Message:
    return await channel.send(
        view=daily_sealed_view(today, yesterday, mention), allowed_mentions=discord.AllowedMentions(roles=True),
    )


def daily_sealed_view(today: PoolSummary, yesterday: PoolSummary | None, mention: str) -> discord.ui.LayoutView:
    text = build_daily_sealed_post(today, yesterday, mention)
    buttons = discord.ui.ActionRow()
    if yesterday is not None and yesterday.build_count >= MIN_BUILDS_TO_VOTE:
        buttons.add_item(discord.ui.Button(label=MSG_VOTE_YESTERDAY_BUTTON, emoji="🗳️", url=vote_url(yesterday.day)))
    buttons.add_item(DailySealedRoleButton())
    return as_view(build_container(text, set_symbol_url(today.set_code)), buttons)


class DailySealedRoleButton(discord.ui.DynamicItem[discord.ui.Button], template=ROLE_BUTTON_ID):
    def __init__(self) -> None:
        super().__init__(discord.ui.Button(
            label=MSG_ROLE_BUTTON, emoji="🔔", style=discord.ButtonStyle.secondary, custom_id=ROLE_BUTTON_ID,
        ))

    @classmethod
    async def from_custom_id(
        cls, interaction: discord.Interaction, item: discord.ui.Button, match: re.Match,
    ) -> "DailySealedRoleButton":
        return cls()

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        member = interaction.user
        role = find_role(interaction.guild, DAILY_SEALED_ROLE_NAME)
        if role is None or not isinstance(member, discord.Member):
            await interaction.followup.send(MSG_ROLE_FAILED, ephemeral=True)
            return
        held = await toggle_role(member, role)
        if held is None:
            await interaction.followup.send(MSG_ROLE_FAILED, ephemeral=True)
            return
        reply = MSG_POD_ADDED if held else MSG_POD_REMOVED
        await interaction.followup.send(
            reply.format(name=role.mention), ephemeral=True, allowed_mentions=discord.AllowedMentions.none(),
        )


def load_post_summaries(today) -> tuple[PoolSummary | None, PoolSummary | None]:
    with SessionLocal() as session:
        return pool_summary(session, today), pool_summary(session, today - timedelta(days=1))


def load_callout_summaries(today) -> tuple[PoolSummary | None, BestBuild | None]:
    yesterday = today - timedelta(days=1)
    with SessionLocal() as session:
        winner = best_build(session, yesterday)
        if winner is None:
            pool = session.get(DailySealedPool, yesterday)
            winner = top_gih_build(session, yesterday, default_gih_loader(pool.set_code) if pool else None)
        return pool_summary(session, today), winner


async def best_build_image_or_none(
    bot: commands.Bot, guild: discord.Guild | None, best: BestBuild | None,
) -> bytes | None:
    if best is None or not best.earns_image:
        return None
    try:
        return await best_build_image(bot, guild, best)
    except Exception:
        log.exception("daily-sealed: best build image failed, posting without it")
        return None


async def best_build_image(bot: commands.Bot, guild: discord.Guild | None, best: BestBuild) -> bytes | None:
    deck, discord_id = await asyncio.to_thread(load_best_build_deck, best)
    if deck is None:
        return None
    title = DeckImageTitle(
        day=best.day,
        set_code=best.set_code,
        set_name=set_name_for(best.set_code),
        number=best.number,
        colors=best.colors,
        votes=best.votes,
        total_votes=best.total_votes,
        name=best.name,
        avatar=await builder_avatar(bot, guild, discord_id),
        label=TOP_GIH_LABEL if best.by_gih else BEST_BUILD_LABEL,
    )
    return await asyncio.to_thread(best_build_png, title, deck.cards, deck.basics)


def load_best_build_deck(best: BestBuild) -> tuple[BuildDeck | None, int | None]:
    with SessionLocal() as session:
        return build_deck(session, best.day, best.build_key), builder_discord_id(session, best.day, best.build_key)


async def builder_avatar(bot: commands.Bot, guild: discord.Guild | None, discord_id: int | None) -> bytes | None:
    if discord_id is None:
        return None
    member = guild.get_member(discord_id) if guild else None
    try:
        user = member or bot.get_user(discord_id) or await bot.fetch_user(discord_id)
        return await user.display_avatar.with_size(128).read()
    except discord.HTTPException:
        return None


async def _already_posted(
    channel: discord.TextChannel, bot_user: discord.ClientUser, url: str, since: datetime,
) -> bool:
    async for message in channel.history(after=since, limit=200):
        if message.author.id != bot_user.id:
            continue
        if url in message_text(message) or url in button_urls(message.components):
            return True
    return False


def button_urls(components) -> list[str]:
    urls = []
    for component in components:
        url = getattr(component, "url", None)
        if isinstance(url, str):
            urls.append(url)
        urls.extend(button_urls(getattr(component, "children", None) or []))
    return urls
