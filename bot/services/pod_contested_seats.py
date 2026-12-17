"""Who is competing for a pod's last seats when more players confirmed than its tables hold"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from bot.database import SessionLocal
from bot.models import Player, PodDraftEvent, PodDraftParticipant, PodSignal, PodSignalMember
from bot.discord_helpers import display_width
from bot.services import pod_active
from bot.services.pod_confirm import seat_priority
from bot.services.pod_practice import qualified_ids_for_event
from bot.services.pod_reminder_copy import CONTESTED_SEATS_COLUMNS, CONTESTED_SEATS_HEADLINE
from bot.services.pod_signals import RSVP_YES
from bot.services.pod_staging import confirmed_first_roster_sync


@dataclass(frozen=True)
class ContestedPlayer:
    signup_number: int
    display_name: str
    pods_last_week: int


@dataclass(frozen=True)
class ContestedSeats:
    seats: int
    players: tuple[ContestedPlayer, ...]


def contested_seats_sync(event_id: str, capacity: int) -> ContestedSeats | None:
    """The priority tier the seat cap cuts through, in signup order, or None when every confirmed player fits"""
    confirmed = [signup for signup in confirmed_first_roster_sync(event_id) if signup.confirmed]
    if len(confirmed) <= capacity:
        return None
    pins = pod_active.pins(event_id)
    with SessionLocal() as session:
        event = session.get(PodDraftEvent, event_id)
        if event is None:
            return None
        qualified = qualified_ids_for_event(event.name, event.set_code, event.event_time)
        cut_tier = seat_priority(confirmed[capacity].discord_id, pins, qualified)
        seats = capacity
        contested_ids: list[str] = []
        for signup in confirmed:
            tier = seat_priority(signup.discord_id, pins, qualified)
            if tier < cut_tier:
                seats -= 1
            elif tier == cut_tier:
                contested_ids.append(signup.discord_id)
        signup_numbers = _signup_numbers(session, event_id)
        pods = _pods_last_week(session, contested_ids, event_id)
    names = {signup.discord_id: signup.display_name for signup in confirmed}
    players = [
        ContestedPlayer(signup_numbers.get(discord_id, 0), names[discord_id], pods.get(discord_id, 0))
        for discord_id in contested_ids
    ]
    players.sort(key=lambda player: player.signup_number)
    return ContestedSeats(seats=seats, players=tuple(players))


def contested_seats_body(contested: ContestedSeats) -> str:
    headline = CONTESTED_SEATS_HEADLINE.format(
        players=len(contested.players), seats=contested.seats, seat_word="seat" if contested.seats == 1 else "seats",
    )
    rows = [
        (f"{player.signup_number}.", player.display_name, str(player.pods_last_week)) for player in contested.players
    ]
    number_width = max(display_width(cell) for cell in [CONTESTED_SEATS_COLUMNS[0], *(row[0] for row in rows)])
    name_width = max(display_width(cell) for cell in [CONTESTED_SEATS_COLUMNS[1], *(row[1] for row in rows)])
    pods_width = display_width(CONTESTED_SEATS_COLUMNS[2])
    lines = [headline]
    for number, name, pods in [CONTESTED_SEATS_COLUMNS, *rows]:
        number_cell = number + " " * (number_width - display_width(number))
        name_cell = name + " " * (name_width - display_width(name))
        pods_cell = " " * (pods_width - display_width(pods)) + pods
        lines.append(f"`{number_cell}  {name_cell}  {pods_cell}`")
    return "\n".join(lines)


def _signup_numbers(session: Session, event_id: str) -> dict[str, int]:
    discord_ids = session.execute(
        select(PodSignalMember.discord_user_id)
        .join(PodSignal, PodSignal.id == PodSignalMember.signal_id)
        .where(PodSignal.event_id == event_id, PodSignalMember.rsvp == RSVP_YES)
        .order_by(PodSignalMember.created_at)
    ).scalars().all()
    return {discord_id: number for number, discord_id in enumerate(discord_ids, start=1)}


def _pods_last_week(session: Session, discord_ids: list[str], event_id: str) -> dict[str, int]:
    now = datetime.now(timezone.utc)
    rows = session.execute(
        select(Player.discord_id, func.count(func.distinct(PodDraftParticipant.event_id)))
        .join(PodDraftParticipant, PodDraftParticipant.player_id == Player.id)
        .join(PodDraftEvent, PodDraftEvent.id == PodDraftParticipant.event_id)
        .where(
            Player.discord_id.in_(discord_ids),
            PodDraftEvent.id != event_id,
            PodDraftEvent.event_time >= now - timedelta(days=7),
            PodDraftEvent.event_time < now,
        )
        .group_by(Player.discord_id)
    ).all()
    return {discord_id: count for discord_id, count in rows}
