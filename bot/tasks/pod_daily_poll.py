"""Daily Pod Launcher — the always-forward-looking "who's playing next" signup surface.

Posts every day at 11:00 ET with the same two columns (Early 14:00, Late 21:00). A slot offers one pod per
format the day carries (`pod_format_schedule`), each with its own signal, roster, quorum and lifecycle, and
each with its own button naming the format it joins. A pod fires once it reaches the threshold, graduating
into a scheduled RSVP card on its own format. Nothing here reads a stored player preference: a press says
which pod it joins, so no format is ever inferred.

Each column rolls on its own clock: the moment its pod's draft starts, the column drops it and opens the
next day's pods, so the board never offers a slot that already happened and interest never resets
overnight. A slot whose start passes unfired rolls the same way. Overnight signups are held, not fired — a
pod graduates only once its own day is the live one, which the morning post re-checks. The morning post
adopts the pods a rolled column already opened, so the fresh board carries what accumulated instead of
starting at zero, and the old message retires to its On This Day history.

A format whose pod already exists is reflected, not reopened: its button writes a Yes to that pod's
scheduled card and creates no signal of its own, so the launcher and the card are two live windows on
one roster and never a duplicate. The other formats at that slot keep gathering behind their own buttons.
Reaching the threshold does not close a pod and neither does its lobby opening: it keeps its full joinable
block until the draft starts, and only then collapses to one line. Every button is a DynamicItem, so a board
that outlives a restart keeps working without a fixed set of keys to pre-register.
"""
from __future__ import annotations

import asyncio
import logging
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone

import discord
from discord.ext import commands

from bot import emojis
from bot.commands.messages import (
    MSG_FORMAT_PREFERENCE_BUTTON,
    MSG_POD_ADDED,
    MSG_YOUR_CUBES_LINE,
    MSG_YOUR_SETS_LINE,
)
from bot.commands.pod_queue import queue_role_mention
from bot.commands.pod_rsvp import (
    REMINDER_CONFIRM_STATE,
    ReminderRsvpButton,
    apply_card_rsvp,
    draft_start_lines,
    headline_embed,
    pod_already_on_embed,
    pod_removed_embed,
    post_scheduled_card,
    refresh_event_rsvp_surfaces,
    register_launcher_refresh,
    set_card_rsvp,
)
from bot.config import settings
from bot.discord_helpers import NBSP, ZWSP, ordinal, run_detached
from bot.services import pod_format
from bot.services import pod_format_interest as fi
from bot.services import pod_format_poll
from bot.services import pod_launch
from bot.services.championship_dates import voting_open
from bot.services.lobby_embed import flex_vote_items
from bot.services.pod_format_vote import VoteFormatsButton
from bot.services.pod_hold_view import build_hold_items
from bot.services.pod_active import (
    add_pod_drafting_hook,
    set_decks_changed_hook,
    set_pod_complete_hook,
    set_podium_posted_hook,
)
from bot.services.ping_roles import (
    SET_CHAMPION_ROLE_NAME,
    ManageRolesButton,
    announce_pod_grant,
    build_pod_guide_button,
    grant_pod_roles,
    organizer_mention,
    pod_card_state,
    register_format_preference_opener,
    send_join_confirmation_card,
)
from bot.services.pod_launcher_copy import (
    ARCHIVE_INTRO,
    BOARD_LEAVE_ALL_LABEL,
    BOARD_LEAVE_EMOJI,
    BOARD_LEAVE_LABEL,
    CUBE_SELECT_PLACEHOLDER,
    INTEREST_DESC_CUBE,
    INTEREST_DESC_FLASHBACK,
    INTEREST_PLACEHOLDER,
    MSG_INTEREST_PROMPT,
    MSG_INTEREST_SAVED,
    MSG_LEAVE_WHICH_POD,
    MSG_POD_THAT_NEEDS_YOU,
    MSG_ON_BOTH_PODS,
    MSG_ON_NO_POD,
    MSG_ON_SEVERAL_PODS,
    MSG_POLL_INACTIVE,
    MSG_RANK_EMPTY,
    MSG_REMOVED_FROM_PODS,
    MSG_SLOT_CLOSED,
    PLAY_AGAIN_BUTTON,
    PLAY_AGAIN_INTRO,
    PLAY_AGAIN_LOVE_EMOJI,
    PLAY_AGAIN_NEXT,
    PLAY_AGAIN_SIGNED_UP,
    POLL_FORMAT_SEVERAL,
    POLL_INTRO_TIME_AND_FORMAT,
    POLL_INTRO_TIME_ONLY,
    POLL_MECHANICS,
    POLL_TITLE,
    RANK_BUTTON_EMOJI,
    RANK_BUTTON_LABEL,
    RANK_MODAL_EXPLAINER,
    RANK_MODAL_FIELD,
    RANK_MODAL_PLACEHOLDER,
    FINISHED_MARK,
    NEXT_EMOJI,
    PLAYING_MARK,
    RANK_MODAL_TITLE,
    SAVE_BUTTON_EMOJI,
    SAVE_BUTTON_LABEL,
)
from bot.services.pod_reminder_copy import SLOT_FIRE_PING
from bot.services.pod_practice import practice_for_event, practice_for_pod, practice_on, practice_role_name
from bot.services.pod_roles import find_role, role_mention
from bot.services.pod_signals import (
    OFF_GRID_SLOTS,
    SLOT_ALC,
    SLOT_BONUS,
    SLOT_EARLY,
    SLOT_LATE,
    SLOT_ORDER,
    RSVP_MAYBE,
    RSVP_NO,
    RSVP_YES,
    SCHEDULE_TZ,
    STATUS_EXPIRED,
    POST_HOUR_ET,
    bucket_by_key,
    bucket_role_name,
    format_of,
    is_daily_bonus_time,
    slot_of,
    should_fire,
    slot_can_fire,
    slot_role_name_for_event_time,
    time_key_of,
)
from bot.services.pod_drafts import TABLE_SUFFIX_RE
from bot.services.pod_slot import pod_display_name, pod_slot_label, practice_slot_label
from bot.services.practice_review_post import (
    link_review_in_pod_thread,
    open_practice_review,
    refresh_practice_review,
)
from bot.tasks.practice_pods import post_due_practice_pods
from bot.services.pod_staging import pod_index, pod_is_numbered
from bot.services.pod_tournament import (
    CHAMPIONSHIP_DEADLINE_SECONDS,
    build_podium_link_button,
)
from bot.sets import active_set_code, set_name_for
from bot.slug import slugify
from bot.tasks.pod_draft_reminder import register_reminder_view_builder
from bot.tasks.pod_underfill import (
    clear_slot_nudge,
    hand_slot_nudge_to_card,
    refresh_slot_nudge,
    schedule_slot_underfill_checks,
)


log = logging.getLogger(__name__)

LAUNCHER_CLOSE_LOOKBACK_DAYS = 3
PLAY_AGAIN_FLOOR_MIN = 5
PLAY_AGAIN_PODIUM_SLACK_SECONDS = 60
PLAY_AGAIN_FALLBACK_SECONDS = CHAMPIONSHIP_DEADLINE_SECONDS + PLAY_AGAIN_PODIUM_SLACK_SECONDS

_repost_lock = asyncio.Lock()
_roll_lock = asyncio.Lock()
_PLAY_AGAIN_POSTED: set[str] = set()
_REVIEWS_AWAITING_SIGNOFF: dict[str, str] = {}

CHAMPIONSHIP_SLOT_LABEL = "Set Championship"
CHAMPIONSHIP_CROWN = "👑"
CHAMPIONSHIP_POINTER_TOP = 8

FAR_FUTURE = datetime.max.replace(tzinfo=timezone.utc)

FIELD_VALUE_LIMIT = 1024


def init_daily_poll(bot: commands.Bot) -> None:
    register_launcher_refresh(refresh_launcher_for_date)
    add_pod_drafting_hook(roll_slot_after_draft_start)
    set_pod_complete_hook(roll_slot_after_pod)
    set_podium_posted_hook(follow_up_podium)
    set_decks_changed_hook(refresh_practice_review)
    pod_launch.set_slot_roll_hook(roll_slot_after_expiry)
    bot.pod_scheduler.add_job(
        fire_daily_poll, "cron", args=[bot], hour=POST_HOUR_ET, minute=0,
        timezone=SCHEDULE_TZ, id="pod-daily-poll", replace_existing=True,
    )
    log.info(f"scheduled daily pod launcher at {POST_HOUR_ET:02d}:00 ET")


def _poll_channel(bot: commands.Bot) -> "discord.abc.Messageable | None":
    """The launcher lives in the coordination channel, not pod-draft-chat, so a busy chat can't bury it.
    Every post resolves through here, and so does a re-render whose board records no channel of its own."""
    return bot.get_channel(settings.pod_draft_channel_id)


async def fire_daily_poll(bot: commands.Bot) -> None:
    """Post today's board with the day's ping, replacing the one the evening repost may already have put up
    for today. The board itself is what players read, so the day's ping goes on a fresh board at the bottom
    of the channel instead of on a line pointing up at one posted the day before. Adoption moves every open
    row onto the new message first, so the one it replaces is left holding nothing and is deleted."""
    today = datetime.now(SCHEDULE_TZ).date()
    channel = _poll_channel(bot)
    if channel is None:
        log.warning("fire_daily_poll: coordination channel unresolved")
        return
    await post_due_practice_pods(bot)
    superseded = await asyncio.to_thread(pod_launch.launcher_ref_for_date_sync, today)
    message = await post_launcher(bot, channel, today)
    if message is not None:
        log.info(f"posted daily pod launcher for {today} as message {message.id}")
        if superseded is not None:
            await _delete_launcher_message(bot, superseded)
    await close_recent_launchers(bot, today)
    await pod_launch.close_past_pod_cards()


async def _delete_launcher_message(bot: commands.Bot, ref: tuple[str, str]) -> None:
    """Delete a board a fresh post has replaced. Nothing links to a launcher message, and the day it covered
    keeps its history on the retired card the evening transition left behind, so there is nothing to keep."""
    channel_id, message_id = ref
    channel = bot.get_channel(int(channel_id))
    if channel is None:
        return
    try:
        message = await channel.fetch_message(int(message_id))
        await message.delete()
    except discord.HTTPException:
        log.warning(f"could not delete the superseded launcher message {message_id}", exc_info=True)


async def catch_up_daily_poll(bot: commands.Bot) -> None:
    """Startup safety net for the morning post. The cron is re-armed for its next future fire every start, so
    a bot that was down at the post hour skips that day's post altogether, and the morning post is the only
    thing that graduates the pods that filled overnight: without this they sit full until their slot time
    passes and expires. Posts the missing board, or runs the graduation pass when the board is already up.

    A board for today that went up before the post hour is the previous day's repost, not the day's post, so it is
    caught up too: the day's ping is still owed.

    A board that stands is repainted on the way out, so a deploy that changes what the board says lands on the
    message already posted: it is edited in place all day and nothing else redraws it until the next signup,
    which can be hours later. A board this just posted is already current and is left alone.

    Whether the day's post is owed is read off the channel, never the signal rows: a board whose every slot is
    covered by an existing pod binds no row, so a fresh post is invisible to a DB lookup and every deploy
    would re-post it. The channel is the truth for what is on screen."""
    await post_due_practice_pods(bot)
    now = datetime.now(SCHEDULE_TZ)
    today = now.date()
    channel = _poll_channel(bot)
    if now.hour >= POST_HOUR_ET:
        if channel is None:
            log.warning("catch_up_daily_poll: coordination channel unresolved")
            return
        post_hour = now.replace(hour=POST_HOUR_ET, minute=0, second=0, microsecond=0)
        existing = await _launcher_posted_since(channel, post_hour, bot)
        if existing is None:
            log.info(f"catching up the daily launcher for {today}, missed at the post hour")
            await fire_daily_poll(bot)
            return
        log.info(f"launcher {existing.id} already up for {today}; graduating and re-rendering at startup")
        guild_id = str(channel.guild.id) if channel.guild else ""
        await bind_board_slots(bot, guild_id, str(channel.id), str(existing.id), today)
        await _graduate_held_slots(bot, str(existing.id), today)
        await _rerender_poll(bot, str(existing.id), today, channel)
        return
    board = await asyncio.to_thread(pod_launch.live_launcher_board_sync)
    if board is None:
        return
    guild_id, channel_id, message_id, board_date = board
    log.info(f"re-rendering the live launcher {message_id} for {board_date} at startup")
    await bind_board_slots(bot, guild_id, channel_id, message_id, board_date)
    await _rerender_poll(bot, message_id, board_date)


async def _launcher_posted_since(
    channel: "discord.abc.Messageable", moment: datetime, bot: commands.Bot,
) -> "discord.Message | None":
    """The bot's own launcher board posted in this channel at or after `moment`, or None. Read off the
    channel so a board that bound no signal row is still found."""
    async for message in channel.history(after=moment, limit=None):
        if message.author == bot.user and _has_launcher_embed(message):
            return message
    return None


def _has_launcher_embed(message: "discord.Message") -> bool:
    for embed in message.embeds:
        if embed.description and POLL_TITLE in embed.description:
            return True
    return False


def _posted_before(message_id: str, moment: datetime) -> bool:
    return discord.utils.snowflake_time(int(message_id)) < moment


