"""The forum post a finished practice pod gets, where its players review the draft"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime

import discord
from discord import ui
from discord.ext import commands
from PIL import ImageFont

from bot.config import settings
from bot.database import SessionLocal
from bot.discord_helpers import EM_SPACE, player_url
from bot.models import PodDraftEvent
from bot.services import pod_swiss
from bot.services.card_stats import gih_win_rates
from bot.services.daily_sealed_deck_image import FONT_NUM
from bot.services.pod_deck_color import format_deck_color_emojis
from bot.services.pod_drafts import normalize_player_name, pod_page_url, strip_arena_suffix
from bot.services.pod_launch import event_thread_id_sync, fetch_pod_thread
from bot.services.pod_practice import PracticeRun, practice_for_event
from bot.services.pod_roles import role_member_ids
from bot.services.pod_review_stats import PodReviewStats, pod_review_stats
from bot.services.pod_staging import pod_base_name, pod_family_sync, pod_numeral
from bot.services.pod_tournament import (
    RANK_MEDALS,
    ParticipantDeckData,
    build_podium_view_for_event,
    build_replays_link_button,
    build_thread_link_button,
    clean_caption,
    italicize_lines,
    load_event_deck_data_sync,
    load_participant_displays,
    resolve_announcement_standings,
)
from bot.services.practice_pick_highlights import (
    Highlight,
    PickHighlights,
    SeatedPlayer,
    card_back_url,
    fetch_card_images,
)

log = logging.getLogger(__name__)

THREAD_NAME_LIMIT = 100

_event_locks: dict[str, asyncio.Lock] = {}


@dataclass(frozen=True)
class PracticePod:
    name: str
    title: str
    thread_id: str
    run: PracticeRun
    set_code: str
    event_time: datetime
    pairing_mode: str
    draft_log: dict | None


@dataclass(frozen=True)
class PracticeReview:
    title: str
    preview: str
    card: ui.LayoutView
    highlights: tuple[Highlight, ...]


@dataclass(frozen=True)
class ReviewedPlayer:
    rank: int
    name: str
    slug: str | None
    record: str
    colors: str | None
    first_pick: str | None
    caption: str | None
    screenshot_url: str | None


async def open_practice_review(bot: commands.Bot, event_id: str) -> str | None:
    """The jump URL of the post it opened, None when the pod gets no review"""
    pod = await asyncio.to_thread(load_practice_pod_sync, event_id)
    if pod is None:
        return None
    async with _event_lock(event_id):
        return await _post_review(bot, event_id, pod)


async def refresh_practice_review(bot: commands.Bot, event_id: str) -> None:
    """Show a deck that arrived after the post went up, a no-op until the post exists"""
    pod = await asyncio.to_thread(load_practice_pod_sync, event_id)
    if pod is None:
        return
    async with _event_lock(event_id):
        guild = _guild(bot)
        thread = _review_thread(_review_forum(guild, pod.run), pod.title[:THREAD_NAME_LIMIT])
        if thread is None:
            return
        review = await build_practice_review(event_id, pod, guild)
        if review is None:
            return
        try:
            await _edit_review(thread, review)
        except discord.HTTPException:
            log.warning(f"practice review: could not update the post for event {event_id}", exc_info=True)


async def _post_review(bot: commands.Bot, event_id: str, pod: PracticePod) -> str | None:
    guild = _guild(bot)
    forum = _review_forum(guild, pod.run)
    if forum is None:
        log.warning(f"practice review: no forum matching {pod.run.review_forum_name!r} for event {event_id}")
        return None
    review = await build_practice_review(event_id, pod, guild)
    if review is None:
        log.warning(f"practice review: no standings for event {event_id}")
        return None
    no_pings = discord.AllowedMentions.none()
    try:
        post = await forum.create_thread(name=review.title, content=review.preview, allowed_mentions=no_pings)
        await post.thread.send(view=review.card, allowed_mentions=no_pings)
        for highlight in review.highlights:
            message = await post.thread.send(view=highlight.view, allowed_mentions=no_pings)
            for emoji in highlight.reactions:
                await message.add_reaction(emoji)
    except discord.HTTPException:
        log.warning(f"practice review: could not open the post for event {event_id}", exc_info=True)
        return None
    log.info(f"practice review: opened the post for {pod.name} (event {event_id})")
    await add_pod_players(post.thread, guild, event_id, pod.run)
    return post.thread.jump_url


async def link_review_in_pod_thread(bot: commands.Bot, event_id: str, review_url: str) -> None:
    thread_id = await asyncio.to_thread(event_thread_id_sync, event_id)
    pod_thread = await fetch_pod_thread(bot, int(thread_id)) if thread_id is not None else None
    if pod_thread is None:
        log.warning(f"practice review: no pod thread {thread_id} to link the post for event {event_id}")
        return
    try:
        await pod_thread.send(build_review_link(review_url))
    except discord.HTTPException:
        log.warning(f"practice review: could not link the post in thread {thread_id}", exc_info=True)


def build_review_link(review_url: str) -> str:
    return f"**Draft Review Thread** ➡️ {review_url}"


async def add_pod_players(thread: discord.Thread, guild: discord.Guild, event_id: str, run: PracticeRun) -> None:
    """Add the pod's players without a ping, skipping whoever lacks the role that opens the private forum"""
    displays = await asyncio.to_thread(load_participant_displays, event_id)
    pod_player_ids = {display["discord_id"] for display in displays.values() if display["discord_id"]}
    for player_id in sorted(pod_player_ids & role_member_ids(guild, run.role_name)):
        try:
            await thread.add_user(discord.Object(id=int(player_id)))
        except discord.HTTPException:
            log.warning(f"practice review: could not add {player_id} to thread {thread.id}", exc_info=True)


