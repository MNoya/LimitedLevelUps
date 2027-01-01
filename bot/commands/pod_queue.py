from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import discord
from discord import app_commands
from discord.ext import commands

from bot import emojis
from bot.commands import descriptions as desc
from bot.commands.authorization import moderator_authorized_interaction, organizer_authorized_interaction
from bot.commands.messages import MSG_SET_CODE_PLACEHOLDER
from bot.commands.pod_rsvp import (
    CARD_PRACTICE_NOTE, fetch_channel, opener_display_name, parse_new_time, post_scheduled_card,
)
from bot.config import settings
from bot.discord_helpers import NBSP, RenderQueue, resolve_pod_chat_channel, run_detached
from bot.services import pod_format_interest as fi
from bot.services import pod_launch
from bot.services import pod_queue_vote
from bot.services.pod_active import add_pod_drafting_hook
from bot.services.pod_draft_manager import set_event_pick_timer
from bot.services.pod_drafts import (
    load_event_name_sync, load_event_thread_id_sync, seated_discord_ids_sync,
)
from bot.services.pod_format import (
    default_pick_timer_for, format_display, is_custom, is_write_in_cube, resolve_write_in,
)
from bot.services.pod_format_select import (
    WRITE_IN_VALUE, format_options,
)
from bot.services.ping_roles import announce_pod_grant
from bot.services.pod_launch import QueueSnapshot
from bot.services.pod_practice import (
    PracticeRun, practice_for_pod, practice_run_for_thread, practice_run_offered,
)
from bot.services.pod_queue_line import queue_chat_lines
from bot.services.pod_queue_vote import QueueVotes
from bot.services.pod_roles import find_role, grant_pod_drafters, role_mention
from bot.services.pod_seat_list import players_in_lobby
from bot.services.pod_schedule import CHAT_ANNOUNCE_MARKER, POD_QUEUE_ROLE_NAME
from bot.services.pod_slot import pod_display_name, practice_pod_display_name
from bot.services.pod_settings_view import (
    TIMER_MAX, TIMER_MIN, PodDescriptionModal, description_label, pick_timer_label,
)
from bot.services.pod_signals import (
    BONUS_BUCKET,
    KIND_QUEUE,
    SLOT_BONUS,
    SLOT_EARLY,
    SLOT_LATE,
    QUEUE_BUCKET,
    SCHEDULE_TZ,
    STATUS_FIRED,
    STATUS_OPEN,
    bucket_for_slot,
    inactivity_window_text,
    next_bonus_start,
    next_slot_start,
    pod_ping_role_name,
    should_fire,
    teardown_at,
)
from bot.services.pod_staging import confirmed_first_roster_sync
from bot.services.pod_table_organizer import name_list
from bot.sets import active_set_code


log = logging.getLogger(__name__)

QUEUE_CREATING = "Creating the lobby..."
QUEUE_CLOSED_INACTIVE = "**Closed** after {window} of inactivity"
QUEUE_CLOSED_MANUAL = "**Closed** {when}"
QUEUE_CLOSED_BY = "**Closed** by **{closer}** {when}"
QUEUE_CLOSE_CONFIRM = "Close this queue?"
QUEUE_CLOSE_CONFIRM_WAITING = "Close this queue? Still waiting: {names}"
QUEUE_CLOSE_REFUSED = "You cannot close this queue - only who opened it or an Organizer can"
QUEUE_CANCEL_CONFIRM = "Last one in the queue, please confirm"
QUEUE_CANCEL_KEPT = "Still in the queue"
QUEUE_CANCEL_LEFT = "Someone else joined, so you left and the queue stays open"
QUEUE_GONE = "This queue already closed"
QUEUE_INSTRUCTIONS = (
    "- **Starts as soon as {threshold} players join** - Draftmancer lobby opens in the thread\n"
    "- Hit **Join** if you can draft right now. **Leave** when you no longer can"
)
QUEUE_VOTE_NOT_IN_QUEUE = "Join the queue first to vote"
QUEUE_CLOSES = "Closes after {window} of inactivity"
QUEUE_OPENED = "Queue opened by **{opener}** {when}"
QUEUE_OPENED_ANON = "Queue opened {when}"
QUEUE_PLAYERS = "Players ({count}/{threshold})"
QUEUE_THREAD_INTRO = "💬 Chat while it fills"
QUEUE_REMOVED_TO_DRAFT = "➡️ {names} removed from the queue, drafting in [**{pod}**]({url})"
QUEUE_REOPENED_MISSING = "⌛ {names} did not join the draft"
QUEUE_REOPENED_ONE_NEEDED = "⚡ Queue reopened - 1 more player needed"
QUEUE_REOPENED_NEEDED = "⚡ Queue reopened - {count} more players needed"
QUEUE_PING_QUIET_MINUTES = 30
QUEUE_PING_PLAYERS_NEEDED = (3, 1)

JOINABLE_WINDOW = timedelta(hours=6)
MAX_JOINABLE_LINES = 3
SET_PLACEHOLDER = "Select Format"
WHEN_PLACEHOLDER = "When to draft"
LAUNCHER_TITLE = "### Start a Pod Draft"
LAUNCHER_PROMPT = "Set your options below, then open a queue now or schedule a pod for later"
LAUNCHER_JOIN_HINT = "Join an existing pod instead of starting a new one:"
LAUNCHER_QUEUE_NAME = "{set_code} Pod Draft Queue"
LAUNCHER_JOINABLE_LINE = "⚡ **[{name}]({url})**{emoji} {count} waiting"
LAUNCHER_MORE_LINE = "And {count} more"
CHAT_ANNOUNCE_SCHEDULED = (
    f"{{mention}} {CHAT_ANNOUNCE_MARKER} {{symbol}} **{{name}}** <t:{{unix}}:R> {{manat}} "
    "[**Sign up here**]({url})"
)
CHAT_ANNOUNCE_QUEUE = f"{{mention}} {CHAT_ANNOUNCE_MARKER} {{symbol}} **{{name}}** {{manat}} [**Join here**]({{url}})"
LAUNCHER_OPENING = "⏳ Opening the queue..."
LAUNCHER_SCHEDULING = "⏳ Creating the pod..."
LAUNCHER_SCHEDULED = "Scheduled for {when}. RSVP card posted: {url}"
LAUNCHER_SCHEDULE_FAILED = "The scheduled pod card could not be posted. Try again"
LAUNCHER_SCHEDULE_NO_CHANNEL = "The pod coordination channel could not be reached"
LAUNCHER_QUEUE_CONFLICTS = {
    pod_launch.CONFLICT_SAME_FORMAT: "⚠️ {format} already has an open queue. Join [**{name}**]({url})",
    pod_launch.CONFLICT_OWN_QUEUE: "⚠️ You can only have one open queue. Close [**{name}**]({url}) first",
    pod_launch.CONFLICT_POD_SOON: "⚠️ {format} has a pod {when}. Sign up for [**{name}**]({url})",
}
LAUNCHER_QUEUE_FAILED = "The queue could not be opened. Try again"
WHEN_MODAL_BAD_TIME = "Enter a future time like _now_, _in 30 minutes_, _Today 7pm_ or _Fri 9pm_"


