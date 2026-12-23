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
from bot.services.pod_reminder_copy import CONTESTED_SEATS_COLUMNS, CONTESTED_SEATS_HEADLINE, FULL_TABLE_HEADLINE
from bot.services.pod_signals import RSVP_YES
from bot.services.pod_staging import confirmed_first_roster_sync


@dataclass(frozen=True)
class ContestedPlayer:
    display_name: str
    pods_last_week: int


@dataclass(frozen=True)
class ContestedSeats:
    seats: int
    players: tuple[ContestedPlayer, ...]
    first_position: int = 1

    @property
    def last_position(self) -> int:
        return self.first_position + len(self.players) - 1


def contested_seats_sync(event_id: str, capacity: int) -> ContestedSeats | None:
    """The tier the seat cap cuts through, the last seats and waitlist, or None when every confirmed player fits"""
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
        contested_ids: set[str] = set()
        for signup in confirmed:
            tier = seat_priority(signup.discord_id, pins, qualified)
            if tier < cut_tier:
                seats -= 1
            elif tier == cut_tier:
                contested_ids.add(signup.discord_id)
        first_position = 1
        if seats == 0:
            last_seated_shown = 4
            seats = capacity
            first_position = max(1, capacity - last_seated_shown + 1)
            listed_ids = [signup.discord_id for signup in confirmed[first_position - 1:]]
        else:
            listed_ids = [
                discord_id for discord_id in _signup_order(session, event_id) if discord_id in contested_ids
            ]
        pods = _pods_last_week(session, set(listed_ids), event_id)
    names = {signup.discord_id: signup.display_name for signup in confirmed}
    players = tuple(ContestedPlayer(names[discord_id], pods.get(discord_id, 0)) for discord_id in listed_ids)
    return ContestedSeats(seats=seats, players=players, first_position=first_position)


def contested_seats_body(contested: ContestedSeats) -> str:
    headline_copy = CONTESTED_SEATS_HEADLINE if contested.first_position == 1 else FULL_TABLE_HEADLINE
    headline = headline_copy.format(
        players=contested.last_position, seats=contested.seats, seat_word="seat" if contested.seats == 1 else "seats",
    )
    rows = [
        (f"{number}.", player.display_name, str(player.pods_last_week))
        for number, player in enumerate(contested.players, start=contested.first_position)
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


def _signup_order(session: Session, event_id: str) -> list[str]:
    return session.execute(
        select(PodSignalMember.discord_user_id)
        .join(PodSignal, PodSignal.id == PodSignalMember.signal_id)
        .where(PodSignal.event_id == event_id, PodSignalMember.rsvp == RSVP_YES)
        .order_by(PodSignalMember.created_at)
    ).scalars().all()


def _pods_last_week(session: Session, discord_ids: set[str], event_id: str) -> dict[str, int]:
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
