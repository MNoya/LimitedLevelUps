from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from bot.models import Player, Punt


@dataclass(frozen=True)
class RecordedPunt:
    number: int
    since_previous: timedelta | None


@dataclass(frozen=True)
class LastPunt:
    number: int
    created_at: datetime
    punter: str


def last_server_punt(session: Session) -> LastPunt | None:
    latest = session.execute(
        select(Punt.created_at, Player.display_name)
        .join(Player, Player.id == Punt.player_id)
        .order_by(Punt.created_at.desc())
        .limit(1)
    ).first()
    if latest is None:
        return None
    count = session.execute(select(func.count(Punt.id))).scalar_one()
    return LastPunt(number=count, created_at=latest.created_at, punter=latest.display_name)


def record_punt(
    session: Session,
    *,
    player_id: str,
    description: str | None,
    image_url: str | None,
    source_channel_id: str,
    source_message_id: str,
    created_at: datetime,
) -> RecordedPunt:
    numbering_lock = 0x70756E74
    session.execute(select(func.pg_advisory_xact_lock(numbering_lock)))
    count, last_at = session.execute(select(func.count(Punt.id), func.max(Punt.created_at))).one()
    session.add(
        Punt(
            player_id=player_id,
            description=description,
            image_url=image_url,
            source_channel_id=source_channel_id,
            source_message_id=source_message_id,
            created_at=created_at,
        )
    )
    session.flush()
    since_previous = created_at - last_at if last_at is not None else None
    return RecordedPunt(number=count + 1, since_previous=since_previous)


def elapsed_parts(span: timedelta) -> list[tuple[int, str]]:
    span = max(span, timedelta(0))
    minutes = int(span.total_seconds() // 60)
    if span < timedelta(hours=1):
        return [(minutes, "minute")] if minutes else []
    if span < timedelta(hours=48):
        return [(minutes // 60, "hour")]
    return [(span.days, "day")]


def exact_elapsed_parts(span: timedelta) -> list[tuple[int, str]]:
    span = max(span, timedelta(0))
    amounts = [(span.days, "day"), (span.seconds // 3600, "hour"), (span.seconds % 3600 // 60, "minute")]
    return [(amount, unit) for amount, unit in amounts if amount]