async def build_practice_review(event_id: str, pod: PracticePod, guild: discord.Guild) -> PracticeReview | None:
    resolved = await resolve_announcement_standings(event_id)
    if resolved is None:
        return None
    standings, _match_states = resolved
    displays = await asyncio.to_thread(load_participant_displays, event_id)
    deck_data = await asyncio.to_thread(load_event_deck_data_sync, event_id)
    stats = await _draft_stats(pod)
    players = _reviewed_players(standings, displays, deck_data, stats)
    if pod.pairing_mode == "team":
        card = await build_podium_view_for_event(event_id, pod.pairing_mode, guild)
    else:
        card = build_review_card(pod, players, guild.id)
    highlights = await _highlights(pod, stats, displays)
    return PracticeReview(pod.title[:THREAD_NAME_LIMIT], build_preview(pod, players), card, highlights)


def build_preview(pod: PracticePod, players: list[ReviewedPlayer]) -> str:
    """The podium, then the time pushed whole onto a phone's second line, as the forum list drops line breaks"""
    podium = []
    names = []
    for player in players:
        medal = RANK_MEDALS.get(player.rank)
        if medal is not None:
            podium.append(f"{medal} **{player.name}**")
            names.append(player.name)
    padding = EM_SPACE * _padding_to_phone_edge(names)
    return f"{(EM_SPACE * 2).join(podium)}{padding} <t:{int(pod.event_time.timestamp())}:f>"


def build_review_card(pod: PracticePod, players: list[ReviewedPlayer], guild_id: int) -> ui.LayoutView:
    container = ui.Container(accent_colour=discord.Color.green())
    container.add_item(ui.TextDisplay(f"## 🏆 {pod.title}\n-# <t:{int(pod.event_time.timestamp())}:f>"))
    container.add_item(ui.Separator())
    for player in players:
        for item in _player_items(player, pod):
            container.add_item(item)
    buttons = ui.ActionRow()
    buttons.add_item(build_replays_link_button(pod.name))
    buttons.add_item(build_thread_link_button(guild_id, pod.thread_id))
    view = ui.LayoutView(timeout=None)
    view.add_item(container)
    view.add_item(buttons)
    return view


def load_practice_pod_sync(event_id: str) -> PracticePod | None:
    with SessionLocal() as session:
        event = session.get(PodDraftEvent, event_id)
        if event is None:
            return None
        practice = practice_for_event(event.name, event.set_code, event.event_time)
        if practice is None:
            return None
        return PracticePod(
            name=event.name, title=_review_title_sync(event_id, event.name), thread_id=event.discord_thread_id,
            run=practice.run, set_code=event.set_code, event_time=event.event_time, pairing_mode=event.pairing_mode,
            draft_log=event.draft_log,
        )


async def _draft_stats(pod: PracticePod) -> PodReviewStats | None:
    if pod.draft_log is None:
        return None
    win_rates = await asyncio.to_thread(gih_win_rates, pod.set_code, settings)
    return pod_review_stats(pod.draft_log, win_rates or {})


async def _highlights(
    pod: PracticePod, stats: PodReviewStats | None, displays: dict[str, dict],
) -> tuple[Highlight, ...]:
    if stats is None:
        return ()
    player_by_seat = {}
    for seat in stats.colors_by_seat:
        display = displays.get(normalize_player_name(seat), {})
        name = display.get("display_name") or strip_arena_suffix(seat)
        player_by_seat[seat] = SeatedPlayer(name, display.get("slug"))
    cards = [late.card for late in stats.late_cards]
    if stats.close_call is not None:
        cards += [stats.close_call.taken, stats.close_call.passed]
    images = await asyncio.to_thread(fetch_card_images, cards) if cards else {}
    pick_highlights = PickHighlights(pod.name, player_by_seat, images)
    highlights = []
    if stats.late_cards:
        highlights.append(pick_highlights.late_cards(stats.late_cards))
    if stats.close_call is not None:
        highlights.append(pick_highlights.close_call(stats.close_call))
    return tuple(highlights)