async def post_launcher(
    bot: commands.Bot, channel: "discord.abc.Messageable", signal_date: date,
    *, ping: bool = True, graduate: bool = True,
) -> discord.Message | None:
    """Render and post the day's launcher, bind a lazy signal per open slot and arm its expiry and underfill
    beats, then re-render and graduate whatever arrived overnight. Shared by the daily cron and `!test poll`
    so both drive the identical surface.

    Binding adopts the slots a rolled column already opened for today, so the fresh board carries the
    signups collected since yesterday and the first render (which runs before binding, off an empty board)
    is corrected by the re-render right after.

    A slot whose time already passed is closed and rolled here rather than armed: an expiry job dated in the
    past is a misfire APScheduler drops, which would leave the column offering a dead slot until a restart
    swept it. Reached whenever a board is posted late in the day, by the startup catch-up after downtime or
    by `!test poll`, and it runs before graduation so a slot full but already started never fires a pod into
    the past.

    `ping` and `graduate` are both off for the evening repost, which posts the next day's board hours early:
    the day's one ping belongs to the morning post, and graduating a slot that filled before its day arrived
    would post its card ten hours ahead of the draft.

    A day carrying no slot at all gets no board and no ping: the schedule offers nothing there and no pod was
    made by hand, so the post would be an empty board over the day's queue ping."""
    guild = getattr(channel, "guild", None)
    guild_id = str(guild.id) if guild else ""
    slots = await asyncio.to_thread(pod_launch.launcher_snapshot_sync, "", signal_date)
    if not slots:
        log.info(f"no pods offered on {signal_date}, skipping the launcher post")
        return None
    message = await channel.send(
        content=poll_ping_line(guild, signal_date) if ping else None, embed=build_poll_embed(slots, guild),
        view=PodPollView(slots, guild), allowed_mentions=discord.AllowedMentions(roles=ping),
    )
    await bind_board_slots(bot, guild_id, str(channel.id), str(message.id), signal_date)
    await _rerender_poll(bot, str(message.id), signal_date, channel)
    if graduate:
        await _graduate_held_slots(bot, str(message.id), signal_date)
    return message


async def _graduate_held_slots(bot: commands.Bot, message_id: str, signal_date: date) -> None:
    """Fire the slots that reached the threshold before their day arrived. A rolled column collects signups
    all evening but holds, so the morning post is where a full slot finally graduates into a pod."""
    candidates = await asyncio.to_thread(pod_launch.slot_fire_candidates_sync, message_id, signal_date)
    for state in candidates:
        claimed = await asyncio.to_thread(
            pod_launch.claim_fire_with_players_sync, state.signal_id, settings.pod_signal_fire_threshold,
        )
        if not claimed:
            continue
        log.info(f"graduating held slot {state.signal_id} at the daily post with {state.count} signups")
        await _launch_slot(bot, state, message_id)


def poll_ping_line(guild: discord.Guild | None, signal_date: date) -> str | None:
    mentions = [queue_role_mention(guild)]
    practice = practice_on(signal_date)
    if practice is not None:
        practice_role = find_role(guild, practice.run.role_name)
        mentions.append(practice_role.mention if practice_role else None)
    line = " ".join(mention for mention in mentions if mention)
    return line or None


def build_poll_embed(
    slots: list[pod_launch.LauncherSlot], guild: discord.Guild | None = None, closed: bool = False,
    board_date: date | None = None,
) -> discord.Embed:
    """One inline field per bucket, so the two slots read as two columns and each column stacks its slots
    by time: a finished pod above the next day's gathering slot, under one slot-name header with Played
    and Next sections. The description carries only the choice a reader has to make, and the mechanics
    follow the columns as a full-width field: an embed renders every field after its description, so a
    field is the only way to seat that copy below the board. `closed` renders the terminal state as a
    compact On This Day history list in the description instead of columns, so a reader scrolling up sees
    the day's results with no empty column space.

    A live board titles itself after the earliest slot it still carries, so a board whose columns rolled
    names the day it plays. A retired board is a record of one day, so `board_date` titles and filters it:
    the later-day pods a rolled column opened belong to that day's own history."""
    day = _title_day(slots, closed, board_date)
    title = f"{POLL_TITLE} - {day:%b %-d}" if day else POLL_TITLE
    heading = f"## {NBSP * 2}🚀 {title}"
    if closed:
        return _archive_embed(slots, guild, heading, day)
    codes = _offered_formats(slots)
    several = len(codes) > 1
    intro = POLL_INTRO_TIME_AND_FORMAT if several else _one_format_intro(codes)
    parts = (heading, intro, _format_legend(codes, guild) if several else "")
    description = "\n".join(part for part in parts if part)
    embed = discord.Embed(description=description, color=discord.Color.green())
    _add_column_groups(embed, _column_groups(slots), guild)
    embed.add_field(name=ZWSP, value=_mechanics_note(several), inline=False)
    return embed


def _column_groups(slots: list[pod_launch.LauncherSlot]) -> list[list[list[pod_launch.LauncherSlot]]]:
    pair = [_key_slots(slots, slot_key) for slot_key in _slot_order(slots) if slot_key not in OFF_GRID_SLOTS]
    off_grid_keys = _off_grid_keys(slots)
    if pair and _has_daily_bonus(slots):
        pair[0] = pair[0] + _key_slots(slots, SLOT_BONUS)
    off_grid = _off_grid_columns(slots, off_grid_keys)
    if off_grid and _off_grid_placed_first(slots, off_grid_keys):
        return [off_grid, pair]
    if off_grid:
        return [pair, off_grid]
    return [pair]


def _add_column_groups(
    embed: discord.Embed, groups: list[list[list[pod_launch.LauncherSlot]]], guild: discord.Guild | None,
) -> None:
    """Two stacked inline rows are each padded to three cells so their columns line up. Discord sizes a row by
    its inline count, so unequal rows misalign and a full-width break would leave a band between them. A lone
    Bonus or ALC Practice pod stays full-width, and a board with neither keeps the pair at half width."""
    rendered = []
    for group in groups:
        column_values = [_clamped_value(_stacked_column_value(column, guild)) for column in group]
        values = [value for value in column_values if value]
        if values:
            rendered.append((group, values))
    inline_groups = sum(1 for group, _ in rendered if not (len(group) == 1 and _group_is_off_grid(group)))
    stacked = inline_groups >= 2
    for group, values in rendered:
        if len(group) == 1 and _group_is_off_grid(group):
            embed.add_field(name=ZWSP, value=values[0], inline=False)
            continue
        for value in values:
            embed.add_field(name=ZWSP, value=value, inline=True)
        if stacked:
            for _ in range((-len(values)) % 3):
                embed.add_field(name=ZWSP, value=ZWSP, inline=True)


def _stacked_column_value(column: list[pod_launch.LauncherSlot], guild: discord.Guild | None) -> str:
    """A column carrying a second slot_key below its own, like the daily Bonus under Early"""
    segments: list[list[pod_launch.LauncherSlot]] = []
    for slot in column:
        if segments and slot_of(segments[-1][-1].bucket_key) == slot_of(slot.bucket_key):
            segments[-1].append(slot)
        else:
            segments.append([slot])
    return f"\n{NBSP}\n".join(_column_value(segment, guild) for segment in segments or [column])


def _off_grid_columns(
    slots: list[pod_launch.LauncherSlot], slot_keys: tuple[str, ...],
) -> list[list[pod_launch.LauncherSlot]]:
    """One column per slot and format, earliest first, so two bonus pods of different formats read as two columns."""
    by_column: dict[tuple[str, str | None], list[pod_launch.LauncherSlot]] = {}
    for slot_key in slot_keys:
        for slot in _key_slots(slots, slot_key):
            by_column.setdefault((slot_key, slot.set_code), []).append(slot)
    columns = [column for column in by_column.values() if _gathering_groups(column)]
    columns.sort(key=lambda column: min((slot.slot_time for slot in column if slot.slot_time), default=FAR_FUTURE))
    return columns


def _group_is_off_grid(group: list[list[pod_launch.LauncherSlot]]) -> bool:
    for column in group:
        for slot in column:
            return slot_of(slot.bucket_key) in OFF_GRID_SLOTS
    return False


def _title_day(
    slots: list[pod_launch.LauncherSlot], closed: bool, board_date: date | None,
) -> date | None:
    if closed and board_date is not None:
        return board_date
    slot_times = [slot.slot_time for slot in slots if slot.slot_time is not None]
    if not slot_times:
        return None
    return min(slot_times).astimezone(SCHEDULE_TZ).date()


def _offered_formats(slots: list[pod_launch.LauncherSlot]) -> list[str]:
    """The distinct formats a reader can still join, latest set first then in column order. Per-slot
    schedules can put different formats on one board, so every one is collected."""
    codes = []
    for slot in slots:
        if slot.championship or slot.locked or _slot_closed(slot) or not slot.set_code or slot.set_code in codes:
            continue
        codes.append(slot.set_code)
    latest = active_set_code()
    if latest in codes:
        codes = [latest] + [code for code in codes if code != latest]
    return codes


def _one_format_intro(codes: list[str]) -> str:
    """The intro of a board whose every pod plays one format, which names that format in place of the legend
    a board offering a choice carries. A cube keeps its card list linked here, since dropping the legend
    would otherwise take the only way in to the list."""
    if not codes:
        return POLL_INTRO_TIME_ONLY.format(format="").rstrip()
    code = codes[0]
    name = pod_format.format_name_link(code)
    if not pod_format.is_custom(code):
        name = f"**{name}**"
    return POLL_INTRO_TIME_ONLY.format(format=f"{fi.format_emoji(code)} {name}")


def _format_legend(codes: list[str], guild: discord.Guild | None) -> str:
    """One line per format the board offers: the full name glossing the abbreviated code a column header
    carries, a cube's CubeCobra link, and the role that gets pinged for it. A board offering one format
    renders none of it: there is nothing to tell apart, and one line naming the set the whole board already
    plays is a line between the reader and the slots.

    Deliberately not a numbered list of choices: slot_keys can sit on different days carrying different formats,
    and a numbered slate would then claim a pod is on offer tonight when it is tomorrow's. Which format is
    where stays the columns' job."""
    lines = []
    for code in codes:
        name = pod_format.format_name_link(code)
        if not pod_format.is_custom(code):
            name = f"**{name}**"
        lines.append(f"{fi.format_emoji(code)} {name} {_format_role_label(guild, code)}")
    return "\n".join(lines)


def _mechanics_note(several: bool) -> str:
    """How a pod works, seated below the board because it only matters once a reader has picked a time. The
    first-to-fill line closes it, next to the marker it explains, and only when there is more than one
    format, since a single-format board never renders that marker."""
    mechanics = POLL_MECHANICS.format(
        threshold=settings.pod_signal_fire_threshold, lead=pod_launch.REMINDER_LEAD_MIN,
    )
    if several:
        return f"{mechanics}\n{POLL_FORMAT_SEVERAL}"
    return mechanics


def _archive_embed(
    slots: list[pod_launch.LauncherSlot], guild: discord.Guild | None, heading: str, day: date | None,
) -> discord.Embed:
    """The retired card: On This Day plus one line per pod the day played, all in the description, so it
    reads as a compact day-history with no empty column space. A second table adds its own line.

    A board carries the later-day pods its rolled columns opened, which the live card wants and this one
    does not: they belong to their own day's history, and that day's board records them."""
    lines = [_finished_line(slot, guild) for slot in slots if _played_on_day(slot, day)]
    body = "\n".join(line for line in lines if line) if lines else "-"
    return discord.Embed(
        description=f"{heading}\n{ARCHIVE_INTRO}\n{body}", color=discord.Color.dark_grey(),
    )


def _played_on_day(slot: pod_launch.LauncherSlot, day: date | None) -> bool:
    """Whether a pod belongs to the retired board's day. A pod with no start time at all is kept: it is a
    real played pod, and dropping it would lose it from every history."""
    if not slot.committed:
        return False
    if day is None or slot.slot_time is None:
        return True
    return slot.slot_time.astimezone(SCHEDULE_TZ).date() == day


def _slot_order(slots: list[pod_launch.LauncherSlot]) -> list[str]:
    """Slot keys in first-seen order, so each renders as one column in the order slots arrive. A slot_key is
    the column a slot belongs to for life, so a slot that rolled from a weekday to a weekend stays in the
    column it started in instead of opening a third one."""
    order: list[str] = []
    for slot in slots:
        slot_key = slot_of(slot.bucket_key)
        if slot_key is not None and slot_key not in order:
            order.append(slot_key)
    return order


def _ordered_slots(slots: list[pod_launch.LauncherSlot]) -> list[str]:
    """Button order: the daily Bonus sits between Early and Late, other off-grid pods follow their row"""
    present = _slot_order(slots)
    off_grid_keys = _off_grid_keys(slots)
    if _has_daily_bonus(slots):
        fixed = [slot_key for slot_key in SLOT_ORDER if slot_key in present]
    else:
        fixed = [slot_key for slot_key in present if slot_key not in OFF_GRID_SLOTS]
    off_grid = [slot_key for slot_key in present if slot_key in off_grid_keys]
    if not off_grid:
        return fixed
    return off_grid + fixed if _off_grid_placed_first(slots, off_grid_keys) else fixed + off_grid


def _off_grid_keys(slots: list[pod_launch.LauncherSlot]) -> tuple[str, ...]:
    """The slots that render as their own columns: the daily Bonus folds into Early, any other Bonus stands apart"""
    if _has_daily_bonus(slots):
        return (SLOT_ALC,)
    return OFF_GRID_SLOTS


