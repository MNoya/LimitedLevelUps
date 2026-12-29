"""The `/alc-schedule` card: a practice run's calendar and its next pods, fixed and player-scheduled"""
from __future__ import annotations

import asyncio
import io
from datetime import datetime, timedelta

import discord
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from bot.database import SessionLocal
from bot.models import PodDraftEvent, PodSignal
from bot.services import pod_format_interest as fi
from bot.services.pod_format import resolve_format_code
from bot.services.pod_practice import PracticePod, PracticeRun, practice_for_event
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.pod_schedule_card import CHANNEL_URL, IMAGE_FILENAME, IMAGE_URL, coordination_url
from bot.services.pod_schedule_image import render_practice_png
from bot.services.pod_signals import KIND_SCHEDULED

MSG_HEADING = "## 🏆 [{label} Schedule]({url})"
MSG_TOURNAMENT = "### 👑 {name} <t:{unix}:R>"
MSG_POD = "{symbol} **{code}** <t:{unix}:f>"
MSG_SIGN_UP = "[**Sign up**]({url})"

FIXED_POD_DAYS = 7


async def render_practice_schedule(
    guild: discord.Guild | None, run: PracticeRun, now: datetime,
) -> tuple[discord.Embed, discord.File]:
    pods = await asyncio.to_thread(_load_upcoming_pods, run, now)
    return await render_practice_card(guild, run, now, pods)


async def render_practice_card(
    guild: discord.Guild | None, run: PracticeRun, now: datetime, pods: list[PracticePod],
) -> tuple[discord.Embed, discord.File]:
    today = now.astimezone(SCHEDULE_TZ).date()
    png = await asyncio.to_thread(render_practice_png, run, today)
    heading = MSG_HEADING.format(label=run.label, url=coordination_url(guild))
    lines = [heading, *_tournament_lines(run), *(_pod_line(pod) for pod in pods)]
    embed = discord.Embed(description="\n".join(lines), color=discord.Color.green())
    embed.set_image(url=IMAGE_URL)
    return embed, discord.File(io.BytesIO(png), IMAGE_FILENAME)


def upcoming_practice_pods(session: Session, run: PracticeRun, now: datetime) -> list[PracticePod]:
    """The next days' fixed pods plus every posted pod still ahead. A posted pod replaces the fixed one it was
    posted for, matched on its original slot, so a rescheduled pod shows only at its new time."""
    rows = session.execute(
        select(PodDraftEvent, PodSignal)
        .join(PodSignal, PodSignal.event_id == PodDraftEvent.id)
        .where(
            PodSignal.kind == KIND_SCHEDULED,
            or_(PodDraftEvent.event_time > now, PodSignal.slot_time > now),
        )
    ).all()
    upcoming = []
    posted_slots = set()
    for event, signal in rows:
        practice = practice_for_event(event.name, event.set_code, event.event_time)
        if practice is None or practice.run != run:
            continue
        posted_slots.add((resolve_format_code(event.set_code), signal.slot_time))
        if event.event_time > now:
            url = f"{CHANNEL_URL.format(guild_id=signal.guild_id, channel_id=signal.channel_id)}/{signal.message_id}"
            upcoming.append(PracticePod(practice.format_code, event.event_time, url))
    for pod in _next_fixed_pods(run, now):
        if (pod.format_code, pod.start) not in posted_slots:
            upcoming.append(pod)
    return sorted(upcoming, key=lambda pod: pod.start)


def _load_upcoming_pods(run: PracticeRun, now: datetime) -> list[PracticePod]:
    with SessionLocal() as session:
        return upcoming_practice_pods(session, run, now)


def _next_fixed_pods(run: PracticeRun, now: datetime) -> list[PracticePod]:
    first_day = max(now.astimezone(SCHEDULE_TZ).date(), run.first_day)
    pods = []
    for offset in range(FIXED_POD_DAYS):
        for pod in run.fixed_pods_on(first_day + timedelta(days=offset)):
            if pod.start > now:
                pods.append(pod)
    return pods


def _tournament_lines(run: PracticeRun) -> list[str]:
    if run.tournament is None:
        return []
    first = run.tournament.days[0]
    starts_at = datetime.combine(first.day, first.start, run.tournament.tz)
    return [MSG_TOURNAMENT.format(name=run.tournament_name, unix=int(starts_at.timestamp()))]


def _pod_line(pod: PracticePod) -> str:
    line = MSG_POD.format(
        symbol=fi.format_emoji(pod.format_code), code=pod.format_code, unix=int(pod.start.timestamp()),
    )
    if pod.signup_url is None:
        return line
    return f"{line} {MSG_SIGN_UP.format(url=pod.signup_url)}"
