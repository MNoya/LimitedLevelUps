"""One Organizer joins each pod thread in turn, and the bot owner joins every practice pod instead"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence

import discord
from discord.ext import commands
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from bot.database import SessionLocal
from bot.models import PodDraftEvent
from bot.services.pod_practice import practice_for_event
from bot.services.pod_roles import find_role
from bot.services.pod_schedule import ORGANIZER_ROLE_NAME

log = logging.getLogger(__name__)


async def add_organizer_on_duty(bot: commands.Bot, thread: discord.Thread, event_id: str) -> None:
    pod_number, practice = await asyncio.to_thread(_pod_number_and_practice_sync, event_id)
    if practice and bot.owner_id is not None:
        organizer = thread.guild.get_member(bot.owner_id)
    else:
        organizer = _rotating_organizer(thread.guild, pod_number)
    if organizer is None:
        return
    try:
        await thread.add_user(organizer)
    except discord.HTTPException:
        log.warning(f"could not add organizer {organizer.id} to pod thread {thread.id}", exc_info=True)


def _rotating_organizer(guild: discord.Guild, pod_number: int) -> discord.Member | None:
    role = find_role(guild, ORGANIZER_ROLE_NAME)
    if role is None:
        return None
    organizers = [member for member in role.members if not member.bot]
    if not organizers:
        return None
    return organizer_on_duty(organizers, pod_number)


def organizer_on_duty(organizers: Sequence[discord.Member], pod_number: int) -> discord.Member:
    in_turn_order = sorted(organizers, key=lambda member: member.id)
    return in_turn_order[pod_number % len(in_turn_order)]


def pod_number(session: Session, event_id: str) -> int:
    created_at = select(PodDraftEvent.created_at).where(PodDraftEvent.id == event_id).scalar_subquery()
    earlier = select(func.count()).select_from(PodDraftEvent).where(PodDraftEvent.created_at < created_at)
    return session.scalar(earlier) or 0


def _pod_number_and_practice_sync(event_id: str) -> tuple[int, bool]:
    with SessionLocal() as session:
        event = session.get(PodDraftEvent, event_id)
        practice = event is not None and practice_for_event(event.name, event.set_code, event.event_time) is not None
        return pod_number(session, event_id), practice