def _has_daily_bonus(slots: list[pod_launch.LauncherSlot]) -> bool:
    for slot in _key_slots(slots, SLOT_BONUS):
        if slot.slot_time is not None and is_daily_bonus_time(slot.slot_time):
            return True
    return False


def _off_grid_placed_first(slots: list[pod_launch.LauncherSlot], slot_keys: tuple[str, ...]) -> bool:
    """Whether the earliest open off-grid pod starts earlier in the day than Early, or Late with no Early column"""
    open_starts = []
    for slot in slots:
        if slot_of(slot.bucket_key) not in slot_keys or slot.locked or _slot_closed(slot) or slot.slot_time is None:
            continue
        open_starts.append(slot.slot_time)
    reference = _slot_start(slots, SLOT_EARLY) or _slot_start(slots, SLOT_LATE)
    if not open_starts or reference is None:
        return False
    return _clock_time(min(open_starts)) < _clock_time(reference)


def _clock_time(moment: datetime) -> time:
    return moment.astimezone(SCHEDULE_TZ).time()


def _slot_start(slots: list[pod_launch.LauncherSlot], slot_key: str) -> datetime | None:
    times = [slot.slot_time for slot in slots if slot_of(slot.bucket_key) == slot_key and slot.slot_time]
    return min(times) if times else None


def _key_slots(slots: list[pod_launch.LauncherSlot], slot_key: str) -> list[pod_launch.LauncherSlot]:
    """A slot_key's slots stacked earliest first, so today's block sits above the next day's in the column."""
    matches = [slot for slot in slots if slot_of(slot.bucket_key) == slot_key]
    return sorted(matches, key=lambda slot: slot.slot_time or FAR_FUTURE)


def _time_groups(
    bucket_slots: list[pod_launch.LauncherSlot],
) -> list[list[pod_launch.LauncherSlot]]:
    """A column's pods grouped by start time, earliest first. A group renders as one dated block, so a slot
    offering two formats reads as two format blocks under one header rather than as two slots."""
    groups: dict[datetime, list[pod_launch.LauncherSlot]] = {}
    for slot in bucket_slots:
        groups.setdefault(slot.slot_time or FAR_FUTURE, []).append(slot)
    return [groups[slot_time] for slot_time in sorted(groups)]


def _clamped_value(value: str) -> str:
    """A column that still runs past what an embed field holds, cut on a line boundary so it renders as
    markdown instead of a severed link. Discord refuses the whole edit over one long field, which froze a
    live board for a day and stopped it tracking every signup on it. The Played cap keeps a column far
    inside the limit, so this only ever catches a Next section carrying enormous rosters."""
    if len(value) <= FIELD_VALUE_LIMIT:
        return value
    kept = value[:FIELD_VALUE_LIMIT].rsplit("\n", 1)[0]
    return kept or value[:FIELD_VALUE_LIMIT]


def _column_value(
    bucket_slots: list[pod_launch.LauncherSlot], guild: discord.Guild | None,
) -> str:
    """One slot_key column: the pods it offers, then the championship it points at. A championship is read-only
    and carries its own header, so it renders as a block below the column's own pods and never replaces
    them: on the eve of a championship the column still shows the pod it offers that day. A championship whose
    draft has started leaves the board like any started pod, its record kept on the retired board."""
    pods = [slot for slot in bucket_slots if not slot.championship]
    blocks = _pod_blocks(pods, guild)
    upcoming_championships = [slot for slot in bucket_slots if slot.championship and not slot.locked]
    blocks += [block for block in (_championship_block(slot, guild) for slot in upcoming_championships) if block]
    return f"\n{NBSP}\n".join(blocks) if blocks else "-"


def _pod_blocks(bucket_slots: list[pod_launch.LauncherSlot], guild: discord.Guild | None) -> list[str]:
    """The blocks a column's own pods render as, one per start time it still takes signups for.

    A pod whose draft started leaves the board: the card is a signup surface, and a row nobody can act on
    reads as one more thing to work out before finding the slot that is still open. The day's pods keep
    their record on the retired On This Day board.

    Reaching the threshold does not take a pod off the board, and neither does its lobby opening. A pod
    keeps taking signups until the draft starts, so it stays a full roster block until then."""
    groups = _gathering_groups(bucket_slots)
    if not groups:
        return [f"{_slot_name_only(bucket_slots[0], guild)}\n-"] if bucket_slots else []
    blocks = []
    for index, group in enumerate(groups):
        block = _group_block(group, guild, named=index == 0)
        if block:
            blocks.append(block)
    return blocks


def _gathering_groups(
    bucket_slots: list[pod_launch.LauncherSlot],
) -> list[list[pod_launch.LauncherSlot]]:
    """A column's pods still taking signups, grouped by start time, earliest first. A format still gathering
    at a time another format is already drafting keeps its own block instead of leaving with it.

    A pod that started and a slot that closed unfired both leave: neither can be pressed, and a column says
    more by offering the next slot it opened than by listing what is over."""
    groups = [
        [slot for slot in group if not slot.locked and not _slot_closed(slot)]
        for group in _time_groups(bucket_slots)
    ]
    return [group for group in groups if group]


def _group_block(
    group: list[pod_launch.LauncherSlot], guild: discord.Guild | None, named: bool = True,
) -> str | None:
    """One full self-contained block for a slot time: the date, then a block per format the slot carries.

    The slot_key name leads the column's first block only. A later dated block is another time in the same
    column, a pod moved off its slot or a day this column rolled to, and repeating the name there reads as a
    second slot. The Played and Next sections do the same, heading the column once."""
    if bucket_by_key(group[0].bucket_key) is None:
        return None
    parts = [_group_header(group, guild)] if named else []
    when = _slot_when_line(group[0])
    if when:
        parts.append(when)
    parts.append(_group_body(group, guild))
    return "\n".join(parts)


def _group_header(group: list[pod_launch.LauncherSlot], guild: discord.Guild | None) -> str:
    """The slot_key header with its countdown beside it. Without this the block carries a date and nothing about
    how soon the pod starts."""
    lead = group[0]
    name = _slot_name_only(lead, guild)
    if lead.slot_time is None:
        return name
    return f"{name}{NBSP}{NBSP}<t:{int(lead.slot_time.timestamp())}:R>"


def _group_body(group: list[pod_launch.LauncherSlot], guild: discord.Guild | None) -> str:
    """The slot's pods in the day's format order, whatever state each is in, so a format holds its place in
    the column from the moment it is offered until it is played."""
    shared = _shared_roster_names(group)
    blocks = [block for block in (_pod_block(slot, guild, shared) for slot in group) if block]
    return f"\n> {NBSP}\n".join(blocks) if blocks else "-"


def _shared_roster_names(group: list[pod_launch.LauncherSlot]) -> set[str]:
    """The players this slot lists on more than one of its pods, gathering or already fired, who each of
    those rosters marks. Read off the rosters the slot renders, so a pod nobody scheduled and a pod that
    graduated an hour ago both count without either one saying so."""
    pods_per_name: Counter[str] = Counter()
    for slot in group:
        pods_per_name.update(set(slot.names))
    return {name for name, pods in pods_per_name.items() if pods > 1}


def _pod_block(
    slot: pod_launch.LauncherSlot, guild: discord.Guild | None, shared: set[str],
) -> str | None:
    """One pod inside its slot: its format header over its roster. A pod that started renders nowhere on the
    board and never reaches here."""
    if slot.set_code is None:
        return None
    return _roster_block(slot, guild, shared)


def _championship_block(slot: pod_launch.LauncherSlot, guild: discord.Guild | None) -> str | None:
    """The championship slot_key's own block: crown, set symbol, the role at stake, date, then the thread link
    and top RSVPs. The header names `@Set Champion` rather than the event, so the column says what the pod
    is played for. The button below it keeps the event name, since a button label cannot carry a mention."""
    if bucket_by_key(slot.bucket_key) is None:
        return None
    when = _slot_when_line(slot)
    symbol = emojis.get(slot.set_code.lower()) if slot.set_code else ""
    label = role_mention(guild, SET_CHAMPION_ROLE_NAME)
    title_line = " ".join(part for part in (CHAMPIONSHIP_CROWN, symbol, label) if part)
    header = f"{title_line}\n{when}" if when else title_line
    return f"{header}\n{_championship_body(slot, guild)}"


def _slot_name_only(slot: pod_launch.LauncherSlot, guild: discord.Guild | None) -> str:
    """The slot_key header wears its ping role, so the colored pill both names the column and shows the role a
    player joins to be pinged for it."""
    bucket = bucket_by_key(slot.bucket_key)
    slot_emoji = emojis.resolve(bucket.emoji) if bucket else None
    role = find_role(guild, bucket_role_name(slot.bucket_key) or "")
    label = role.mention if role else (bucket.name if bucket else slot.bucket_key)
    return " ".join(part for part in (slot_emoji, label) if part)


def _slot_when_line(slot: pod_launch.LauncherSlot) -> str:
    return f"<t:{int(slot.slot_time.timestamp())}:F>" if slot.slot_time else ""


def _finished_line(slot: pod_launch.LauncherSlot, guild: discord.Guild | None) -> str:
    """The archive form: a full-width line, so the event name and the winner both run at full length."""
    return _finished_row(slot, guild, slot.thread_name or "", slot.winner or "")


def _finished_row(
    slot: pod_launch.LauncherSlot, guild: discord.Guild | None, text: str, winner: str,
) -> str:
    """A trophy once the pod is played (else a playing mark), the pod name linking to its Discord thread,
    then the LLU glyph and the winner linking to that player's seat on the website pod page. A team draft
    is credited to its winning side, which has no seat, so that name links nowhere."""
    mark = FINISHED_MARK if slot.finished else PLAYING_MARK
    card_url = _card_url(guild, slot)
    pod_link = f"[__**{text}**__]({card_url})" if card_url and text else text
    parts = [f"{mark} {pod_link}" if pod_link else mark]
    if winner:
        seat_url = _winner_seat_url(slot)
        name = f"[__**{winner}**__]({seat_url})" if seat_url else f"__**{winner}**__"
        parts.append(f"{emojis.prefix('llu')}{name}")
    return f"{NBSP}{NBSP}".join(parts)


def _winner_seat_url(slot: pod_launch.LauncherSlot) -> str | None:
    """The winner's seat on the pod's website page, mirroring the frontend's `/pods/<event>/<player>` route
    built from the event name and the winner's player slug. Without a slug it points at the pod page
    itself, which is where a team draft and an unlinked winner land."""
    if not slot.thread_name:
        return None
    base = f"{settings.public_site_url.rstrip('/')}/pods/{slugify(slot.thread_name)}"
    return f"{base}/{slot.winner_slug}" if slot.winner_slug else base


def _championship_body(slot: pod_launch.LauncherSlot, guild: discord.Guild | None) -> str:
    """The championship slot_key on the launcher: a link into the thread and the current top Yes RSVPs,
    read-only. Signup happens in the thread, so this slot_key carries no join toggle."""
    lines: list[str] = []
    link = _committed_card_link(guild, slot)
    if link:
        lines.append(link)
    for index, name in enumerate(slot.names[:CHAMPIONSHIP_POINTER_TOP], 1):
        lines.append(f"> {index}. {name}")
    return "\n".join(lines) if lines else "-"


def _roster_block(slot: pod_launch.LauncherSlot, guild: discord.Guild | None, shared: set[str]) -> str:
    """One pod's block: the words its own button carries, over its own roster, so a press lands on a block a
    reader recognizes. A member the slot lists on another pod too carries the flexible marker and sits at the
    end of the roster, so the players this pod holds alone read first. An empty pod still renders its header
    over a dash, so a slot nobody joined yet keeps advertising every format it offers."""
    icon = fi.format_emoji(slot.set_code)
    label = _pod_header_label(slot, guild)
    count = f" **({slot.count})**" if slot.count else ""
    lines = [f"> {_marked_name(name, shared)}" for name in _marked_last(slot.names, shared)] or ["> -"]
    return "\n".join([f"{icon} {label}{count}"] + lines)


def _pod_header_label(slot: pod_launch.LauncherSlot, guild: discord.Guild | None) -> str:
    """The words the pod's own button carries, linking to its coordination card once it has one. A pod split
    into a second table keeps that table's ordinal, which is otherwise the only thing telling two tables of
    one format at one time apart."""
    label = _slot_label(slot)
    index = _table_ordinal(slot.thread_name or "")
    if index:
        label = f"{label} {ordinal(index)}"
    card_url = _card_url(guild, slot) if slot.committed else None
    return f"[__**{label}**__]({card_url})" if card_url else f"**{label}**"


def _table_ordinal(name: str) -> int | None:
    """The number telling one table of a pod from the next: the ` - Table N` a table opened off a running
    lobby inherits, or the number a split gave every table it made. A pod running one table has neither,
    and its header carries no ordinal."""
    match = TABLE_SUFFIX_RE.search(name)
    if match:
        return int(match.group(1))
    return pod_index(name) if pod_is_numbered(name) else None


def _marked_last(names: list[str], shared: set[str]) -> list[str]:
    """The roster with the marked players at the end, each group keeping join order. A pod's own crowd is what
    a reader counts, so the bodies it shares with the table beside it read last."""
    return [name for name in names if name not in shared] + [name for name in names if name in shared]


