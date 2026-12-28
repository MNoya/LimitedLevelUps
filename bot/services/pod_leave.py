"""Leaving a pod once its Draftmancer lobby is open, and leaving only the lobby to make room"""
from __future__ import annotations

import asyncio
import logging
import re

import discord
from discord import ui

from bot.discord_helpers import run_detached
from bot.services import pod_active, pod_launch
from bot.services.pod_join_button import (
    LOBBY_LEAVE_PREFIX,
    QUEUE_LEAVE_PREFIX,
    lobby_leave_button,
    queue_leave_button,
)
from bot.services.pod_seat_list import players_in_lobby
from bot.services.pod_signals import QUEUE_BUCKET
from bot.services.pod_staging import Signup, normal_table_with_a_seat_sync


log = logging.getLogger(__name__)

MSG_CONFIRM_LEAVE = "Leave this pod? You lose your place and leave the Draftmancer lobby"
MSG_STAYED = "You are still in the pod"
MSG_LEFT_POD = "You left the pod. Press Join Draft to come back"
MSG_NOT_IN_POD = "You are not in this pod"
MSG_DRAFT_STARTED = "The draft already started"
MSG_LEFT_LOBBY = "You left the Draftmancer lobby"
MSG_LEFT_LOBBY_SEAT_ELSEWHERE = "You left the Draftmancer lobby. Press **Join Draft** for a seat at Table {index}"
MSG_NO_NEED_TO_LEAVE = "You don't need to leave"
MSG_REMOVAL_FAILED = "Could not remove you, please leave the Draftmancer lobby yourself"


class QueueLeaveButton(ui.DynamicItem[ui.Button], template=rf"{QUEUE_LEAVE_PREFIX}:(?P<event_id>.+)"):
    def __init__(self, event_id: str) -> None:
        super().__init__(queue_leave_button(event_id))
        self.event_id = event_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: ui.Button, match: re.Match):
        return cls(match["event_id"])

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.send_message(
            MSG_CONFIRM_LEAVE, view=ConfirmLeaveView(self.event_id), ephemeral=True,
        )


class ConfirmLeaveView(ui.View):
    def __init__(self, event_id: str) -> None:
        super().__init__(timeout=120)
        self.event_id = event_id

    @ui.button(label="Leave Pod", style=discord.ButtonStyle.danger)
    async def leave(self, interaction: discord.Interaction, button: ui.Button) -> None:
        await interaction.response.defer()
        answer = await leave_queue_pod(interaction.client, self.event_id, interaction.user)
        await interaction.edit_original_response(content=answer or MSG_NOT_IN_POD, view=None)

    @ui.button(label="Stay", style=discord.ButtonStyle.secondary)
    async def stay(self, interaction: discord.Interaction, button: ui.Button) -> None:
        await interaction.response.edit_message(content=MSG_STAYED, view=None)


class LobbyLeaveButton(ui.DynamicItem[ui.Button], template=rf"{LOBBY_LEAVE_PREFIX}:(?P<event_id>.+)"):
    """Takes a player who was asked to make room out of the Draftmancer lobby, and does nothing for anyone else"""

    def __init__(self, event_id: str) -> None:
        super().__init__(lobby_leave_button(event_id))
        self.event_id = event_id

    @classmethod
    async def from_custom_id(cls, interaction: discord.Interaction, item: ui.Button, match: re.Match):
        return cls(match["event_id"])

    async def callback(self, interaction: discord.Interaction) -> None:
        await interaction.response.defer(ephemeral=True, thinking=True)
        manager = pod_active.ACTIVE_POD_MANAGERS.get(self.event_id)
        answer = MSG_NO_NEED_TO_LEAVE
        if manager is not None and str(interaction.user.id) in await manager.seat_list.asked_to_leave_ids():
            removed = await remove_from_lobby(manager, interaction.user)
            answer = await left_lobby_answer(self.event_id) if removed else MSG_REMOVAL_FAILED
        await interaction.followup.send(answer, ephemeral=True)


async def left_lobby_answer(event_id: str) -> str:
    open_table = await asyncio.to_thread(normal_table_with_a_seat_sync, event_id)
    if open_table is None:
        return MSG_LEFT_LOBBY
    return MSG_LEFT_LOBBY_SEAT_ELSEWHERE.format(index=open_table.index)


async def leave_queue_pod(bot, event_id: str, user: discord.abc.User) -> str | None:
    """Take the player off the pod and give back the answer to show them. None when no queue made this pod"""
    signal_id = await asyncio.to_thread(pod_launch.queue_id_for_event_sync, event_id)
    if signal_id is None:
        return None
    manager = pod_active.ACTIVE_POD_MANAGERS.get(event_id)
    if manager is None or manager.drafting or manager.draft_complete:
        return MSG_DRAFT_STARTED
    queue = await asyncio.to_thread(pod_launch.queue_snapshot_sync, signal_id)
    result = await asyncio.to_thread(
        pod_launch.set_membership_sync, queue.message_id, QUEUE_BUCKET, str(user.id), user.display_name, "leave",
    )
    was_in_lobby = await remove_from_lobby(manager, user)
    if not was_in_lobby and (result is None or not result.changed):
        return MSG_NOT_IN_POD
    log.info(f"[LOBBY] left_queue_pod event={event_id} user={user.id} was_in_lobby={was_in_lobby}")
    run_detached(_show_the_open_seat(bot, manager), f"the open seat of {manager.event_name}")
    return MSG_LEFT_POD


async def remove_from_lobby(manager, user: discord.abc.User) -> bool:
    """Take the player's own seat out of the Draftmancer lobby, so being there never signs them up again"""
    classified = dict(await manager.classified_session_users())
    player = Signup(str(user.id), user.display_name, True)
    for seat in await manager.room_seats():
        if player.discord_id in players_in_lobby([seat], [player], classified):
            return await manager.kick_player(seat.user_id) is None
    return False


async def _show_the_open_seat(bot, manager) -> None:
    manager.seat_list.request()
    pod_active.notify_card_phase(bot, manager.event_id)
    await manager.refresh_lobby_now()