CARD_RENDERS = RenderQueue(delay_s=1.0)
VOTE_LOCKS: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
QUEUE_OPENING_LOCK = asyncio.Lock()


class PodQueueView(discord.ui.View):
    def __init__(self) -> None:
        super().__init__(timeout=None)

    @discord.ui.button(label="Join", emoji="⚡", style=discord.ButtonStyle.success, custom_id="pod_queue:join")
    async def join(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        await _handle_click(interaction, "join")

    @discord.ui.button(label="Leave", style=discord.ButtonStyle.danger, custom_id="pod_queue:leave")
    async def leave(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        card_id = _card_message_id(interaction)
        membership = await asyncio.to_thread(
            pod_launch.queue_member_count_sync, card_id, str(interaction.user.id),
        )
        if membership == (True, 1):
            await interaction.followup.send(
                QUEUE_CANCEL_CONFIRM, view=_QueueCancelConfirm(card_id), ephemeral=True)
            return
        await _handle_click(interaction, "leave")


class PodQueueThreadView(PodQueueView):
    @discord.ui.button(label="Close", emoji="🗑️", style=discord.ButtonStyle.secondary, custom_id="pod_queue:close")
    async def close(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        card_id = _card_message_id(interaction)
        queue = await asyncio.to_thread(pod_launch.queue_snapshot_for_card_sync, card_id)
        if queue is None or not queue.is_open:
            await interaction.followup.send(QUEUE_GONE, ephemeral=True)
            return
        user_id = str(interaction.user.id)
        if queue.opened_by == user_id or await _is_pod_staff(interaction):
            await interaction.followup.send(
                close_confirm_text(queue, user_id), view=_QueueCloseConfirm(queue.signal_id), ephemeral=True)
            return
        if queue.player_ids == [user_id]:
            await interaction.followup.send(
                QUEUE_CANCEL_CONFIRM, view=_QueueCancelConfirm(card_id), ephemeral=True)
            return
        await interaction.followup.send(QUEUE_CLOSE_REFUSED, ephemeral=True)


class QueueVoteView(discord.ui.View):
    def __init__(self) -> None:
        super().__init__(timeout=None)

    @discord.ui.button(
        label=pod_queue_vote.START_LABEL, emoji=pod_queue_vote.START_EMOJI, style=discord.ButtonStyle.primary,
        custom_id=pod_queue_vote.START_BUTTON_ID,
    )
    async def start(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        await _handle_vote(interaction, start=True)

    @discord.ui.button(
        label=pod_queue_vote.WAIT_LABEL, emoji=pod_queue_vote.WAIT_EMOJI, style=discord.ButtonStyle.secondary,
        custom_id=pod_queue_vote.WAIT_BUTTON_ID,
    )
    async def wait_for_more(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        await _handle_vote(interaction, start=False)


class _QueueCancelConfirm(discord.ui.View):
    """Ephemeral last-player prompt: close the queue, or stay in it. Closing self-corrects if someone
    joined during the prompt: the confirmer just leaves and the queue stays open."""

    def __init__(self, card_id: str) -> None:
        super().__init__(timeout=120)
        self.card_id = card_id

    @discord.ui.button(label="Close Queue", style=discord.ButtonStyle.danger)
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        resolution = await asyncio.to_thread(
            pod_launch.resolve_last_leave_sync, self.card_id, str(interaction.user.id),
        )
        if resolution.outcome == pod_launch.LEAVE_GONE:
            await interaction.edit_original_response(content=QUEUE_GONE, view=None)
            return
        if resolution.outcome == pod_launch.LEAVE_LEFT:
            await interaction.edit_original_response(content=QUEUE_CANCEL_LEFT, view=None)
            _request_renders(interaction.client, resolution.signal_id)
            run_detached(
                _set_thread_member(interaction.client, resolution.signal_id, interaction.user, present=False),
                label="queue_cancel_thread",
            )
            return
        reason = queue_closed_now_reason()
        await interaction.edit_original_response(content=reason, view=None)
        run_detached(_close_queue(interaction.client, resolution.signal_id, reason), label="queue_closed")

    @discord.ui.button(label="Stay in Queue", style=discord.ButtonStyle.secondary)
    async def keep(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.edit_message(content=QUEUE_CANCEL_KEPT, view=None)


class _QueueCloseConfirm(discord.ui.View):
    def __init__(self, signal_id: str) -> None:
        super().__init__(timeout=120)
        self.signal_id = signal_id

    @discord.ui.button(label="Close Queue", style=discord.ButtonStyle.danger)
    async def confirm(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        if not await asyncio.to_thread(pod_launch.expire_signal_sync, self.signal_id):
            await interaction.edit_original_response(content=QUEUE_GONE, view=None)
            return
        await interaction.edit_original_response(content=queue_closed_now_reason(), view=None)
        log.info(f"{interaction.user} closed queue {self.signal_id}")
        run_detached(
            _close_queue(
                interaction.client, self.signal_id, queue_closed_by_reason(interaction.user.display_name),
                closer_id=str(interaction.user.id),
            ),
            label="queue_closed_by_button",
        )

    @discord.ui.button(label="Keep it open", style=discord.ButtonStyle.secondary)
    async def keep(self, interaction: discord.Interaction, button: discord.ui.Button) -> None:
        await interaction.response.defer()
        await interaction.delete_original_response()


async def _is_pod_staff(interaction: discord.Interaction) -> bool:
    return (
        await moderator_authorized_interaction(interaction) or await organizer_authorized_interaction(interaction)
    )


def close_confirm_text(queue: QueueSnapshot, closer_id: str) -> str:
    waiting = []
    for player_id, name in zip(queue.player_ids, queue.names):
        if player_id != closer_id:
            waiting.append(f"**{discord.utils.escape_markdown(name)}**")
    if not waiting:
        return QUEUE_CLOSE_CONFIRM
    return QUEUE_CLOSE_CONFIRM_WAITING.format(names=name_list(waiting))


def build_queue_embed(
    queue: QueueSnapshot, guild: discord.Guild | None, status_line: str | None = None,
) -> discord.Embed:
    threshold = settings.pod_queue_fire_threshold
    symbol = fi.format_emoji(queue.set_code)
    lines = [f"### {NBSP * 2}⚡ {queue.name} {symbol}"]
    if queue.description:
        lines.append(f"> {queue.description}")
    if status_line is not None:
        lines.append(status_line)
    else:
        if queue.practice is not None:
            role = role_mention(guild, queue.practice.role_name)
            lines.append(f"🏆 {CARD_PRACTICE_NOTE.format(role=role)}")
        lines.append(QUEUE_INSTRUCTIONS.format(threshold=emojis.mana_number(threshold)))
    lines.append(_opened_line(queue, guild))
    embed = discord.Embed(description="\n".join(lines), color=discord.Color.green())
    if queue.names or status_line is None:
        embed.add_field(
            name=QUEUE_PLAYERS.format(count=len(queue.names), threshold=threshold),
            value="\n".join(f"> {name}" for name in queue.names) or "-",
        )
    if status_line is None:
        window = inactivity_window_text(settings.pod_queue_inactivity_minutes)
        embed.set_footer(text=QUEUE_CLOSES.format(window=window))
    return embed


def _opened_line(queue: QueueSnapshot, guild: discord.Guild | None) -> str:
    when = f"<t:{int(queue.opened_at.timestamp())}:R>"
    roster_names = dict(zip(queue.player_ids, queue.names))
    opener = opener_display_name(guild, queue.opened_by) or roster_names.get(queue.opened_by)
    if opener is None:
        return QUEUE_OPENED_ANON.format(when=when)
    return QUEUE_OPENED.format(opener=discord.utils.escape_markdown(opener), when=when)


def queue_inactivity_close_reason() -> str:
    window = inactivity_window_text(settings.pod_queue_inactivity_minutes)
    return QUEUE_CLOSED_INACTIVE.format(window=window)


def queue_closed_now_reason() -> str:
    return QUEUE_CLOSED_MANUAL.format(when=_just_now())


def queue_closed_by_reason(closer: str) -> str:
    return QUEUE_CLOSED_BY.format(closer=discord.utils.escape_markdown(closer), when=_just_now())


def _just_now() -> str:
    return f"<t:{int(datetime.now(timezone.utc).timestamp())}:R>"


def queue_closed_notice(reason: str, waiting_ids: list[str]) -> str:
    return " ".join([*(f"<@{player_id}>" for player_id in waiting_ids), reason])


async def close_idle_queue(bot: commands.Bot, signal_id: str) -> None:
    await _close_queue(bot, signal_id, queue_inactivity_close_reason())


async def post_queue(
    bot: commands.Bot, channel: discord.TextChannel, opener: discord.abc.User, *, set_code: str | None = None,
    pick_timer: int | None = None, notify_role: str | None = None, ping: bool = False,
    description: str | None = None,
) -> QueueSnapshot | None:
    guild = channel.guild
    now = datetime.now(timezone.utc)
    draft = QueueSnapshot(
        signal_id="", status=STATUS_OPEN, guild_id=str(guild.id), channel_id=str(channel.id), message_id="",
        thread_id=None, thread_message_id=None, event_id=None, set_code=set_code or active_set_code(),
        pick_timer=pick_timer, notify_role=notify_role, description=description, opened_at=now,
        opened_by=str(opener.id), player_ids=[str(opener.id)], names=[opener.display_name],
    )
    try:
        message = await channel.send(
            content=role_mention_for(guild, notify_role) if ping else None,
            embed=build_queue_embed(draft, guild), view=PodQueueView(),
            allowed_mentions=discord.AllowedMentions(roles=ping, users=False),
        )
    except discord.HTTPException:
        log.warning(f"could not post a pod queue in {channel.id}", exc_info=True)
        return None
    signal_id = await asyncio.to_thread(
        pod_launch.create_queue_signal_sync,
        guild_id=draft.guild_id, channel_id=draft.channel_id, message_id=str(message.id),
        signal_date=now.astimezone(SCHEDULE_TZ).date(), opened_by=draft.opened_by, set_code=set_code,
        pick_timer=pick_timer, notify_role=notify_role, description=description,
    )
    await _open_queue_thread(message, draft.name, signal_id)
    log.info(f"opened pod queue as message {message.id} (signal {signal_id})")
    return await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)


async def _open_queue_thread(message: discord.Message, name: str, signal_id: str) -> None:
    try:
        thread = await message.create_thread(name=pod_launch.dedupe_thread_name(message.channel, name)[:100])
        await asyncio.to_thread(pod_launch.set_queue_thread_sync, signal_id, str(thread.id))
        intro = await thread.send(QUEUE_THREAD_INTRO, view=PodQueueThreadView())
        await asyncio.to_thread(pod_launch.set_thread_message_sync, signal_id, str(intro.id))
    except discord.HTTPException:
        log.warning(f"could not open the thread of queue {signal_id}", exc_info=True)


async def join_queue(
    bot: commands.Bot, card_id: str, member: discord.abc.User,
) -> tuple[pod_launch.ToggleResult | None, bool]:
    result = await asyncio.to_thread(
        pod_launch.set_membership_sync, card_id, QUEUE_BUCKET, str(member.id), member.display_name, "join",
    )
    if result is None or not result.joined:
        return result, False
    signal_id = result.state.signal_id
    teardown = teardown_at(datetime.now(timezone.utc), settings.pod_queue_inactivity_minutes)
    pod_launch.arm_queue_teardown(bot, signal_id, teardown)
    fired = await _claim_fire_if_ready(result)
    if fired:
        run_detached(_launch_pod(bot, signal_id), label="queue_launch")
    else:
        _request_renders(bot, signal_id)
    return result, fired


async def take_drafting_players_off_queues(bot: commands.Bot, event_id: str) -> None:
    drafting_ids = await asyncio.to_thread(seated_discord_ids_sync, event_id)
    departures = await asyncio.to_thread(pod_launch.leave_open_queues_sync, drafting_ids)
    if not departures:
        return
    pod_name = await asyncio.to_thread(load_event_name_sync, event_id)
    pod_thread_id = await asyncio.to_thread(load_event_thread_id_sync, event_id)
    for departure in departures:
        log.info(f"took {departure.names} off queue {departure.signal_id}: drafting in {event_id}")
        queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, departure.signal_id)
        thread = await _queue_thread(bot, queue)
        if thread is not None:
            try:
                await thread.send(removed_to_draft_text(departure.names, pod_name, pod_thread_id, queue.guild_id))
            except discord.HTTPException:
                log.warning(f"could not tell queue {departure.signal_id} who left to draft", exc_info=True)
        for discord_id in departure.discord_ids:
            await _set_thread_member(
                bot, departure.signal_id, discord.Object(id=int(discord_id)), present=False,
            )
        if departure.emptied:
            await _close_queue(bot, departure.signal_id, queue_closed_now_reason())
        else:
            _request_renders(bot, departure.signal_id)


def removed_to_draft_text(names: tuple[str, ...], pod_name: str, thread_id: str, guild_id: str) -> str:
    return QUEUE_REMOVED_TO_DRAFT.format(
        names=name_list([f"**{discord.utils.escape_markdown(name)}**" for name in names]), pod=pod_name,
        url=f"https://discord.com/channels/{guild_id}/{thread_id}",
    )


def queue_role_mention(guild: discord.Guild | None) -> str | None:
    return role_mention_for(guild, POD_QUEUE_ROLE_NAME)


def role_mention_for(guild: discord.Guild | None, role_name: str | None) -> str | None:
    if role_name is None:
        return None
    role = find_role(guild, role_name)
    return role.mention if role else None


def creation_ping_role(
    scheduled_time: datetime | None, ping_on_creation: bool, practice: PracticeRun | None = None,
) -> str | None:
    if not ping_on_creation:
        return None
    if practice is not None:
        return practice.role_name
    if scheduled_time is None:
        return POD_QUEUE_ROLE_NAME
    return pod_ping_role_name(scheduled_time)


def _card_message_id(interaction: discord.Interaction) -> str:
    if isinstance(interaction.channel, discord.Thread):
        thread_starter_id = interaction.channel.id
        return str(thread_starter_id)
    return str(interaction.message.id)


async def _handle_click(interaction: discord.Interaction, action: str) -> None:
    card_id = _card_message_id(interaction)
    fired = False
    if action == "join":
        result, fired = await join_queue(interaction.client, card_id, interaction.user)
    else:
        result = await asyncio.to_thread(
            pod_launch.set_membership_sync,
            card_id, QUEUE_BUCKET, str(interaction.user.id), interaction.user.display_name, action,
        )
    if result is None:
        await interaction.followup.send("This queue is no longer active", ephemeral=True)
        return
    if result.closed:
        await interaction.followup.send(QUEUE_GONE, ephemeral=True)
        return
    if not result.changed:
        note = "You're already in the queue." if action == "join" else "You're not in the queue."
        await interaction.followup.send(note, ephemeral=True)
        return
    if action == "leave":
        _request_renders(interaction.client, result.state.signal_id)
        run_detached(
            _set_thread_member(interaction.client, result.state.signal_id, interaction.user, present=False),
            label="queue_leave_thread",
        )
        return
    run_detached(_follow_up_join(interaction, result.state, fired), label="queue_join_followups")


def _request_renders(bot: commands.Bot, signal_id: str) -> None:
    CARD_RENDERS.request(signal_id, lambda: _render_queue(bot, signal_id))
    queue_chat_lines.refresh(bot, signal_id)


async def _render_queue(bot: commands.Bot, signal_id: str) -> None:
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
    if queue is None or queue.event_id is not None:
        return
    if not queue.is_open and queue.status != STATUS_FIRED:
        return
    status_line = None if queue.is_open else QUEUE_CREATING
    channel = await fetch_channel(bot, queue.channel_id)
    if channel is None:
        return
    try:
        await channel.get_partial_message(int(queue.message_id)).edit(
            embed=build_queue_embed(queue, channel.guild, status_line),
            view=PodQueueView() if queue.is_open else None,
        )
    except discord.HTTPException:
        log.warning(f"could not render the card of queue {signal_id}", exc_info=True)
    if queue.is_open:
        await sync_vote_card(bot, signal_id)
    else:
        await asyncio.gather(sync_vote_card(bot, signal_id), _set_thread_buttons(bot, queue, live=False))


async def _claim_fire_if_ready(result) -> bool:
    if not (result.joined and should_fire(result.state.count, settings.pod_queue_fire_threshold)):
        return False
    return await asyncio.to_thread(pod_launch.claim_fire_sync, result.state.signal_id)


async def _follow_up_join(interaction: discord.Interaction, state: pod_launch.SignalState, fired: bool) -> None:
    await _set_thread_member(interaction.client, state.signal_id, interaction.user, present=True)
    first_pod = False
    if isinstance(interaction.user, discord.Member):
        first_pod = await grant_pod_drafters(interaction.user)
    await announce_pod_grant(interaction, first_pod=first_pod)
    if not fired:
        await _ping_when_close(interaction.client, interaction.guild, state)


async def _launch_pod(bot: commands.Bot, signal_id: str) -> None:
    await _render_queue(bot, signal_id)
    queue_chat_lines.refresh(bot, signal_id)
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
    now = datetime.now(timezone.utc)
    name = _launched_pod_name(queue.set_code, now, queue.practice)
    event_id = await pod_launch.launch_queue(bot, signal_id, set_code=queue.set_code, event_time=now, name=name)
    if event_id is None:
        await asyncio.to_thread(pod_launch.release_fire_sync, signal_id)
        await _set_thread_buttons(bot, queue, live=True)
        _request_renders(bot, signal_id)
        log.warning(f"queue fire for {signal_id} failed to launch; reverted to open")
        return
    if queue.pick_timer is not None:
        await set_event_pick_timer(event_id, queue.pick_timer)


async def reopen_queue(bot: commands.Bot, manager, signal_id: str) -> None:
    """Close the lobby of a called pod that never filled and open its queue again with the players who came"""
    seats, signups, classified = await asyncio.gather(
        manager.room_seats(), asyncio.to_thread(confirmed_first_roster_sync, manager.event_id),
        manager.classified_session_users(),
    )
    in_lobby = players_in_lobby(seats, signups, dict(classified))
    if not in_lobby or manager.has_left_the_lobby or manager.ready_check_active:
        return
    await manager.abandon_session()
    removed_ids = await asyncio.to_thread(pod_launch.reopen_queue_sync, signal_id, in_lobby)
    log.info(f"reopened queue {signal_id} from pod {manager.event_id}: kept {len(in_lobby)}, removed {removed_ids}")
    teardown = teardown_at(datetime.now(timezone.utc), settings.pod_queue_inactivity_minutes)
    pod_launch.arm_queue_teardown(bot, signal_id, teardown)
    _request_renders(bot, signal_id)
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
    await _ping_for_players(bot, bot.get_guild(int(queue.guild_id)), queue)
    thread = await _queue_thread(bot, queue)
    if thread is None:
        return
    try:
        await thread.send(
            queue_reopened_text(removed_ids, len(queue.player_ids)),
            allowed_mentions=discord.AllowedMentions(users=True),
        )
        await _set_thread_buttons(bot, queue, live=True)
        await thread.edit(name=pod_launch.dedupe_thread_name(thread.parent, queue.name)[:100])
    except discord.HTTPException:
        log.warning(f"could not update the thread of reopened queue {signal_id}", exc_info=True)


def queue_reopened_text(removed_ids: list[str], player_count: int) -> str:
    players_needed = settings.pod_queue_fire_threshold - player_count
    lines = []
    if removed_ids:
        names = name_list([f"<@{discord_id}>" for discord_id in removed_ids])
        lines.append(QUEUE_REOPENED_MISSING.format(names=names))
    if players_needed == 1:
        lines.append(QUEUE_REOPENED_ONE_NEEDED)
    else:
        lines.append(QUEUE_REOPENED_NEEDED.format(count=players_needed))
    return "\n".join(lines)


def _launched_pod_name(set_code: str, event_time: datetime, practice: PracticeRun | None) -> str:
    if practice is not None:
        return practice_pod_display_name(set_code, event_time, practice)
    return pod_launch.ondemand_event_name_sync(set_code, event_time)


async def _close_queue(bot: commands.Bot, signal_id: str, reason: str, *, closer_id: str | None = None) -> None:
    """Delete the card, and keep the archived thread with a closing line that mentions the players still waiting"""
    queue_chat_lines.refresh(bot, signal_id)
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
    if queue is None:
        return
    await asyncio.gather(sync_vote_card(bot, signal_id), _set_thread_buttons(bot, queue, live=False))
    thread = await _queue_thread(bot, queue)
    if thread is not None:
        waiting_ids = [player_id for player_id in queue.player_ids if player_id != closer_id]
        try:
            await thread.send(
                queue_closed_notice(reason, waiting_ids), allowed_mentions=discord.AllowedMentions(users=True))
            await thread.edit(archived=True)
        except discord.HTTPException:
            log.warning(f"could not close the thread of queue {signal_id}", exc_info=True)
    await _delete_queue_card(bot, queue)


async def _delete_queue_card(bot: commands.Bot, queue: QueueSnapshot) -> None:
    channel = await fetch_channel(bot, queue.channel_id)
    if channel is None:
        return
    try:
        await channel.get_partial_message(int(queue.message_id)).delete()
    except discord.NotFound:
        return
    except discord.HTTPException:
        log.warning(f"could not delete the card of queue {queue.signal_id}", exc_info=True)


async def _queue_thread(bot: commands.Bot, queue: QueueSnapshot | None) -> discord.Thread | None:
    if queue is None or queue.thread_id is None:
        return None
    return await pod_launch.fetch_pod_thread(bot, int(queue.thread_id))


async def _set_thread_buttons(bot: commands.Bot, queue: QueueSnapshot, *, live: bool) -> None:
    thread = await _queue_thread(bot, queue)
    if thread is None or queue.thread_message_id is None:
        return
    try:
        await thread.get_partial_message(int(queue.thread_message_id)).edit(view=PodQueueThreadView() if live else None)
    except discord.HTTPException:
        log.warning(f"could not update the thread buttons of queue {queue.signal_id}", exc_info=True)


async def _handle_vote(interaction: discord.Interaction, *, start: bool) -> None:
    card_id = _card_message_id(interaction)
    user_id = str(interaction.user.id)
    async with VOTE_LOCKS[card_id]:
        queue = await asyncio.to_thread(pod_launch.queue_snapshot_for_card_sync, card_id)
        if queue is None or not queue.is_open:
            await interaction.followup.send(QUEUE_GONE, ephemeral=True)
            return
        if user_id not in queue.player_ids:
            await interaction.followup.send(QUEUE_VOTE_NOT_IN_QUEUE, ephemeral=True)
            return
        card = await interaction.channel.fetch_message(interaction.message.id)
        votes = QueueVotes.read(card.embeds[0]).kept_for(queue.player_ids).toggled(user_id, start=start)
        started = votes.starts(len(queue.names)) and await asyncio.to_thread(
            pod_launch.claim_fire_with_players_sync, queue.signal_id, settings.pod_draft_min_ready_players,
        )
        if started:
            run_detached(_launch_pod(interaction.client, queue.signal_id), label="queue_started_by_vote")
            await card.edit(embed=pod_queue_vote.build_started_embed(votes, len(queue.names)), view=None)
            return
        await card.edit(embed=_vote_embed(queue, votes))


async def sync_vote_card(bot: commands.Bot, signal_id: str) -> None:
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
    thread = await _queue_thread(bot, queue)
    if thread is None:
        return
    waits_for_full_table = queue.practice is not None
    can_start_early = len(queue.names) >= settings.pod_draft_min_ready_players and not waits_for_full_table
    asking = queue.is_open and can_start_early
    try:
        async with VOTE_LOCKS[queue.message_id]:
            cards = await pod_queue_vote.open_vote_cards(thread, bot.user.id)
            if asking and not cards:
                await thread.send(embed=_vote_embed(queue, QueueVotes()), view=QueueVoteView())
            for card in cards:
                if asking:
                    votes = QueueVotes.read(card.embeds[0]).kept_for(queue.player_ids)
                    await card.edit(embed=_vote_embed(queue, votes))
                else:
                    await card.delete()
    except discord.HTTPException:
        log.warning(f"could not update the start vote of queue {signal_id}", exc_info=True)


def _vote_embed(queue: QueueSnapshot, votes: QueueVotes) -> discord.Embed:
    return pod_queue_vote.build_vote_embed(votes, len(queue.names), settings.pod_queue_fire_threshold)


async def _set_thread_member(
    bot: commands.Bot, signal_id: str, user: discord.abc.User, *, present: bool,
) -> None:
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
    thread = await _queue_thread(bot, queue)
    if thread is None:
        return
    try:
        if present:
            await thread.add_user(user)
        else:
            await thread.remove_user(user)
    except discord.HTTPException:
        log.warning(f"could not set {user} present={present} in queue thread {thread.id}", exc_info=True)


async def _ping_when_close(
    bot: commands.Bot, guild: discord.Guild | None, state: pod_launch.SignalState,
) -> None:
    players_needed = settings.pod_queue_fire_threshold - state.count
    if players_needed not in QUEUE_PING_PLAYERS_NEEDED:
        return
    claimed = await asyncio.to_thread(
        pod_launch.claim_one_more_ping_sync, state.signal_id, QUEUE_PING_QUIET_MINUTES,
    )
    if not claimed:
        return
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, state.signal_id)
    await _ping_for_players(bot, guild, queue)


async def _ping_for_players(bot: commands.Bot, guild: discord.Guild | None, queue: QueueSnapshot) -> None:
    role_name = queue.practice.role_name if queue.practice is not None else POD_QUEUE_ROLE_NAME
    await queue_chat_lines.sync(bot, queue.signal_id, ping_role=find_role(guild, role_name))


class DraftLauncherView(discord.ui.View):
    """Ephemeral /draft panel that rebuilds on each choice so every control shows the current selection"""

    def __init__(self, *, set_code: str | None = None,
                 pick_timer: int | None = None, scheduled_time: datetime | None = None,
                 ping_choice: bool | None = None, description: str | None = None,
                 practice: bool = False) -> None:
        super().__init__(timeout=300)
        self.set_code = set_code
        self.pick_timer = pick_timer
        self.scheduled_time = scheduled_time
        self.ping_choice = ping_choice
        self.description = description
        self.practice = practice
        self.add_item(_LauncherSetSelect(set_code, row=0))
        self.add_item(_LauncherWhenSelect(scheduled_time, row=1))
        self.add_item(_LauncherCreationPingButton(self.ping_on_creation, row=4))
        self.add_item(_LauncherTimerButton(pick_timer, row=4))
        self.add_item(_LauncherDescriptionButton(description, row=4))
        offered = self.offered_practice()
        if offered is not None:
            enabled = self.chosen_practice() is not None
            self.add_item(_LauncherPracticeButton(offered.label, enabled, locked=self._slot_runs_practice(), row=4))
        self.add_item(_LauncherStartButton(scheduled=scheduled_time is not None, row=4))

    @property
    def ping_on_creation(self) -> bool:
        if self.ping_choice is None:
            return self.scheduled_time is None
        return self.ping_choice

    def set_format(self, code: str) -> None:
        """Choose the set and default the pick timer to match it, so both controls move together."""
        self.set_code = code
        self.pick_timer = default_pick_timer_for(code)

    def offered_practice(self) -> PracticeRun | None:
        when = self.scheduled_time or datetime.now(timezone.utc)
        return practice_run_offered(self.set_code, when)

    def chosen_practice(self) -> PracticeRun | None:
        if self.practice or self._slot_runs_practice():
            return self.offered_practice()
        return None

    def _slot_runs_practice(self) -> bool:
        if self.scheduled_time is None:
            return False
        return practice_for_pod(self.set_code or active_set_code(), self.scheduled_time) is not None

    def rebuilt(self) -> DraftLauncherView:
        return DraftLauncherView(
            set_code=self.set_code, pick_timer=self.pick_timer, scheduled_time=self.scheduled_time,
            ping_choice=self.ping_choice, description=self.description, practice=self.practice,
        )

    async def rerender(self, interaction: discord.Interaction) -> None:
        await interaction.response.edit_message(view=self.rebuilt())


class _LauncherSetSelect(discord.ui.Select):
    def __init__(self, current: str | None, row: int | None = None) -> None:
        super().__init__(placeholder=SET_PLACEHOLDER, options=format_options(current),
                         min_values=1, max_values=1, row=row)

    async def callback(self, interaction: discord.Interaction) -> None:
        if self.values[0] == WRITE_IN_VALUE:
            await interaction.response.send_modal(_LauncherSetModal(self.view))
            return
        self.view.set_format(self.values[0])
        await self.view.rerender(interaction)


class _LauncherSetModal(discord.ui.Modal, title="Write in a format"):
    code = discord.ui.TextInput(
        label="Set code or CubeCobra cube",
        placeholder=f"{MSG_SET_CODE_PLACEHOLDER} or a CubeCobra name or link", min_length=1, max_length=200)

    def __init__(self, view: "DraftLauncherView") -> None:
        super().__init__()
        self.launcher = view

    async def on_submit(self, interaction: discord.Interaction) -> None:
        resolved = resolve_write_in(self.code.value)
        if resolved is None:
            await interaction.response.send_message(
                "⚠️ Enter a set code or a CubeCobra cube name or link", ephemeral=True)
            return
        self.launcher.set_format(resolved)
        await self.launcher.rerender(interaction)


def _when_day_label(when: datetime, now: datetime) -> str:
    local = when.astimezone(SCHEDULE_TZ)
    today = now.astimezone(SCHEDULE_TZ).date()
    if local.date() == today:
        return "Today"
    if local.date() == today + timedelta(days=1):
        return "Tomorrow"
    return local.strftime("%b %-d")


def _when_clock(when: datetime) -> str:
    return when.astimezone(SCHEDULE_TZ).strftime("%-I:%M %p ET")


def _when_options(scheduled_time: datetime | None, now: datetime) -> list[discord.SelectOption]:
    today = now.astimezone(SCHEDULE_TZ).date()
    early = next_slot_start(SLOT_EARLY, now)
    bonus = next_bonus_start(now)
    late = next_slot_start(SLOT_LATE, now)
    options = [discord.SelectOption(
        label="When: Right now", value="now", emoji="⚡",
        description=f"Starts as soon as {settings.pod_queue_fire_threshold} players join",
        default=(scheduled_time is None))]
    for bucket, slot in ((bucket_for_slot(today, SLOT_EARLY), early),
                         (BONUS_BUCKET, bonus),
                         (bucket_for_slot(today, SLOT_LATE), late)):
        options.append(discord.SelectOption(
            label=f"When: {bucket.name}", value=bucket.slot_key, emoji=bucket.emoji,
            description=f"{_when_day_label(slot, now)} {_when_clock(slot)}",
            default=(scheduled_time is not None and scheduled_time == slot)))
    is_custom = scheduled_time is not None and scheduled_time not in (early, bonus, late)
    if is_custom:
        label = f"When: {_when_day_label(scheduled_time, now)} {_when_clock(scheduled_time)}"
        description = "Change the custom time"
    else:
        label = "When: Schedule for later…"
        description = "Pick a custom date and time"
    options.append(discord.SelectOption(
        label=label, value=WRITE_IN_VALUE, description=description, default=is_custom))
    return options


class _LauncherWhenSelect(discord.ui.Select):
    def __init__(self, current: datetime | None, row: int | None = None) -> None:
        super().__init__(placeholder=WHEN_PLACEHOLDER, min_values=1, max_values=1, row=row,
                         options=_when_options(current, datetime.now(timezone.utc)))

    async def callback(self, interaction: discord.Interaction) -> None:
        value = self.values[0]
        if value == WRITE_IN_VALUE:
            await interaction.response.send_modal(_LauncherWhenModal(self.view))
            return
        now = datetime.now(timezone.utc)
        if value == "now":
            self.view.scheduled_time = None
        elif value == SLOT_BONUS:
            self.view.scheduled_time = next_bonus_start(now)
        else:
            self.view.scheduled_time = next_slot_start(value, now)
        await self.view.rerender(interaction)


class _LauncherWhenModal(discord.ui.Modal, title="Schedule a Pod"):
    when = discord.ui.TextInput(
        label="When (ET)", placeholder="in 30 minutes, Today 7pm, Fri 9pm", min_length=2, max_length=32)

    def __init__(self, view: "DraftLauncherView") -> None:
        super().__init__()
        self.launcher = view

    async def on_submit(self, interaction: discord.Interaction) -> None:
        now = datetime.now(timezone.utc)
        parsed = parse_new_time(self.when.value.strip(), now, now)
        if parsed is None:
            await self.launcher.rerender(interaction)
            await interaction.followup.send(f"⚠️ {WHEN_MODAL_BAD_TIME}", ephemeral=True)
            return
        self.launcher.scheduled_time = parsed
        await self.launcher.rerender(interaction)


class _LauncherCreationPingButton(discord.ui.Button):
    def __init__(self, ping_on_creation: bool, row: int | None = None) -> None:
        label = "Notify: On" if ping_on_creation else "Notify: Off"
        emoji = "🔔" if ping_on_creation else "🔕"
        super().__init__(label=label, emoji=emoji, style=discord.ButtonStyle.grey, row=row)

    async def callback(self, interaction: discord.Interaction) -> None:
        self.view.ping_choice = not self.view.ping_on_creation
        await self.view.rerender(interaction)


class _LauncherTimerButton(discord.ui.Button):
    def __init__(self, current: int | None, row: int | None = None) -> None:
        super().__init__(label=pick_timer_label(current), emoji="⏱️",
                         style=discord.ButtonStyle.grey, row=row)

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_modal(_LauncherTimerModal(self.view))


class _LauncherTimerModal(discord.ui.Modal, title="Pick timer"):
    seconds = discord.ui.TextInput(label="Seconds per pick", placeholder="e.g. 60", min_length=1, max_length=3)

    def __init__(self, view: DraftLauncherView) -> None:
        super().__init__()
        self.launcher = view
        if view.pick_timer is not None:
            self.seconds.default = str(view.pick_timer)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        raw = self.seconds.value.strip()
        if not raw.isdigit() or not (TIMER_MIN <= int(raw) <= TIMER_MAX):
            await interaction.response.send_message(
                f"⚠️ Enter a whole number of seconds between {TIMER_MIN} and {TIMER_MAX}", ephemeral=True,
            )
            return
        self.launcher.pick_timer = int(raw)
        await self.launcher.rerender(interaction)


class _LauncherDescriptionButton(discord.ui.Button):
    def __init__(self, current: str | None, row: int | None = None) -> None:
        super().__init__(label=description_label(current), emoji="📝",
                         style=discord.ButtonStyle.grey, row=row)

    async def callback(self, interaction: discord.Interaction) -> None:
        launcher: DraftLauncherView = self.view
        await interaction.response.send_modal(
            PodDescriptionModal(launcher.description, self._apply))

    async def _apply(self, interaction: discord.Interaction, text: str | None) -> None:
        launcher: DraftLauncherView = self.view
        launcher.description = text
        await launcher.rerender(interaction)


class _LauncherPracticeButton(discord.ui.Button):
    def __init__(self, label: str, enabled: bool, locked: bool, row: int | None = None) -> None:
        state = "On" if enabled else "Off"
        super().__init__(
            label=f"{label}: {state}", emoji="🏆", style=discord.ButtonStyle.grey, disabled=locked, row=row)

    async def callback(self, interaction: discord.Interaction) -> None:
        self.view.practice = not self.view.practice
        await self.view.rerender(interaction)


class _LauncherStartButton(discord.ui.Button):
    def __init__(self, scheduled: bool = False, row: int | None = None) -> None:
        label = "Confirm Draft" if scheduled else "Open Queue"
        emoji = "🗓️" if scheduled else "⚡"
        super().__init__(label=label, emoji=emoji, style=discord.ButtonStyle.success, row=row)

    async def callback(self, interaction: discord.Interaction) -> None:
        """Strip the panel down to a progress line before the work starts. Creating a pod takes several
        seconds of card, thread, and native-event calls, and a plain defer leaves every control live and
        unchanged for all of it, so the press reads as a button that did nothing and invites a second
        one."""
        view: DraftLauncherView = self.view
        scheduled = view.scheduled_time is not None
        await interaction.response.edit_message(
            content=LAUNCHER_SCHEDULING if scheduled else LAUNCHER_OPENING, view=None)
        if scheduled:
            await _schedule_pod(
                interaction, view.set_code, view.pick_timer,
                view.scheduled_time, view.ping_on_creation, view.description, view.chosen_practice(),
            )
            return
        await _open_queue(interaction, view)


async def _open_queue(interaction: discord.Interaction, launcher: DraftLauncherView) -> None:
    channel = interaction.client.get_channel(settings.pod_draft_channel_id)
    if not isinstance(channel, discord.TextChannel):
        await interaction.edit_original_response(content=LAUNCHER_SCHEDULE_NO_CHANNEL, view=None)
        return
    practice = launcher.chosen_practice()
    if practice is not None:
        role = practice.role_name
    else:
        role = creation_ping_role(None, launcher.ping_on_creation)
    async with QUEUE_OPENING_LOCK:
        set_code = launcher.set_code or active_set_code()
        conflict = await asyncio.to_thread(
            pod_launch.queue_conflict_sync, str(channel.guild.id), str(interaction.user.id), set_code,
            datetime.now(timezone.utc),
        )
        if conflict is not None:
            await interaction.edit_original_response(
                content=queue_conflict_text(conflict, set_code), view=launcher.rebuilt())
            return
        queue = await post_queue(
            interaction.client, channel, interaction.user, set_code=launcher.set_code,
            pick_timer=launcher.pick_timer, notify_role=role, ping=launcher.ping_on_creation,
            description=launcher.description,
        )
    if queue is None:
        await interaction.edit_original_response(content=LAUNCHER_QUEUE_FAILED, view=None)
        return
    result, fired = await join_queue(interaction.client, queue.message_id, interaction.user)
    if interaction.channel_id != channel.id:
        await _announce_pod([interaction.channel], CHAT_ANNOUNCE_QUEUE.format(
            mention=interaction.user.mention, symbol=_announce_symbol(queue.set_code), name=queue.name,
            manat=emojis.get("manat"), url=queue.jump_url,
        ))
    await interaction.delete_original_response()
    if result is not None:
        await _follow_up_join(interaction, result.state, fired)


def queue_conflict_text(conflict: pod_launch.QueueConflict, set_code: str) -> str:
    when = f"<t:{int(conflict.starts_at.timestamp())}:R>" if conflict.starts_at is not None else None
    return LAUNCHER_QUEUE_CONFLICTS[conflict.reason].format(
        format=format_display(set_code), name=conflict.name, url=conflict.url, when=when,
    )


async def _schedule_pod(
    interaction: discord.Interaction, set_code: str | None,
    pick_timer: int | None, when: datetime, ping_on_creation: bool, description: str | None,
    practice: PracticeRun | None,
) -> None:
    """Post a scheduled RSVP card for a future pod with the launcher's presets and the opener as the first Yes"""
    channel = interaction.client.get_channel(settings.pod_draft_channel_id)
    if not isinstance(channel, discord.TextChannel):
        await interaction.edit_original_response(content=LAUNCHER_SCHEDULE_NO_CHANNEL, view=None)
        return
    role = creation_ping_role(when, ping_on_creation, practice)
    raw_set = set_code or active_set_code()
    resolved_set = raw_set if is_write_in_cube(raw_set) else raw_set.upper()
    name = _launched_pod_name(resolved_set, when, practice)
    opener = [(str(interaction.user.id), interaction.user.display_name)]
    event_id = await post_scheduled_card(
        interaction.client, channel, set_code=resolved_set, event_time=when, name=name,
        preseed_yes=opener, ping_role=False, notify_role_name=role, description=description,
        pick_timer=pick_timer, format_locked=True,
        opener=interaction.user,
    )
    if event_id is None:
        await interaction.edit_original_response(content=LAUNCHER_SCHEDULE_FAILED, view=None)
        return
    ref = await asyncio.to_thread(pod_launch.scheduled_card_ref_sync, event_id)
    card_url = f"https://discord.com/channels/{interaction.guild_id}/{ref[1]}/{ref[2]}" if ref else None
    log.info(f"scheduled pod {name} for {when.isoformat()} (event {event_id})")
    announced = card_url is not None and await _announce_pod(
        _scheduled_announce_channels(interaction, channel.id), CHAT_ANNOUNCE_SCHEDULED.format(
            mention=interaction.user.mention, symbol=_announce_symbol(resolved_set), name=name,
            unix=int(when.timestamp()), manat=emojis.get("manat"), url=card_url))
    if announced:
        await interaction.delete_original_response()
        return
    when_tag = f"<t:{int(when.timestamp())}:F>"
    await interaction.edit_original_response(
        content=LAUNCHER_SCHEDULED.format(when=when_tag, url=card_url or channel.mention), view=None)


def _scheduled_announce_channels(
    interaction: discord.Interaction, card_channel_id: int,
) -> list[discord.abc.Messageable]:
    destinations = []
    seen = {card_channel_id}
    for destination in (interaction.channel, resolve_pod_chat_channel(interaction.client)):
        channel_id = getattr(destination, "id", None)
        if destination is None or channel_id in seen:
            continue
        seen.add(channel_id)
        destinations.append(destination)
    return destinations


async def _announce_pod(destinations: list[discord.abc.Messageable], content: str) -> bool:
    posted = False
    for destination in destinations:
        try:
            await destination.send(content, allowed_mentions=discord.AllowedMentions.none())
            posted = True
        except discord.HTTPException:
            log.warning(f"could not announce the /draft pod in {destination}", exc_info=True)
    return posted


def _announce_symbol(set_code: str) -> str:
    symbol = emojis.set_symbol(set_code)
    if symbol is not None:
        return str(symbol)
    if is_custom(set_code):
        return str(fi.cube_emoji())
    return "➡️"


def _joinable_line(guild: discord.Guild, signal) -> str:
    url = f"https://discord.com/channels/{guild.id}/{signal.channel_id}/{signal.message_id}"
    set_code = signal.set_code or active_set_code()
    if signal.kind == KIND_QUEUE or signal.slot_time is None:
        name = LAUNCHER_QUEUE_NAME.format(set_code=format_display(set_code))
    else:
        name = pod_display_name(set_code, signal.slot_time)
    return LAUNCHER_JOINABLE_LINE.format(
        name=name, url=url, emoji=f" {fi.format_emoji(set_code)}", count=signal.count)


def _launcher_content(guild: discord.Guild | None, joinable: list) -> str:
    if guild is None or not joinable:
        return f"{LAUNCHER_TITLE}\n{LAUNCHER_PROMPT}"
    lines = [_joinable_line(guild, signal) for signal in joinable[:MAX_JOINABLE_LINES]]
    if len(joinable) > MAX_JOINABLE_LINES:
        lines.append(LAUNCHER_MORE_LINE.format(count=len(joinable) - MAX_JOINABLE_LINES))
    joined = "\n".join(lines)
    return f"{LAUNCHER_TITLE}\n{LAUNCHER_JOIN_HINT}\n{joined}\n\n{LAUNCHER_PROMPT}"


class PodQueue(commands.Cog):
    def __init__(self, bot: commands.Bot) -> None:
        self.bot = bot

    @app_commands.command(name="draft", description=desc.POD_QUEUE)
    @app_commands.allowed_contexts(guilds=True, dms=False, private_channels=False)
    @app_commands.allowed_installs(guilds=True, users=False)
    async def pod_queue(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        joinable = await asyncio.to_thread(
            pod_launch.joinable_signals_sync, str(interaction.guild_id or ""),
            now=datetime.now(timezone.utc), within=JOINABLE_WINDOW,
        )
        today = datetime.now(SCHEDULE_TZ).date()
        in_practice_thread = practice_run_for_thread(interaction.channel_id, today) is not None
        await interaction.followup.send(
            content=_launcher_content(interaction.guild, joinable),
            view=DraftLauncherView(practice=in_practice_thread), ephemeral=True,
        )

    @commands.Cog.listener()
    async def on_ready(self) -> None:
        for signal_id in await asyncio.to_thread(pod_launch.open_queue_ids_sync):
            queue_chat_lines.refresh(self.bot, signal_id)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message) -> None:
        queue_chat_lines.note_message(self.bot, message)


async def setup(bot: commands.Bot) -> None:
    pod_launch.set_queue_idle_hook(close_idle_queue)
    add_pod_drafting_hook(take_drafting_players_off_queues)
    await bot.add_cog(PodQueue(bot))