def _slot_closed(slot: pod_launch.LauncherSlot) -> bool:
    """A slot whose recruiting window is over with no pod to show for it, the state the column marks Closed
    and the button row disables. A committed slot is never this: it has a pod, whatever its own status says."""
    return slot.status == STATUS_EXPIRED and not slot.committed


def _marked_name(name: str, shared: set[str]) -> str:
    return f"{fi.FLEXIBLE_MARKER} {name}" if name in shared else name


def _format_role_name(code: str) -> str:
    """The role a format pings: the latest set pings Latest Set, a cube pings Cube, a past set pings
    Flashback. A cube is drafted out of the latest set's client, so it is not a flashback, and the two
    crowds are not the same people."""
    if code == active_set_code():
        return fi.LATEST_SET_ROLE_NAME
    if pod_format.is_custom(code):
        return fi.CUBE_ROLE_NAME
    return fi.FLASHBACK_ROLE_NAME


def _format_role_label(guild: discord.Guild | None, code: str) -> str:
    return role_mention(guild, _format_role_name(code))


def _jump_url(guild: discord.Guild | None, channel_id: str, message_id: str | None = None) -> str:
    scope = guild.id if guild is not None else "@me"
    base = f"https://discord.com/channels/{scope}/{channel_id}"
    return f"{base}/{message_id}" if message_id else base


def _card_url(guild: discord.Guild | None, slot: pod_launch.LauncherSlot) -> str | None:
    """A committed pod's jump URL: its coordination card when tracked, else its thread. A card jump link
    survives thread archiving where a `<#thread>` mention renders as #unknown."""
    if slot.card_channel_id and slot.card_message_id:
        return _jump_url(guild, slot.card_channel_id, slot.card_message_id)
    if slot.thread_id:
        return _jump_url(guild, slot.thread_id, slot.thread_message_id)
    return None


def _committed_card_link(guild: discord.Guild | None, slot: pod_launch.LauncherSlot) -> str | None:
    """A committed pod's full-name link to its coordination card, for the championship slot_key."""
    if not slot.thread_name:
        return None
    url = _card_url(guild, slot)
    return f"[__**{slot.thread_name}**__]({url})" if url else None


def build_play_again_prompt(
    bucket_keys: list[str], guild: discord.Guild | None = None, *, jump_url: str | None = None,
) -> tuple[discord.Embed, "PlayAgainView"]:
    """The pod's sign-off, posted into its own thread: a thank-you over the podium post and one button per pod
    the same slot offers tomorrow. An embed, so the thank-you carries as a heading and the prompt reads as its
    own card in a thread full of match reports.

    Both halves are optional and the sign-off still posts without them. A pod with no open slot ahead of it
    offers no button, and a podium post that never landed leaves the thank-you with nothing to link.

    The buttons name tomorrow's formats, not the one just played: a group that drafted a cube tonight is still
    the group to invite back when tomorrow's slot runs a past set, and picking one of the formats on offer for
    them would decide something they can decide themselves."""
    lines = [PLAY_AGAIN_INTRO.format(love=emojis.get(PLAY_AGAIN_LOVE_EMOJI))]
    if bucket_keys:
        lines.append(PLAY_AGAIN_NEXT.format(
            next=emojis.get(NEXT_EMOJI),
            pod=_slot_pod_label(guild, time_key_of(bucket_keys[0])),
        ))
    embed = discord.Embed(description="\n".join(lines), color=discord.Color.green())
    return embed, PlayAgainView(bucket_keys, jump_url=jump_url)


def _slot_pod_label(guild: discord.Guild | None, bucket_key: str) -> str:
    """The slot named as its ping role, mentioned for the color it carries"""
    role_name = bucket_role_name(bucket_key)
    if role_name:
        return role_mention(guild, role_name)
    bucket = bucket_by_key(bucket_key)
    return f"**{bucket.name}**" if bucket else bucket_key


class PlayAgainView(discord.ui.View):
    """One button per pod the slot offers on the next day, then the jump to the podium post the pod
    just earned. The sign-up buttons lead: the link is where the pod ended, the buttons are what to
    do next."""

    def __init__(self, bucket_keys: list[str], *, jump_url: str | None = None) -> None:
        super().__init__(timeout=None)
        for bucket_key in bucket_keys:
            self.add_item(PlayAgainButton(bucket_key))
        if jump_url:
            self.add_item(build_podium_link_button(jump_url))


PLAY_AGAIN_PREFIX = "pod_play_again"


class PlayAgainButton(
    discord.ui.DynamicItem[discord.ui.Button],
    template=rf"{PLAY_AGAIN_PREFIX}:(?P<bucket>.+)",
):
    """The pod it writes to is resolved at click time, not at post time: the prompt outlives the day it was
    posted on, and the soonest open pod of that slot and format is always the one the launcher is offering.
    Dynamic so the key can name the format, which no startup registration could enumerate."""

    def __init__(self, bucket_key: str) -> None:
        super().__init__(discord.ui.Button(
            label=PLAY_AGAIN_BUTTON.format(pod=_named_pod_label(bucket_key)),
            style=discord.ButtonStyle.success, emoji=_slot_button_emoji(bucket_key),
            custom_id=f"{PLAY_AGAIN_PREFIX}:{bucket_key}",
        ))
        self.bucket_key = bucket_key

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(match["bucket"])

    async def callback(self, interaction: discord.Interaction) -> None:
        await _handle_play_again_click(interaction, self.bucket_key)


async def _handle_play_again_click(interaction: discord.Interaction, bucket_key: str) -> None:
    await interaction.response.defer(ephemeral=True, thinking=True)
    ref = await asyncio.to_thread(
        pod_launch.open_slot_for_bucket_sync, bucket_key, datetime.now(timezone.utc),
    )
    if ref is None:
        await interaction.followup.send(_organizer_notice(MSG_SLOT_CLOSED, interaction.guild), ephemeral=True)
        return
    signal_id, launcher_message_id, slot_time = ref
    joined = await asyncio.to_thread(
        pod_launch.join_slot_signal_sync, signal_id, str(interaction.user.id), interaction.user.display_name,
    )
    await interaction.followup.send(_slot_effect_lead(bucket_key, slot_time), ephemeral=True)
    if not joined:
        return
    await _announce_play_again_signup(interaction, bucket_key)
    if isinstance(interaction.user, discord.Member):
        await grant_pod_roles(interaction.user, bucket_role_name(bucket_key))
    board_date = await asyncio.to_thread(pod_launch.launcher_date_for_message_sync, launcher_message_id)
    if board_date is not None:
        await _rerender_poll(interaction.client, launcher_message_id, board_date)
    await refresh_slot_nudge(interaction.client, signal_id)


async def _announce_play_again_signup(interaction: discord.Interaction, bucket_key: str) -> None:
    """Say a Play Again signup out loud where the prompt sits, so the group that just drafted sees who is
    already in for the next one without opening the launcher. The click itself is confirmed privately, and a
    thread full of match reports is where a rematch gets agreed. Best-effort: a failed send keeps the signup.

    Names the pod by slot and format without a day: the prompt outlives the day it was posted on, and the
    click joins whichever pod of that slot is soonest."""
    channel = interaction.channel
    if not isinstance(channel, discord.abc.Messageable):
        return
    line = PLAY_AGAIN_SIGNED_UP.format(
        player=interaction.user.display_name, pod=_signed_up_pod_label(bucket_key),
    )
    try:
        await channel.send(line)
    except discord.HTTPException:
        log.warning(f"could not announce play-again signup bucket={bucket_key}", exc_info=True)