def _reviewed_players(
    standings: list[pod_swiss.Standing], displays: dict[str, dict], deck_data: dict[str, ParticipantDeckData],
    stats: PodReviewStats | None,
) -> list[ReviewedPlayer]:
    deck_colors: dict[str, str] = {}
    first_picks: dict[str, str] = {}
    if stats is not None:
        deck_colors = {normalize_player_name(seat): colors for seat, colors in stats.colors_by_seat.items()}
        first_picks = {normalize_player_name(seat): card for seat, card in stats.first_pick_by_seat.items()}
    players = []
    for standing in standings:
        key = normalize_player_name(standing.player_name)
        display = displays.get(key, {})
        deck = deck_data.get(key) or ParticipantDeckData(None, None, None)
        players.append(ReviewedPlayer(
            rank=standing.rank, name=display.get("display_name") or standing.player_name, slug=display.get("slug"),
            record=f"{standing.wins}-{standing.losses}", colors=deck.colors or deck_colors.get(key),
            first_pick=first_picks.get(key), caption=deck.screenshot_caption, screenshot_url=deck.screenshot_url,
        ))
    return players


def _player_items(player: ReviewedPlayer, pod: PracticePod) -> list[ui.Item]:
    text = ui.TextDisplay(_player_text(player, pod))
    if player.rank == 1 and player.screenshot_url is not None:
        return [text, ui.MediaGallery(discord.MediaGalleryItem(media=player.screenshot_url))]
    return [ui.Section(text, accessory=ui.Thumbnail(player.screenshot_url or card_back_url()))]


def _player_text(player: ReviewedPlayer, pod: PracticePod) -> str:
    name = f"[{player.name}]({player_url(player.slug, pod.set_code)})" if player.slug else player.name
    placement = RANK_MEDALS.get(player.rank) or pod_numeral(player.rank)
    headline = f"**{placement} {name}  {player.record}**  {format_deck_color_emojis(player.colors)}"
    if player.slug and pod.draft_log is not None:
        headline += f"  [Draft Log]({pod_page_url(pod.name)}/{player.slug}) 📜"
    lines = [headline]
    if player.first_pick:
        lines.append(f"-# P1P1 {player.first_pick}")
    caption = clean_caption(player.caption or "")
    if caption:
        lines.append(italicize_lines(caption))
    return "\n".join(lines)


def _padding_to_phone_edge(names: list[str]) -> int:
    phone_line_ems = 25.5
    medal_ems = 1.38
    gap_ems = 2
    font_size = 100
    font = ImageFont.truetype(FONT_NUM, font_size)
    font.set_variation_by_axes([700])
    used_ems = gap_ems * (len(names) - 1)
    for name in names:
        used_ems += medal_ems + font.getlength(f" {name}") / font_size
    return max(1, round(phone_line_ems - used_ems))


async def _edit_review(thread: discord.Thread, review: PracticeReview) -> None:
    no_pings = discord.AllowedMentions.none()
    await thread.get_partial_message(thread.id).edit(content=review.preview, allowed_mentions=no_pings)
    async for message in thread.history(limit=10, oldest_first=True):
        if message.author.id == thread.owner_id and message.flags.components_v2:
            await message.edit(view=review.card, allowed_mentions=no_pings)
            return


def _event_lock(event_id: str) -> asyncio.Lock:
    return _event_locks.setdefault(event_id, asyncio.Lock())


def _guild(bot: commands.Bot) -> discord.Guild | None:
    return bot.get_guild(settings.discord_guild_id) if settings.discord_guild_id else None


def _review_title_sync(event_id: str, name: str) -> str:
    if len(pod_family_sync(event_id)) < 2:
        return pod_base_name(name)
    return name


def _review_forum(guild: discord.Guild | None, run: PracticeRun) -> discord.ForumChannel | None:
    if guild is None or run.review_forum_name is None:
        return None
    for forum in guild.forums:
        if run.review_forum_name in forum.name.lower():
            return forum
    return None


def _review_thread(forum: discord.ForumChannel | None, title: str) -> discord.Thread | None:
    if forum is None:
        return None
    for thread in forum.threads:
        if thread.name == title and thread.owner_id == thread.guild.me.id:
            return thread
    return None