class PodPollView(discord.ui.View):
    """The day's launcher card: a signup button per joinable pod, plus the board Leave, the Guide and either
    Vote Formats or Notifications in a footer row. Each pod button names its format and only ever adds you; a
    slot that can't be joined renders nothing and links to its own card instead. Add and Leave stay separate so
    a press never depends on hidden state. Pod buttons are DynamicItems so the board survives a restart, and
    bucket glyphs ride the emoji slot since they can't render in label text."""

    def __init__(
        self, slots: list[pod_launch.LauncherSlot], guild: discord.Guild | None = None,
        *, vote_open: bool | None = None,
    ) -> None:
        super().__init__(timeout=None)
        pods = 0
        custom_ids: set[str] = set()
        for slot_key in _ordered_slots(slots):
            key_slots = _key_slots(slots, slot_key)
            for slot in key_slots:
                item = _slot_item(slot, guild, key_slots)
                if item is None or _repeats_custom_id(item, custom_ids):
                    continue
                self.add_item(item)
                pods += 1
        footer_row = min(4, pods // BUTTONS_PER_ROW + 1)
        if any(_leavable(slot) for slot in slots):
            self.add_item(BoardLeaveButton(row=footer_row))
        self.add_item(build_pod_guide_button(row=footer_row))
        show_vote = voting_open() if vote_open is None else vote_open
        if show_vote:
            self.add_item(VoteFormatsButton(row=footer_row))
        else:
            self.add_item(ManageRolesButton(row=footer_row))


BUTTONS_PER_ROW = 5


def _repeats_custom_id(item: "discord.ui.Item", seen: set[str]) -> bool:
    """Whether an earlier button on the board carries this custom_id, a repeat Discord rejects with the whole edit"""
    custom_id = getattr(item, "custom_id", None)
    if custom_id is None:
        return False
    if custom_id in seen:
        return True
    seen.add(custom_id)
    return False


def _leavable(slot: pod_launch.LauncherSlot) -> bool:
    """Whether the board carries a pod this slot's players can still be taken off, which is what decides
    if the Leave button is worth a seat on the row. A pod already drafting keeps its roster, and a
    championship is answered on its own card rather than here."""
    if slot.locked or slot.championship or bucket_by_key(slot.bucket_key) is None:
        return False
    if slot.committed:
        return slot.card_message_id is not None
    return slot.status != STATUS_EXPIRED


def _slot_item(
    slot: pod_launch.LauncherSlot, guild: discord.Guild | None,
    key_slots: list[pod_launch.LauncherSlot],
) -> "discord.ui.Item | None":
    if bucket_by_key(slot.bucket_key) is None:
        return None
    if slot.championship:
        if not slot.thread_id:
            return None
        return discord.ui.Button(
            style=discord.ButtonStyle.link,
            url=_jump_url(guild, slot.thread_id, slot.thread_message_id),
            label=CHAMPIONSHIP_SLOT_LABEL, emoji=CHAMPIONSHIP_CROWN,
        )
    if slot.locked or slot.set_code is None:
        return None
    if slot.committed:
        if not slot.card_message_id or _later_table_holds_the_button(slot, key_slots):
            return None
        return SlotSignUpButton(slot.bucket_key, _slot_label(slot))
    if _slot_closed(slot):
        return None
    return SlotJoinButton(slot.bucket_key, _slot_label(slot))


def _later_table_holds_the_button(
    slot: pod_launch.LauncherSlot, key_slots: list[pod_launch.LauncherSlot],
) -> bool:
    """Whether a later table of this signup carries the sign up button for the whole family.

    A split's tables share one format at one time, so they share the key the button is addressed by, and two
    of them on one board would collide on that key and lose the board the edit. The last table wears it: the
    plan leaves the empty seats there and sends the maybes there, so a press asking for a seat lands where
    one is. The earlier tables carry no button: their block already links to their card, and a seat on a
    table the plan filled is asked for in its thread."""
    if slot.card_message_id is None:
        return False
    for other in key_slots:
        same_pod = (
            other.committed
            and other.card_message_id is not None
            and other.slot_time == slot.slot_time
            and other.bucket_key == slot.bucket_key
        )
        if same_pod and _slot_table_index(other) > _slot_table_index(slot):
            return True
    return False


def _slot_table_index(slot: pod_launch.LauncherSlot) -> int:
    """Which table of its signup this pod is; a pod that never split is the first one."""
    return _table_ordinal(slot.thread_name or "") or 1


def _slot_label(slot: pod_launch.LauncherSlot) -> str:
    """A practice pod reads as the practice it is before it fires, `Early ALC Practice`, the name it fires into"""
    if slot.slot_time is not None and slot.thread_name is not None:
        practice = practice_for_event(slot.thread_name, slot.set_code, slot.slot_time)
        if practice is not None:
            return practice_slot_label(slot.slot_time, practice.run)
    if slot.slot_time is not None and practice_for_pod(slot.set_code, slot.slot_time) is not None:
        return pod_slot_label(slot.slot_time, slot.set_code)
    return _named_pod_label(slot.bucket_key, slot.set_code)


def _named_pod_label(bucket_key: str, set_code: str | None = None) -> str:
    """`Early NEO`, the shortest label that names both the time and the format a press commits to, and the
    same words that pod's roster block heads itself with. `set_code` names the format for a slot whose key
    does not carry one; with neither, the label falls back to the slot's own name."""
    code = format_of(bucket_key) or set_code
    short = _slot_short_name(time_key_of(bucket_key))
    if slot_of(bucket_key) == SLOT_ALC:
        return short
    return f"{short} {code}" if code else short


def _signed_up_pod_label(bucket_key: str) -> str:
    """`Late Peasant`, the same pod a button names but written for prose: a cube reads as its name instead
    of the stored code, which would shout mid-sentence."""
    short = _slot_short_name(time_key_of(bucket_key))
    code = format_of(bucket_key)
    if slot_of(bucket_key) == SLOT_ALC:
        return short
    return f"{short} {pod_format.format_short_name(code)}" if code else short


def _slot_button_emoji(bucket_key: str) -> "discord.Emoji | str | None":
    """The format's glyph for a named pod's button, the slot's own for a key carrying no format."""
    code = format_of(bucket_key)
    if code:
        return fi.format_emoji(code)
    bucket = bucket_by_key(bucket_key)
    return emojis.resolve(bucket.emoji) if bucket else None


INTEREST_BUTTON_ID = "pod_poll_interest"


def interest_button() -> discord.ui.Button:
    """The preference picker as a button, kept for the future flashback-season surface. No live board
    carries it: the launcher names each pod's format on its own button, so a stored preference decides
    nothing about a signup. `InterestPromptView` and the four preference columns stay for that surface."""
    button = discord.ui.Button(
        label=MSG_FORMAT_PREFERENCE_BUTTON, style=discord.ButtonStyle.primary,
        custom_id=INTEREST_BUTTON_ID, emoji=fi.FLEXIBLE_EMOJI, row=4,
    )

    async def callback(interaction: discord.Interaction) -> None:
        await _open_interest_prompt(interaction)

    button.callback = callback
    return button


async def _launcher_signal_date(message: discord.Message) -> date:
    stored = await asyncio.to_thread(pod_launch.launcher_date_for_message_sync, str(message.id))
    return stored or _message_date(message)


def _message_date(message: discord.Message) -> date:
    return message.created_at.astimezone(SCHEDULE_TZ).date()


async def _open_interest_prompt(interaction: discord.Interaction) -> None:
    """Open a per-user ephemeral picker seeded with the player's standing preference. The launcher board
    only changes once they confirm, so a mis-tap costs nothing."""
    await interaction.response.defer(ephemeral=True, thinking=True)
    launcher_message_id = str(interaction.message.id)
    signal_date = await _launcher_signal_date(interaction.message)
    await _send_interest_prompt(interaction, launcher_message_id, signal_date)


async def _send_interest_prompt(
    interaction: discord.Interaction, launcher_message_id: str, signal_date: date,
    event_id: str | None = None,
) -> None:
    """Save only. The picker records a standing preference and nothing else: every launcher pod names the
    format it plays on its own button, so no signup is ever inferred from what a player saved here."""
    user_id = str(interaction.user.id)
    current = await asyncio.to_thread(pod_launch.player_interest_sync, user_id)
    ranking = await asyncio.to_thread(pod_launch.player_flashback_ranking_sync, user_id)
    cubes = await asyncio.to_thread(pod_launch.player_cube_choices_sync, user_id)
    view = InterestPromptView(launcher_message_id, signal_date, current, ranking, cubes, event_id)
    await interaction.followup.send(view=view, ephemeral=True)


async def open_interest_prompt_from_card(interaction: discord.Interaction) -> None:
    """The picker opened from a grant card's Format Preference button, resolving the newest launcher so
    Confirm buttons target its slots. With no launcher on record the picker still saves the standing
    preference; its Confirm buttons refuse through the normal inactive-poll path."""
    await interaction.response.defer(ephemeral=True, thinking=True)
    launcher = await asyncio.to_thread(pod_launch.latest_launcher_sync)
    if launcher is not None:
        launcher_message_id, signal_date = launcher
    else:
        launcher_message_id, signal_date = "", datetime.now(SCHEDULE_TZ).date()
    await _send_interest_prompt(interaction, launcher_message_id, signal_date)


def build_reminder_view(
    event_id: str, confirming: bool = False, closed: bool = False, shuffles: bool = False,
    flex_codes: tuple[str, ...] | None = None, is_split: bool = False,
) -> discord.ui.View:
    """The roster reminder's controls, carrying the event id so they resolve the pod after a restart.

    A confirming pod turns the seat button into Confirm, so the people already on the roster have a press
    that records something, and carries the organizer tick list for as long as the card stands. Opening
    the tables ends a hold, so that one appears only once there is a hold to end.

    `closed` greys the seat pair, for a card whose pod has started. `flex_codes` adds a FLEX pod's vote row
    while it gathers."""
    view = discord.ui.View(timeout=None)
    seat_state = REMINDER_CONFIRM_STATE if confirming else RSVP_YES
    view.add_item(ReminderRsvpButton(seat_state, event_id, disabled=closed))
    view.add_item(ReminderRsvpButton(RSVP_NO, event_id, disabled=closed))
    if not is_split:
        for item in build_hold_items(
            event_id, confirming=confirming, held=pod_launch.has_held(event_id),
            holding=pod_launch.is_holding(event_id) and not closed, shuffles=shuffles,
        ):
            view.add_item(item)
    if flex_codes is not None and not closed:
        for item in flex_vote_items(event_id, flex_codes):
            view.add_item(item)
    return view


register_format_preference_opener(open_interest_prompt_from_card)
register_reminder_view_builder(build_reminder_view)


def _slot_short_name(bucket_key: str) -> str:
    bucket = bucket_by_key(bucket_key)
    return bucket.short_name if bucket else bucket_key


class InterestPromptView(discord.ui.LayoutView):
    """Ephemeral preference picker opened from the welcome card's Format Preference button. A Components V2
    layout: prompt, the interest select, and Save. A Flashback pick inserts the ranking line above a Rank Sets
    button; a Cube pick inserts the chosen-cubes line above a Choose Cubes button that reveals the server cube
    list. Short-lived and per-user, so it carries no persistent custom_ids."""

    def __init__(
        self, launcher_message_id: str, signal_date: date, current: list[str], ranking: list[str],
        cubes: list[str], event_id: str | None = None,
    ) -> None:
        super().__init__(timeout=300)
        self.launcher_message_id = launcher_message_id
        self.signal_date = signal_date
        self.values = fi.normalize(current)
        self.ranking = list(ranking)
        self.cubes = list(cubes)
        self.event_id = event_id
        self._rebuild()

    def _rebuild(self) -> None:
        self.clear_items()
        container = discord.ui.Container(accent_colour=discord.Color.green())
        container.add_item(discord.ui.TextDisplay(MSG_INTEREST_PROMPT))
        self.select = _interest_menu(self.values)
        self.select.callback = self._on_select
        select_row = discord.ui.ActionRow()
        select_row.add_item(self.select)
        container.add_item(select_row)
        if fi.FLASHBACK in self.values:
            if self.ranking:
                ranking_text = MSG_YOUR_SETS_LINE.format(ranking=fi.ranking_display(self.ranking))
            else:
                ranking_text = MSG_RANK_EMPTY
            container.add_item(discord.ui.TextDisplay(ranking_text))
            rank = discord.ui.Button(label=RANK_BUTTON_LABEL, style=discord.ButtonStyle.primary,
                                     emoji=RANK_BUTTON_EMOJI)
            rank.callback = self._on_rank
            rank_row = discord.ui.ActionRow()
            rank_row.add_item(rank)
            container.add_item(rank_row)
            container.add_item(discord.ui.Separator())
        if fi.CUBE in self.values:
            self._add_cube_section(container)
        button_row = discord.ui.ActionRow()
        save = discord.ui.Button(label=SAVE_BUTTON_LABEL, style=discord.ButtonStyle.success,
                                 emoji=SAVE_BUTTON_EMOJI)
        save.callback = self._on_save
        button_row.add_item(save)
        container.add_item(button_row)
        self.add_item(container)

    async def _on_select(self, interaction: discord.Interaction) -> None:
        self.values = fi.normalize(self.select.values)
        self._rebuild()
        await interaction.response.edit_message(view=self)

    async def _on_rank(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_modal(_RankModal(self))

    def _add_cube_section(self, container: discord.ui.Container) -> None:
        self.cube_select = _cube_menu(self.cubes)
        self.cube_select.callback = self._on_cube_select
        cube_row = discord.ui.ActionRow()
        cube_row.add_item(self.cube_select)
        container.add_item(cube_row)
        if self.cubes:
            container.add_item(discord.ui.TextDisplay(
                MSG_YOUR_CUBES_LINE.format(cubes=_cube_display(self.cubes))))
        container.add_item(discord.ui.Separator())

    async def _on_cube_select(self, interaction: discord.Interaction) -> None:
        picked = set(self.cube_select.values)
        self.cubes = [fmt.code for fmt in pod_format.custom_formats() if fmt.code in picked]
        self._rebuild()
        await interaction.response.edit_message(view=self)

    async def _persist(self, user: "discord.User | discord.Member") -> None:
        await asyncio.to_thread(
            pod_launch.set_launcher_interest_sync,
            self.launcher_message_id, str(user.id), getattr(user, "name", user.display_name),
            user.display_name, None, self.values, self.signal_date,
        )
        await asyncio.to_thread(pod_launch.set_flashback_ranking_sync, str(user.id), self.ranking)
        await asyncio.to_thread(pod_launch.set_cube_choices_sync, str(user.id), self.cubes)

    async def _finish(self, interaction: discord.Interaction, text: str) -> None:
        done = discord.ui.LayoutView(timeout=None)
        done.add_item(discord.ui.Container(
            discord.ui.TextDisplay(text), accent_colour=discord.Color.green(),
        ))
        await interaction.edit_original_response(view=done)
        self.stop()

    async def _dismiss(self, interaction: discord.Interaction) -> None:
        """Drop the picker without a closing message — for a Confirm whose grant card already carries
        the join confirmation and the saved preference, so the click ends with one message, not two."""
        try:
            await interaction.delete_original_response()
        except discord.HTTPException:
            log.warning("could not delete the preference picker", exc_info=True)
        self.stop()

    async def _on_save(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer()
        await self._persist(interaction.user)
        if self.event_id is not None:
            await self._finish(interaction, self._saved_text())
            await self._resync_committed_pod(interaction.client)
            return
        await _rerender_poll(
            interaction.client, self.launcher_message_id, self.signal_date, interaction.channel)
        await self._finish(interaction, self._saved_text())

    def _saved_text(self) -> str:
        saved = MSG_INTEREST_SAVED.format(choice=fi.preference_display(self.values))
        if fi.FLASHBACK in self.values and self.ranking:
            saved = f"{saved}\n{MSG_YOUR_SETS_LINE.format(ranking=fi.ranking_display(self.ranking))}"
        if fi.CUBE in self.values and self.cubes:
            saved = f"{saved}\n{MSG_YOUR_CUBES_LINE.format(cubes=_cube_display(self.cubes))}"
        return saved

    async def _resync_committed_pod(self, bot: commands.Bot) -> None:
        """Run after the Saved ack so the click never waits on the edits: re-render the launcher board and
        this pod's card and reminder off the fresh roster. Called only from the reminder's Save."""
        await asyncio.gather(
            _rerender_poll(bot, self.launcher_message_id, self.signal_date),
            refresh_event_rsvp_surfaces(bot, self.event_id),
        )


class _RankModal(discord.ui.Modal, title=RANK_MODAL_TITLE):
    codes = discord.ui.TextInput(
        label=RANK_MODAL_FIELD, placeholder=RANK_MODAL_PLACEHOLDER, required=False, max_length=100,
    )

    def __init__(self, view: "InterestPromptView") -> None:
        super().__init__()
        self.prompt = view
        self.codes.default = " ".join(view.ranking)
        self.remove_item(self.codes)
        self.add_item(discord.ui.TextDisplay(RANK_MODAL_EXPLAINER))
        self.add_item(self.codes)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        codes = pod_format_poll.normalize_write_ins(str(self.codes.value))
        self.prompt.ranking = codes[: fi.FLASHBACK_RANKING_MAX]
        self.prompt._rebuild()
        await interaction.response.edit_message(view=self.prompt)




def _interest_menu(selected: list[str]) -> discord.ui.Select:
    """A multi-select over the three interests, each an independent choice defaulted to the player's saved
    values. Picking several means "up for any of these"; picking latest and flashback both is the flexible
    crowd that fills either table."""
    chosen = set(fi.normalize(selected))
    options = [
        discord.SelectOption(
            label=fi.INTEREST_LABEL[fi.LATEST], value=fi.LATEST, emoji=fi.latest_emoji(),
            description=set_name_for(active_set_code()), default=fi.LATEST in chosen),
        discord.SelectOption(
            label=fi.INTEREST_LABEL[fi.FLASHBACK], value=fi.FLASHBACK, emoji=fi.flashback_emoji(),
            description=INTEREST_DESC_FLASHBACK, default=fi.FLASHBACK in chosen),
        discord.SelectOption(
            label=fi.INTEREST_LABEL[fi.CUBE], value=fi.CUBE, emoji=fi.interest_emoji(fi.CUBE),
            description=INTEREST_DESC_CUBE, default=fi.CUBE in chosen),
    ]
    return discord.ui.Select(
        placeholder=INTEREST_PLACEHOLDER, min_values=0, max_values=len(options), options=options,
    )


def _cube_menu(selected: list[str]) -> discord.ui.Select:
    """A multi-select over the server's registered cubes, defaulted to the player's saved choices."""
    chosen = set(selected)
    options = [
        discord.SelectOption(label=fmt.pick_label, value=fmt.code, emoji=fi.cube_emoji(), default=fmt.code in chosen)
        for fmt in pod_format.custom_formats()
    ]
    return discord.ui.Select(
        placeholder=CUBE_SELECT_PLACEHOLDER, min_values=0, max_values=len(options), options=options,
    )


def _cube_display(codes: list[str]) -> str:
    """The chosen cubes as bold underlined links to their CubeCobra pages, the cube glyph ahead of each,
    in registry order and spaced apart."""
    picked = set(codes)
    links = [
        f"{fi.cube_emoji()} [__**{fmt.link_text}**__]({fmt.url})"
        for fmt in pod_format.custom_formats() if fmt.code in picked
    ]
    return (NBSP * 3).join(links)


SLOT_TOGGLE_PREFIX = "pod_poll"
SLOT_RSVP_PREFIX = "pod_slot_rsvp"
BOARD_LEAVE_ID = "pod_poll_leave"


class SlotJoinButton(
    discord.ui.DynamicItem[discord.ui.Button],
    template=rf"{SLOT_TOGGLE_PREFIX}:(?P<bucket>.+)",
):
    """Sign up for one named pod. The key carries the slot and the format, so there is no fixed set of keys
    a startup registration could enumerate and the button survives a restart on its own. The custom_id
    prefix is the one this button carried when it was a toggle, so boards posted before it split into
    Sign Up and Leave keep dispatching."""

    def __init__(self, bucket_key: str, label: str | None = None) -> None:
        super().__init__(discord.ui.Button(
            label=label or _named_pod_label(bucket_key), style=discord.ButtonStyle.success,
            custom_id=f"{SLOT_TOGGLE_PREFIX}:{bucket_key}", emoji=_slot_button_emoji(bucket_key),
        ))
        self.bucket_key = bucket_key

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(match["bucket"])

    async def callback(self, interaction: discord.Interaction) -> None:
        await _handle_poll_click(interaction, self.bucket_key)


class SlotSignUpButton(
    discord.ui.DynamicItem[discord.ui.Button],
    template=rf"{SLOT_RSVP_PREFIX}:(?P<bucket>.+)",
):
    """The same sign up for a pod that already fired: it writes Yes on that pod's scheduled card. The key
    names the format, so a slot carrying two pods gets one button each instead of one ambiguous one."""

    def __init__(self, bucket_key: str, label: str | None = None) -> None:
        super().__init__(discord.ui.Button(
            label=label or _named_pod_label(bucket_key), style=discord.ButtonStyle.success,
            custom_id=f"{SLOT_RSVP_PREFIX}:{bucket_key}", emoji=_slot_button_emoji(bucket_key),
        ))
        self.bucket_key = bucket_key

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls(match["bucket"])

    async def callback(self, interaction: discord.Interaction) -> None:
        await _handle_slot_signup_click(interaction, self.bucket_key)


class BoardLeaveButton(discord.ui.DynamicItem[discord.ui.Button], template=BOARD_LEAVE_ID):
    """One Leave for the whole board: it takes the presser off every pod the board is still gathering or
    holding a card for. Leaving is the rare press and it names no pod, so it costs one seat on the row
    instead of doubling it, and a player on two formats of one slot is not left half signed up."""

    def __init__(self, row: int | None = None) -> None:
        super().__init__(discord.ui.Button(
            label=BOARD_LEAVE_LABEL, style=discord.ButtonStyle.secondary, emoji=BOARD_LEAVE_EMOJI,
            custom_id=BOARD_LEAVE_ID, row=row,
        ))

    @classmethod
    async def from_custom_id(cls, interaction, item, match):
        return cls()

    async def callback(self, interaction: discord.Interaction) -> None:
        await _handle_board_leave_click(interaction)


async def _fetch_launcher_message(
    channel: "discord.abc.Messageable | None", message_id: str,
) -> "discord.Message | None":
    if channel is None:
        return None
    try:
        return await channel.fetch_message(int(message_id))
    except (discord.HTTPException, AttributeError):
        return None


async def _handle_poll_click(interaction: discord.Interaction, bucket_key: str) -> None:
    """Sign the presser up for one gathering pod, and answer them before anything else runs.

    The answer is the point. The write is one statement and the confirmation goes out on it; the board
    re-render, the role grant, the welcome and the fire all settle after. Waiting on that whole chain first
    left the button looking dead for seconds, and the press people gave it a second time used to take their
    signup straight back off — which is why adding and leaving are now two buttons and this one only adds."""
    await interaction.response.defer(ephemeral=True, thinking=True)
    launcher_message = interaction.message
    result = await asyncio.to_thread(
        pod_launch.set_membership_sync,
        str(launcher_message.id), bucket_key, str(interaction.user.id), interaction.user.display_name, "join",
    )
    if result is None:
        await interaction.followup.send(_organizer_notice(MSG_POLL_INACTIVE, interaction.guild), ephemeral=True)
        return
    if result.closed:
        await interaction.followup.send(_organizer_notice(MSG_SLOT_CLOSED, interaction.guild), ephemeral=True)
        return
    await _confirm_slot_join(interaction, bucket_key, result)
    run_detached(
        _settle_slot_join(
            interaction, launcher_message=launcher_message, bucket_key=bucket_key, result=result,
        ),
        f"slot join {bucket_key}",
    )


async def _confirm_slot_join(
    interaction: discord.Interaction, bucket_key: str, result: pod_launch.ToggleResult,
) -> None:
    """The private answer to a sign up, sent on the write and nothing else. A press by someone already on
    the pod says so plainly: the button only adds, so a second press is a question about state, not a
    change to it."""
    slot_time = result.state.slot_time
    if not result.joined:
        await interaction.followup.send(
            embed=pod_already_on_embed(_gathering_pod_name(bucket_key, slot_time)), ephemeral=True,
        )
        return
    on_formats, card_state = await asyncio.gather(
        asyncio.to_thread(
            pod_launch.joined_formats_at_slot_sync,
            str(interaction.message.id), slot_time, str(interaction.user.id),
        ),
        pod_card_state(str(interaction.user.id)),
    )
    await send_join_confirmation_card(
        interaction, lead=_slot_effect_lead(bucket_key, slot_time), accent=discord.Color.green(),
        state=card_state, note=_several_pods_note(bucket_key, on_formats),
    )


async def _settle_slot_join(
    interaction: discord.Interaction, *, launcher_message: discord.Message, bucket_key: str,
    result: pod_launch.ToggleResult,
) -> None:
    """Everything a sign up sets off once the presser has their answer: the fire claim, the board re-render,
    the role grant and whichever notice it earns, and the standing nudge. The fire claim leads because it is
    the one step two presses can race, and it is settled atomically in the database.

    The board's day is resolved here and not on the click: only this re-render needs it, and reading it up
    front put a connection checkout between the press and its confirmation."""
    message_id = str(launcher_message.id)
    now = datetime.now(timezone.utc)
    fired = (
        result.joined
        and should_fire(result.state.count, settings.pod_signal_fire_threshold)
        and result.state.slot_time is not None
        and slot_can_fire(result.state.slot_time, now)
        and await asyncio.to_thread(
            pod_launch.claim_fire_with_players_sync, result.state.signal_id, settings.pod_signal_fire_threshold,
        )
    )
    guild = getattr(launcher_message.channel, "guild", None) or interaction.guild
    _signal_date, slots = await asyncio.to_thread(
        pod_launch.launcher_snapshot_for_message_sync, message_id, _message_date(launcher_message),
    )
    try:
        await launcher_message.edit(embed=build_poll_embed(slots, guild), view=PodPollView(slots, guild))
    except discord.HTTPException:
        log.warning(f"could not re-render launcher message {message_id}", exc_info=True)
    if result.joined and isinstance(interaction.user, discord.Member):
        await _announce_slot_grant(interaction, bucket_key)
    if fired:
        await _launch_slot(interaction.client, result.state, message_id)
    elif result.joined:
        await refresh_slot_nudge(interaction.client, result.state.signal_id)


async def _announce_slot_grant(interaction: discord.Interaction, bucket_key: str) -> None:
    """Take the roles a signup earns and post the one notice left: the public welcome for a first-ever
    drafter. Picking up a slot role is silent — it says nothing a player acts on, and the confirmation they
    already have carries the Notifications button for changing it."""
    first_pod = await grant_pod_roles(interaction.user, bucket_role_name(bucket_key))
    await announce_pod_grant(interaction, first_pod=first_pod)


async def _handle_slot_signup_click(interaction: discord.Interaction, bucket_key: str) -> None:
    """A fired pod's button signs the presser up on its scheduled card. The card is read off the board's own
    snapshot by the key the button carries, so a slot holding two pods writes to the one that was pressed.
    The write and every follow-on run through the card's shared apply_card_rsvp, so the card, the launcher,
    and the native event re-render in step and the answer names the pod off its own event, reading the same
    as a press on a pod that has not fired."""
    await interaction.response.defer(ephemeral=True, thinking=True)
    launcher_message = interaction.message
    signal_date, slots = await asyncio.to_thread(
        pod_launch.launcher_snapshot_for_message_sync,
        str(launcher_message.id), _message_date(launcher_message),
    )
    slot = _slot_by_key(slots, bucket_key)
    if slot is None or slot.card_message_id is None:
        await interaction.followup.send(_organizer_notice(MSG_SLOT_CLOSED, interaction.guild), ephemeral=True)
        return
    await apply_card_rsvp(interaction, slot.card_message_id, RSVP_YES, refresh_launcher=False)
    run_detached(
        _rerender_board(interaction.client, str(launcher_message.id), signal_date),
        f"board re-render after {bucket_key} signup",
    )


async def _handle_board_leave_click(interaction: discord.Interaction) -> None:
    """Take the presser off the one pod the board holds them on: the gathering row in the same write that
    finds it, or No on the card of a pod that already fired. A presser on several pods is asked which one
    instead. A press with nothing to undo says so, instead of reading as a click that failed."""
    await interaction.response.defer(ephemeral=True, thinking=True)
    launcher_message = interaction.message
    signal_date = await _launcher_signal_date(launcher_message)
    message_id = str(launcher_message.id)
    user_id = str(interaction.user.id)
    slots = await asyncio.to_thread(pod_launch.launcher_snapshot_sync, message_id, signal_date)
    cards = await asyncio.to_thread(_cards_holding_user, slots, user_id)
    gathering_allowed = 1 - len(cards)
    leave = await asyncio.to_thread(pod_launch.leave_board_slots_sync, message_id, user_id, gathering_allowed)
    if not leave.removed:
        picker = BoardLeavePicker(launcher_message, signal_date, leave.slots, cards)
        picker_embed = headline_embed(MSG_LEAVE_WHICH_POD, discord.Color.greyple())
        await interaction.followup.send(embed=picker_embed, view=picker, ephemeral=True)
        return
    await interaction.followup.send(embed=_left_pods_embed(_left_pod_names(leave.slots, cards)), ephemeral=True)
    run_detached(
        _settle_board_leave(interaction, launcher_message, signal_date, leave.slots, cards), "board leave",
    )


class BoardLeavePicker(discord.ui.View):
    """One button per pod the presser is on, plus Leave all. A press answers with what it removed, then
    writes and repaints the same way a single-pod Leave does."""

    def __init__(
        self, launcher_message: discord.Message, signal_date: date,
        gathering: list[pod_launch.LeftSlot], cards: list[pod_launch.LauncherSlot],
    ) -> None:
        super().__init__(timeout=600)
        self.launcher_message = launcher_message
        self.signal_date = signal_date
        for slot in gathering:
            self._add_choice(_gathering_pod_name(slot.bucket_key, slot.slot_time), [slot], [])
        for slot in cards:
            self._add_choice(_gathering_pod_name(slot.bucket_key, slot.slot_time), [], [slot])
        self._add_choice(BOARD_LEAVE_ALL_LABEL, gathering, cards)

    def _add_choice(
        self, label: str, gathering: list[pod_launch.LeftSlot], cards: list[pod_launch.LauncherSlot],
    ) -> None:
        button = discord.ui.Button(label=label, style=discord.ButtonStyle.secondary, emoji=BOARD_LEAVE_EMOJI)

        async def callback(interaction: discord.Interaction) -> None:
            await self._leave(interaction, gathering, cards)

        button.callback = callback
        self.add_item(button)

    async def _leave(
        self, interaction: discord.Interaction,
        gathering: list[pod_launch.LeftSlot], cards: list[pod_launch.LauncherSlot],
    ) -> None:
        self.stop()
        embed = _left_pods_embed(_left_pod_names(gathering, cards))
        await interaction.response.edit_message(embed=embed, view=None)
        run_detached(
            _leave_picked_pods(interaction, self.launcher_message, self.signal_date, gathering, cards),
            "board leave pick",
        )


async def _leave_picked_pods(
    interaction: discord.Interaction, launcher_message: discord.Message, signal_date: date,
    gathering: list[pod_launch.LeftSlot], cards: list[pod_launch.LauncherSlot],
) -> None:
    signal_ids = [slot.signal_id for slot in gathering]
    await asyncio.to_thread(pod_launch.leave_slots_sync, signal_ids, str(interaction.user.id))
    await _settle_board_leave(interaction, launcher_message, signal_date, gathering, cards)


async def _settle_board_leave(
    interaction: discord.Interaction, launcher_message: discord.Message, signal_date: date,
    left: list[pod_launch.LeftSlot], cards: list[pod_launch.LauncherSlot],
) -> None:
    """The Discord side of a Leave: No on each fired pod's card and every surface it feeds, then the board,
    then the standing nudge of each pod the presser left gathering."""
    for slot in cards:
        await set_card_rsvp(interaction.client, interaction.user, slot.card_message_id, RSVP_NO)
    await _rerender_board(interaction.client, str(launcher_message.id), signal_date)
    for slot in left:
        await refresh_slot_nudge(interaction.client, slot.signal_id)


def _cards_holding_user(
    slots: list[pod_launch.LauncherSlot], discord_user_id: str,
) -> list[pod_launch.LauncherSlot]:
    """The board's fired pods this player still holds a seat on. One thread reads them all, so a Leave costs
    one hop however many pods the board carries.

    A championship is not one of them: the board only points at it, and answering it happens on its own card,
    so a Leave pressed to get off tonight's pod must not withdraw a championship seat with it."""
    held = []
    for slot in slots:
        if not slot.committed or slot.locked or slot.championship or slot.card_message_id is None:
            continue
        rsvp = pod_launch.card_rsvp_for_user_sync(slot.card_message_id, discord_user_id)
        if rsvp in (RSVP_YES, RSVP_MAYBE):
            held.append(slot)
    return held


def _left_pod_names(
    gathering: list[pod_launch.LeftSlot], cards: list[pod_launch.LauncherSlot],
) -> list[str]:
    names = [_gathering_pod_name(slot.bucket_key, slot.slot_time) for slot in gathering]
    names += [_gathering_pod_name(slot.bucket_key, slot.slot_time) for slot in cards]
    return names


def _left_pods_embed(names: list[str]) -> discord.Embed:
    """The answer to a Leave: the one pod it removed, the several it removed, or that there was none."""
    if not names:
        return headline_embed(MSG_ON_NO_POD, discord.Color.greyple())
    if len(names) == 1:
        return pod_removed_embed(names[0])
    return headline_embed(MSG_REMOVED_FROM_PODS, discord.Color.red(), "\n".join(names))


def _slot_by_key(
    slots: list[pod_launch.LauncherSlot], bucket_key: str,
) -> pod_launch.LauncherSlot | None:
    """The pod a press acts on, matched on the key the button carries. A rolled column stacks two days of one
    format on one board, so the soonest still-joinable one wins and a played pod stands in when none is. A
    signup that split stacks its tables on that one key too, and there the last table wins: it holds the seats
    the plan left open, and it is the block the board renders the button under."""
    matches = [slot for slot in slots if slot.bucket_key == bucket_key]
    joinable = [slot for slot in matches if not slot.locked]
    if not joinable:
        return matches[-1] if matches else None
    pressed = joinable[0]
    for slot in joinable:
        if slot.slot_time == pressed.slot_time and _slot_table_index(slot) > _slot_table_index(pressed):
            pressed = slot
    return pressed


def _slot_effect_lead(bucket_key: str, slot_time: datetime | None) -> str:
    """The join confirmation as card text: folded into the grant card when a fresh role grant rides
    the same click, else the lead of the plain confirmation card."""
    lead = f"### {MSG_POD_ADDED.format(name=_gathering_pod_name(bucket_key, slot_time))}"
    if slot_time is not None:
        lead = f"{lead}\n{draft_start_lines(slot_time)}"
    return lead


def _several_pods_note(bucket_key: str, on_formats: list[str]) -> str | None:
    """A clicker now on more than one pod of that slot is told which ones and what happens next. Nothing else on
    the surface explains what signing up twice does, and the click that just did it is when it matters."""
    if len(on_formats) < 2:
        return None
    return _several_pods_line(bucket_key, on_formats)


def _organizer_notice(template: str, guild: discord.Guild | None) -> str:
    return template.format(organizer=organizer_mention(guild))


def _several_pods_line(bucket_key: str, on_formats: list[str]) -> str:
    """`You are on both Early Pods: **MSH** & **Peasant Cube**`, over the line that says where they end up.
    The pod that fires first keeps only the shared players it needs and hands the rest to the other format,
    so the placement is where a table is short and not where the click landed."""
    names = [f"**{pod_format.format_display(code)}**" for code in on_formats]
    listed = f"{', '.join(names[:-1])} & {names[-1]}"
    slot = _slot_short_name(time_key_of(bucket_key))
    if len(names) == 2:
        pods = MSG_ON_BOTH_PODS.format(slot=slot, formats=listed)
    else:
        pods = MSG_ON_SEVERAL_PODS.format(count=len(names), slot=slot, formats=listed)
    return f"{pods}\n{MSG_POD_THAT_NEEDS_YOU}"


def _gathering_pod_name(bucket_key: str, slot_time: datetime | None) -> str:
    """The name a pod that has not fired yet will carry once it does, `PEASANT Jul 26 Early Pod`, so a signup
    on it is acknowledged by the same name its card, its thread and every later answer use. Falls back to the
    button's own label for a key with no format or a slot with no time to name."""
    code = format_of(bucket_key)
    if code is None or slot_time is None:
        return _named_pod_label(bucket_key)
    return pod_display_name(code, slot_time)


def _fire_announcement(
    guild: discord.Guild | None, slot_time: datetime, set_code: str,
) -> str | None:
    """The role ping on a fired slot's card when it fires close to draft time, else None"""
    window = timedelta(hours=max(settings.pod_underfill_check_hours_tuple))
    if slot_time - datetime.now(timezone.utc) > window:
        return None
    roles = _fire_ping_roles(guild, slot_time, set_code)
    if not roles:
        return None
    mention = " ".join(role.mention for role in roles)
    return SLOT_FIRE_PING.format(unix=int(slot_time.timestamp()), mention=mention)


def _fire_ping_roles(guild: discord.Guild | None, slot_time: datetime, set_code: str) -> list[discord.Role]:
    practice_name = practice_role_name(set_code, slot_time)
    if practice_name is not None:
        practice_role = find_role(guild, practice_name)
        return [practice_role] if practice_role is not None else []
    slot_role = find_role(guild, slot_role_name_for_event_time(slot_time) or "")
    if slot_role is None:
        return []
    format_role = find_role(guild, _format_role_name(set_code))
    return [slot_role, format_role] if format_role is not None else [slot_role]


async def _launch_slot(bot: commands.Bot, state, message_id: str, announce: bool = True) -> None:
    """A fired pod graduates into a scheduled RSVP card on its own format: the signups carry over as Yes, and
    the card gathers any late signups right up to the lobby open. The slot then reflects the card as a
    jump-link on the next render and its own nudge is cleared — the card's underfill checks recruit from here.
    Falls back to reopening the pod if the card can't be posted.

    Everyone who signed up for this pod is in it, including the players who also signed the format beside it.
    A pod opening does not take those players off the other roster and does not settle where they draft: they
    land in both threads and pick one, which is theirs to decide and not the bot's."""
    set_code = state.set_code or active_set_code()
    slot_time = state.slot_time
    name = await asyncio.to_thread(pod_launch.ondemand_event_name_sync, set_code, slot_time)
    signups = await asyncio.to_thread(pod_launch.poll_yes_members_sync, state.signal_id)
    channel = _poll_channel(bot)
    event_id = None
    if isinstance(channel, discord.TextChannel):
        announcement = _fire_announcement(channel.guild, slot_time, set_code) if announce else None
        event_id = await post_scheduled_card(
            bot, channel, set_code=set_code, event_time=slot_time, name=name, preseed_yes=signups,
            ping_role=False, content_override=announcement,
        )
    if event_id is None:
        await asyncio.to_thread(pod_launch.release_fire_sync, state.signal_id)
        log.warning(f"slot fire for {state.signal_id} failed to launch; reverted to open")
    else:
        await hand_slot_nudge_to_card(bot, state.signal_id, event_id)
    await _rerender_board(bot, message_id, slot_time.astimezone(SCHEDULE_TZ).date())


async def refresh_launcher_for_date(bot: commands.Bot, signal_date: date) -> None:
    """Re-render the launcher board carrying this day's slots, so a committed slot tracks late Yes/No churn
    on its scheduled card. The board is resolved by the days it covers, not the day it was posted: a rolled
    column puts tomorrow's slot on today's board, and today's slots sit on yesterday's board until the
    morning post.

    Staleness is measured against the live board, never against the calendar day. A board posted yesterday
    stays the live surface past midnight until the morning post replaces it, so closing on the date alone
    retires the board players are signing up on and leaves the hours until 11:00 with no launcher at all.
    Only a board older than the live one renders closed, which still keeps late churn from reopening a
    retired one."""
    board = await asyncio.to_thread(pod_launch.live_launcher_board_sync)
    if board is None:
        return
    _guild_id, _channel_id, message_id, board_date = board
    if signal_date < board_date:
        await close_launcher_for_date(bot, signal_date)
        return
    await _rerender_poll(bot, message_id, board_date)


async def retarget_launcher_day(bot: commands.Bot, signal_date: date) -> bool:
    """Re-sync a day already on the live launcher to the schedule after an organizer override: drop the
    still-gathering pods for a format the day no longer offers, open one for each format it now does, arm their
    beats and repaint the board. A pod that already fired keeps its draft. Returns False when the day is not the
    live board's, leaving the overlay change for the next post."""
    board = await asyncio.to_thread(pod_launch.live_launcher_board_sync)
    if board is None:
        return False
    guild_id, channel_id, message_id, board_date = board
    if signal_date < board_date:
        return False
    await asyncio.to_thread(pod_launch.retarget_poll_signals_sync, signal_date)
    await bind_board_slots(bot, guild_id, channel_id, message_id, signal_date)
    await _rerender_poll(bot, message_id, board_date)
    return True


async def bind_board_slots(
    bot: commands.Bot, guild_id: str, channel_id: str, message_id: str, signal_date: date,
) -> None:
    """Bind a signal to the board for every slot the day offers and arm its beats, closing a slot already past"""
    bound = await asyncio.to_thread(
        pod_launch.create_poll_signals_sync,
        guild_id=guild_id, channel_id=channel_id, message_id=message_id, signal_date=signal_date,
    )
    now = datetime.now(timezone.utc)
    for signal_id, slot_time in bound:
        if slot_time <= now:
            await pod_launch.fire_slot_expiry(signal_id)
            continue
        pod_launch.arm_slot_expiry(bot, signal_id, slot_time)
        schedule_slot_underfill_checks(bot, signal_id, slot_time, now)


async def roll_slot_after_draft_start(bot: commands.Bot, event_id: str) -> None:
    """Move the launcher column a pod now drafting sat in to the next day. The board stops offering a pod the
    moment its first pack is passed, so a column whose only pod just started would otherwise hold an empty
    slot for the hours between the draft and the pod being finalized. The roll is idempotent, so the
    completion roll still runs and re-uses the rows opened here."""
    await _roll_slot_for_event(bot, event_id)


async def roll_slot_after_pod(bot: commands.Bot, event_id: str) -> None:
    """Move the launcher column a played pod sat in to the next day, then arm that pod's sign-off. Fired once
    the pod is finalized, so a column can gather tomorrow while the other still plays today. An off-grid pod
    rolls no column, and is still signed off and invited back.

    Play Again then offers whatever the nearest slot carries tomorrow, one button per format, so a group that
    drafted a cube tonight is invited back to the past set running at their time tomorrow."""
    _arm_play_again(bot, event_id)
    ref = await _roll_slot_for_event(bot, event_id)
    if ref is None:
        return
    slot_key, played_day = ref
    if slot_key == SLOT_LATE:
        await repost_board_after_the_late_pods(bot, played_day)
    else:
        await resurface_board_after_the_early_pods(bot, played_day)


async def _roll_slot_for_event(bot: commands.Bot, event_id: str) -> tuple[str, date] | None:
    """Roll the column one pod sits in, returning its (slot_key, day) or None for a pod on no launcher slot"""
    ref = await asyncio.to_thread(pod_launch.event_slot_ref_sync, event_id)
    if ref is None:
        return None
    slot_key, slot_day = ref
    await _roll_slot(bot, slot_key, slot_day)
    return ref


async def repost_board_after_the_late_pods(bot: commands.Bot, played_day: date) -> bool:
    """Post the next day's board once the day's late pods are finished, silently, below everything they
    left in the channel.

    Someone opening pod coordination should find a current board near the bottom. The board is posted in the
    morning and edited in place from then on, so by evening it sits above a whole day of pod cards, threads and
    reminders, and the freshest thing in the channel is a pod that already played. Reposting is not a second
    surface: it is the morning post run early, and the morning post then replaces it and carries the ping.

    Strictly the late slot_key, and strictly on the transition: an early pod still playing does not hold it, and
    a day whose late slot never fires simply leaves the morning post to do its normal job. The board for
    the next day existing is itself the claim, so two pods finalizing seconds apart, or a startup sweep
    re-rolling a slot_key it already rolled, cannot post it twice."""
    async with _repost_lock:
        board = await asyncio.to_thread(pod_launch.live_launcher_board_sync)
        if board is None:
            return False
        _guild_id, _channel_id, message_id, board_day = board
        slots = await asyncio.to_thread(pod_launch.launcher_snapshot_sync, message_id, board_day)
        if not slot_settled_for_day(slots, SLOT_LATE, played_day):
            return False
        next_day = board_day + timedelta(days=1)
        if await asyncio.to_thread(pod_launch.poll_exists_for_date_sync, next_day):
            return False
        channel = _poll_channel(bot)
        if channel is None:
            return False
        message = await post_launcher(bot, channel, next_day, ping=False, graduate=False)
        if message is None:
            return False
        log.info(f"reposted the launcher for {next_day} as message {message.id}, the late pods are done")
        await close_launcher_for_date(bot, board_day)
        return True


async def resurface_board_after_the_early_pods(
    bot: commands.Bot, played_day: date, *, force: bool = False,
) -> bool:
    """Post the day's own board again once the early pods are finished, silently, below what they left in
    the channel.

    The late column is still gathering at that hour, so this is the same day reposted and not the next one:
    the rows move to the new message, the old message is deleted, and the day keeps exactly one board. It
    covers the stretch the evening repost cannot reach — a card, a thread, a reminder and a result stacked
    on top of a board that has not moved since the morning, while the late pod is the one still recruiting.

    Skipped once the whole day is settled, which is the late transition's own repost, and skipped when the
    live board already went up after the early slot started, so the two formats of one slot and a second
    table finishing seconds apart cannot each post one. `force` is `!test repost`, which drives the same
    post without waiting for a pod to finish."""
    async with _repost_lock:
        board = await asyncio.to_thread(pod_launch.live_launcher_board_sync)
        if board is None:
            return False
        _guild_id, channel_id, message_id, board_day = board
        if board_day != played_day:
            return False
        if not force and not _early_transition_is_live(
            await asyncio.to_thread(pod_launch.launcher_snapshot_sync, message_id, board_day),
            played_day, message_id,
        ):
            return False
        channel = _poll_channel(bot)
        if channel is None:
            return False
        message = await post_launcher(bot, channel, board_day, ping=False, graduate=False)
        if message is None:
            return False
        moved = await asyncio.to_thread(pod_launch.rebind_launcher_rows_sync, message_id, str(message.id))
        if moved:
            await _rerender_poll(bot, str(message.id), board_day, channel)
        log.info(f"resurfaced the launcher for {board_day} as message {message.id}, the early pods are done")
        await _delete_launcher_message(bot, (channel_id, message_id))
        return True


def _early_transition_is_live(
    slots: list[pod_launch.LauncherSlot], played_day: date, message_id: str,
) -> bool:
    """Whether the board is at the moment between the day's early pods and its late ones, with no board
    posted for it since."""
    if not slot_settled_for_day(slots, SLOT_EARLY, played_day):
        return False
    if slot_settled_for_day(slots, SLOT_LATE, played_day):
        return False
    started = _slot_start_for_day(slots, SLOT_EARLY, played_day)
    return started is not None and _posted_before(message_id, started)


def slot_settled_for_day(
    slots: list[pod_launch.LauncherSlot], slot_key: str, day: date,
) -> bool:
    """Whether a column has nothing left to happen on one day: every pod it carried is finished and no slot
    of that day is still gathering. A slot offering two formats and a second table at the same time all
    finalize seconds apart, so the day is only settled once the last of them is."""
    on_day = _key_slots_on_day(slots, slot_key, day)
    if not on_day:
        return False
    return all(
        (slot.committed and slot.finished) or (not slot.committed and slot.status == STATUS_EXPIRED)
        for slot in on_day
    )


def _key_slots_on_day(
    slots: list[pod_launch.LauncherSlot], slot_key: str, day: date,
) -> list[pod_launch.LauncherSlot]:
    on_day = []
    for slot in _key_slots(slots, slot_key):
        if slot.slot_time is not None and slot.slot_time.astimezone(SCHEDULE_TZ).date() == day:
            on_day.append(slot)
    return on_day


def _slot_start_for_day(
    slots: list[pod_launch.LauncherSlot], slot_key: str, day: date,
) -> datetime | None:
    """When a column's pods of one day were due to start, or None when it carries none of that day."""
    on_day = _key_slots_on_day(slots, slot_key, day)
    if not on_day:
        return None
    return on_day[0].slot_time


async def roll_slot_after_expiry(bot: commands.Bot, signal_id: str) -> None:
    """Move a column past a slot whose start passed with no pod. The slot is dead, so the column offers the
    next day instead of a closed row."""
    ref = await asyncio.to_thread(pod_launch.slot_key_ref_sync, signal_id)
    if ref is None:
        return
    slot_key, slot_day = ref
    await _roll_slot(bot, slot_key, slot_day)


async def reconcile_rolled_slots(bot: commands.Bot) -> None:
    """Startup sweep: roll any column whose pod finished, or whose slot passed unfired, while the bot was
    down. A restart then never leaves the live board offering a slot nobody can join."""
    board = await asyncio.to_thread(pod_launch.live_launcher_board_sync)
    if board is None:
        return
    _guild_id, _channel_id, message_id, board_date = board
    slots = await asyncio.to_thread(pod_launch.launcher_snapshot_sync, message_id, board_date)
    for slot_key in _slot_order(slots):
        last = _time_groups(_key_slots(slots, slot_key))[-1]
        if last[0].slot_time is None:
            continue
        settled = all(
            (slot.committed and slot.finished) or (not slot.committed and slot.status == STATUS_EXPIRED)
            for slot in last
        )
        if settled:
            await _roll_slot(bot, slot_key, last[0].slot_time.astimezone(SCHEDULE_TZ).date())


async def _roll_slot(
    bot: commands.Bot, slot_key: str, from_day: date,
) -> list[tuple[str, datetime]]:
    """Open the next day's pods for a slot_key, arm each one's beats, and re-render the live board so the column
    shows them. Returns (bucket_key, slot_time) per pod now gathering, empty when a pod already covers every
    format that slot offers."""
    async with _roll_lock:
        board = await asyncio.to_thread(pod_launch.live_launcher_board_sync)
        if board is None:
            return []
        guild_id, channel_id, message_id, board_date = board
        passed_over = await asyncio.to_thread(
            pod_launch.expire_open_slot_signals_sync, slot_key=slot_key, day=from_day,
        )
        rolled = await asyncio.to_thread(
            pod_launch.roll_slot_forward_sync,
            slot_key=slot_key, from_day=from_day, guild_id=guild_id, channel_id=channel_id, message_id=message_id,
        )
        await _rerender_poll(bot, message_id, board_date)
        for signal_id in passed_over:
            await clear_slot_nudge(bot, signal_id)
        opened: list[tuple[str, datetime]] = []
        for signal_id, bucket_key, slot_time in rolled:
            pod_launch.arm_slot_expiry(bot, signal_id, slot_time)
            schedule_slot_underfill_checks(bot, signal_id, slot_time, datetime.now(timezone.utc))
            log.info(f"rolled {slot_key} slot_key from {from_day} to {slot_time.isoformat()} as signal {signal_id}")
            opened.append((bucket_key, slot_time))
        return opened


def _arm_play_again(bot: commands.Bot, event_id: str) -> None:
    """Hold the pod's sign-off until its podium post is up, and post it anyway once the podium deadline has
    passed. A pod whose podium post never lands still signs off, without a link to one."""
    _schedule_play_again(bot, event_id, delay=timedelta(seconds=PLAY_AGAIN_FALLBACK_SECONDS), jump_url=None)


async def follow_up_podium(bot: commands.Bot, event_id: str, jump_url: str | None) -> None:
    await release_play_again(bot, event_id, jump_url)
    review_url = await open_practice_review(bot, event_id)
    if review_url is None:
        return
    if event_id in _PLAY_AGAIN_POSTED:
        await link_review_in_pod_thread(bot, event_id, review_url)
    else:
        _REVIEWS_AWAITING_SIGNOFF[event_id] = review_url


async def release_play_again(bot: commands.Bot, event_id: str, jump_url: str | None) -> None:
    """The podium post is up: sign the pod off with a link to it, no earlier than the floor the fallback was
    already holding, so the prompt never lands on top of the final game. Replaces the pending fallback, so
    exactly one prompt goes out either way."""
    finalized_at = await asyncio.to_thread(pod_launch.event_finalized_at_sync, event_id)
    floor = timedelta(minutes=PLAY_AGAIN_FLOOR_MIN)
    if finalized_at is not None:
        floor -= datetime.now(timezone.utc) - finalized_at
    _schedule_play_again(bot, event_id, delay=max(floor, timedelta(0)), jump_url=jump_url)


def _schedule_play_again(
    bot: commands.Bot, event_id: str, *, delay: timedelta, jump_url: str | None,
) -> None:
    scheduler = getattr(bot, "pod_scheduler", None)
    if scheduler is None:
        return
    scheduler.add_job(
        post_play_again_prompt, "date",
        run_date=datetime.now(timezone.utc) + delay,
        args=[bot, event_id, jump_url],
        id=f"pod-play-again-{event_id}", replace_existing=True,
    )


async def post_play_again_prompt(bot: commands.Bot, event_id: str, jump_url: str | None) -> None:
    """Post the Play Again prompt in the finished pod's own thread, where the players who just drafted
    together already are. The slots it offers are read now, not when the pod finished, so a slot opened in
    between is on it. One prompt per pod: a podium post that lands after the fallback already signed the
    thread off releases nothing."""
    if event_id in _PLAY_AGAIN_POSTED:
        return
    bucket_keys = await asyncio.to_thread(
        pod_launch.play_again_slots_sync, event_id, datetime.now(timezone.utc),
    )
    if bucket_keys is None:
        return
    thread_id = await asyncio.to_thread(pod_launch.event_thread_id_sync, event_id)
    if thread_id is None:
        return
    thread = await pod_launch.fetch_pod_thread(bot, int(thread_id))
    if thread is None:
        return
    embed, view = build_play_again_prompt(bucket_keys, thread.guild, jump_url=jump_url)
    try:
        await thread.send(embed=embed, view=view, allowed_mentions=discord.AllowedMentions.none())
        _PLAY_AGAIN_POSTED.add(event_id)
    except discord.HTTPException:
        log.warning(f"could not post the play again prompt in thread {thread_id}", exc_info=True)
    review_url = _REVIEWS_AWAITING_SIGNOFF.pop(event_id, None)
    if review_url is not None:
        await link_review_in_pod_thread(bot, event_id, review_url)


async def close_recent_launchers(bot: commands.Bot, today: date) -> None:
    """Retire the last few days' launchers so a stale board can no longer be signed up on. Bounded to a
    short window and idempotent, so each daily post re-touches only a handful and an already-closed one
    is left untouched."""
    since = today - timedelta(days=LAUNCHER_CLOSE_LOOKBACK_DAYS)
    boards = await asyncio.to_thread(pod_launch.past_launcher_boards_sync, today, since)
    for channel_id, message_id, signal_date in boards:
        await _close_launcher_message(bot, channel_id, message_id, signal_date)


async def close_launcher_for_date(bot: commands.Bot, signal_date: date) -> None:
    """Retire the day's live launcher. No-op when no launcher was posted for it."""
    ref = await asyncio.to_thread(pod_launch.launcher_ref_for_date_sync, signal_date)
    if ref is None:
        return
    await _close_launcher_message(bot, ref[0], ref[1], signal_date)


async def _close_launcher_message(
    bot: commands.Bot, channel_id: str, message_id: str, signal_date: date,
) -> None:
    """Edit one launcher into its terminal state: signups closed, no buttons, no role ping (which also
    clears the gold mention tint), greyed. No-op when it is already closed."""
    channel = bot.get_channel(int(channel_id))
    if channel is None:
        try:
            channel = await bot.fetch_channel(int(channel_id))
        except discord.HTTPException:
            return
    guild = getattr(channel, "guild", None)
    slots = await asyncio.to_thread(pod_launch.launcher_snapshot_sync, message_id, signal_date)
    try:
        message = await channel.fetch_message(int(message_id))
        if not message.components and not message.content:
            return
        embed = build_poll_embed(slots, guild, closed=True, board_date=signal_date)
        await message.edit(content=None, embed=embed, view=None)
    except discord.HTTPException:
        log.warning(f"could not close launcher message {message_id}", exc_info=True)


async def _rerender_board(bot: commands.Bot, message_id: str, fallback_date: date) -> None:
    """Re-render a board when the caller knows a slot's day but not the board's own. A rolled board is
    older than the slots it carries, so rendering it against a slot's day would hide the pods it played."""
    board_date = await asyncio.to_thread(pod_launch.launcher_date_for_message_sync, message_id)
    await _rerender_poll(bot, message_id, board_date or fallback_date)


async def _rerender_poll(
    bot: commands.Bot, message_id: str, signal_date: date,
    channel: "discord.abc.Messageable | None" = None,
) -> None:
    """Repaint a live board in place, ping line included. Retiring a board drops that line, so a board that
    is retired and rendered live again comes back without its queue mention unless every render restates it.
    Discord notifies on the post, never on an edit, so restating it cannot ping the role a second time."""
    channel = channel or await _board_channel(bot, message_id)
    if channel is None:
        return
    guild = getattr(channel, "guild", None)
    slots = await asyncio.to_thread(pod_launch.launcher_snapshot_sync, message_id, signal_date)
    try:
        message = await channel.fetch_message(int(message_id))
        await message.edit(
            content=poll_ping_line(guild, signal_date), embed=build_poll_embed(slots, guild),
            view=PodPollView(slots, guild), allowed_mentions=discord.AllowedMentions(roles=True),
        )
    except discord.HTTPException:
        log.warning(f"could not re-render launcher message {message_id}", exc_info=True)


async def _board_channel(bot: commands.Bot, message_id: str) -> "discord.abc.Messageable | None":
    """The channel one board lives in, off its own rows, falling back to the coordination channel for a
    message carrying none."""
    channel_id = await asyncio.to_thread(pod_launch.launcher_channel_for_message_sync, message_id)
    channel = bot.get_channel(int(channel_id)) if channel_id else None
    return channel or _poll_channel(bot)
